use oxideplc::{
    Counter, Lifecycle, LifecycleEvent, Task, Timer,
    counters::{CounterInputs, CounterOutput},
    cyclic::{CyclicLogic, ProcessImage, Scalar, ScalarType, ScanError, TaskRunner},
};
use wasm_bindgen::prelude::*;

// Only this trusted example is executed. The timer, counters and restart are
// driven by the host and stay outside the source sent to the SCL compiler.
include!("bottling.rs");

const SCAN_MS: u32 = 200;
const FILL_MS: u32 = 1600;
const BATCH_SIZE: i16 = 3;
const INPUTS: &[&str] = &["bottle", "volume", "sealed", "label", "jam", "acknowledge"];
const INPUT_TYPES: &[ScalarType] = &[
    ScalarType::Bool,
    ScalarType::I16,
    ScalarType::Bool,
    ScalarType::Bool,
    ScalarType::Bool,
    ScalarType::Bool,
];

struct LaneLogic {
    name: &'static str,
    lane: BottlingLane,
    timer: Timer,
    accepted: Counter,
    rejected: Counter,
    tick_ms: u64,
    elapsed_ms: u32,
    accepted_count: i16,
    rejected_count: i16,
    batch_ready: bool,
}

impl CyclicLogic for LaneLogic {
    fn instance(&self) -> &str {
        self.name
    }
    fn input_types(&self) -> &[ScalarType] {
        INPUT_TYPES
    }
    fn output_type(&self) -> ScalarType {
        ScalarType::Bool
    }

    fn startup(&mut self, event: LifecycleEvent) -> Result<(), ScanError> {
        self.lane.apply_lifecycle(event);
        self.timer
            .startup(event)
            .map_err(|_| ScanError::LogicFailed)?;
        self.accepted.startup(event);
        self.rejected.startup(event);
        self.tick_ms = 0;
        self.elapsed_ms = 0;
        self.accepted_count = 0;
        self.rejected_count = 0;
        self.batch_ready = false;
        Ok(())
    }

    fn cycle(&mut self, inputs: &[Scalar]) -> Result<Scalar, ScanError> {
        use Scalar::{Bool, I16};
        let &[
            Bool(present),
            I16(volume),
            Bool(sealed),
            Bool(label_ok),
            Bool(jam),
            Bool(ack),
        ] = inputs
        else {
            return Err(ScanError::InvalidInput);
        };
        self.tick_ms = self.tick_ms.saturating_add(u64::from(SCAN_MS));
        let was_filling = self.lane.phase == LanePhase::Filling;
        let mut fill = self
            .timer
            .step(was_filling && !jam, self.tick_ms)
            .map_err(|_| ScanError::LogicFailed)?;
        let valve_open = self
            .lane
            .update(present, fill.q, volume, sealed, label_ok, jam, ack);
        if valve_open && !was_filling {
            fill = self
                .timer
                .step(true, self.tick_ms)
                .map_err(|_| ScanError::LogicFailed)?;
        }
        self.elapsed_ms = fill.et_ms;
        let CounterOutput { cv, qu, .. } =
            count(&mut self.accepted, self.lane.phase == LanePhase::Accepted)?;
        self.accepted_count = cv;
        self.batch_ready = qu;
        self.rejected_count = count(&mut self.rejected, self.lane.phase == LanePhase::Rejected)?.cv;
        Ok(Bool(valve_open))
    }
}

fn count(counter: &mut Counter, active: bool) -> Result<CounterOutput, ScanError> {
    counter
        .step(CounterInputs {
            cu: active,
            ..CounterInputs::default()
        })
        .map_err(|_| ScanError::LogicFailed)
}

#[wasm_bindgen]
pub struct LaneSimulation {
    runner: TaskRunner<'static, LaneLogic>,
    image: ProcessImage,
}

#[wasm_bindgen(getter_with_clone)]
pub struct LaneScan {
    pub phase: String,
    pub valve_open: bool,
    pub elapsed_ms: u32,
    pub accepted: i16,
    pub rejected: i16,
    pub batch_ready: bool,
}

#[wasm_bindgen]
impl LaneSimulation {
    pub fn scan(
        &mut self,
        bottle_present: bool,
        measured_ml: i16,
        sealed: bool,
        label_ok: bool,
        jam: bool,
        acknowledge: bool,
    ) -> Result<LaneScan, JsError> {
        use Scalar::{Bool, I16};
        let values = [
            Bool(bottle_present),
            I16(measured_ml),
            Bool(sealed),
            Bool(label_ok),
            Bool(jam),
            Bool(acknowledge),
        ];
        for (name, value) in INPUTS.iter().zip(values) {
            self.image.set_input(name, value).map_err(scan_error)?;
        }
        let valve_open = self.runner.scan(&mut self.image).map_err(scan_error)? == Bool(true);
        let logic = self.runner.logic();
        let phase = match logic.lane.phase {
            LanePhase::Waiting => "Waiting",
            LanePhase::Filling => "Filling",
            LanePhase::Inspecting => "Inspecting",
            LanePhase::Accepted => "Accepted",
            LanePhase::Rejected => "Rejected",
            LanePhase::Jammed => "Jammed",
        };
        Ok(LaneScan {
            phase: phase.into(),
            valve_open,
            elapsed_ms: logic.elapsed_ms,
            accepted: logic.accepted_count,
            rejected: logic.rejected_count,
            batch_ready: logic.batch_ready,
        })
    }

    pub fn warm_restart(&mut self) -> Result<(), JsError> {
        self.runner
            .startup(LifecycleEvent::WarmRestart, &mut self.image)
            .map_err(scan_error)
    }
}

fn scan_error(error: ScanError) -> JsError {
    JsError::new(&format!("Bottling scan failed: {error:?}"))
}

#[wasm_bindgen]
pub fn new_bottling_lane(second: bool) -> Result<LaneSimulation, JsError> {
    let (name, lane) = if second {
        ("lane_b", LANE_B)
    } else {
        ("lane_a", LANE_A)
    };
    let logic = LaneLogic {
        name,
        lane,
        timer: Timer::ton(FILL_MS),
        accepted: Counter::ctu(BATCH_SIZE),
        rejected: Counter::ctu(BATCH_SIZE),
        tick_ms: 0,
        elapsed_ms: 0,
        accepted_count: 0,
        rejected_count: 0,
        batch_ready: false,
    };
    let mut runner = TaskRunner::new(Task::new(SCAN_MS, name, INPUTS, "fill_valve"), logic)
        .map_err(scan_error)?;
    let mut image = ProcessImage::default();
    runner
        .startup(LifecycleEvent::ColdStart, &mut image)
        .map_err(scan_error)?;
    Ok(LaneSimulation { runner, image })
}

#[wasm_bindgen]
pub fn bottling_source() -> String {
    include_str!("bottling.rs").into()
}
