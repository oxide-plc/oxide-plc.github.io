use oxideplc as plc;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum LanePhase {
    Waiting,
    Filling,
    Inspecting,
    Accepted,
    Rejected,
    Jammed,
}

#[derive(Clone, Copy)]
struct FillRecipe {
    nominal_ml: i16,
    minimum_ml: i16,
    maximum_ml: i16,
}

#[derive(Clone, Copy)]
struct Checks<const N: usize> {
    passed: [bool; N],
}

pub fn acceptable_fill(measured_ml: i16, sealed: bool, label_ok: bool) -> bool {
    let recipe = FillRecipe {
        nominal_ml: 500,
        minimum_ml: 480,
        maximum_ml: 520,
    };
    // Apply the same bounded smoothing step twice to dampen a noisy reading.
    let mut estimate = recipe.nominal_ml;
    for _ in 0..2 {
        estimate = estimate / 2 + measured_ml / 2;
    }
    let checks: Checks<3> = Checks::<3> {
        passed: [
            estimate >= recipe.minimum_ml && estimate <= recipe.maximum_ml,
            sealed,
            label_ok,
        ],
    };
    checks.passed[0] && checks.passed[1] && checks.passed[2]
}

#[plc::function_block]
pub struct BottlingLane {
    phase: LanePhase,
}

impl BottlingLane {
    pub const fn new() -> Self {
        Self {
            phase: LanePhase::Waiting,
        }
    }

    // One scan consumes a snapshot of the inputs and returns a fill request.
    // fill_complete is provided by the caller's timer.
    #[plc::cycle]
    pub fn update(
        &mut self,
        bottle_present: bool,
        fill_complete: bool,
        measured_ml: i16,
        sealed: bool,
        label_ok: bool,
        jam: bool,
        acknowledge: bool,
    ) -> bool {
        if jam {
            self.phase = LanePhase::Jammed;
            return false;
        }

        if bottle_present
            && (self.phase == LanePhase::Waiting
                || self.phase == LanePhase::Accepted
                || self.phase == LanePhase::Rejected)
        {
            self.phase = LanePhase::Filling;
            return true;
        }
        self.phase = match self.phase {
            LanePhase::Waiting => LanePhase::Waiting,
            LanePhase::Filling => {
                if fill_complete {
                    LanePhase::Inspecting
                } else {
                    LanePhase::Filling
                }
            }
            LanePhase::Inspecting => {
                if acceptable_fill(measured_ml, sealed, label_ok) {
                    LanePhase::Accepted
                } else {
                    LanePhase::Rejected
                }
            }
            LanePhase::Accepted => LanePhase::Accepted,
            LanePhase::Rejected => LanePhase::Rejected,
            LanePhase::Jammed => {
                if acknowledge {
                    LanePhase::Waiting
                } else {
                    LanePhase::Jammed
                }
            }
        };
        self.phase == LanePhase::Filling
    }
}

#[plc::data_block]
pub const LANE_A: BottlingLane = BottlingLane::new();
#[plc::data_block]
pub const LANE_B: BottlingLane = BottlingLane::new();
