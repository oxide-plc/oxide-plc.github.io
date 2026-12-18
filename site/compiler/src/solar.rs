use oxideplc as plc;

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum ChargePhase {
    Waiting,
    Charging,
    Full,
    Fault,
}

#[plc::function_block]
pub struct SolarCharger {
    phase: ChargePhase,
    full: bool,
}

impl SolarCharger {
    pub const fn new() -> Self {
        Self {
            phase: ChargePhase::Waiting,
            full: false,
        }
    }

    // Illustrative setpoints for the playground's fictional charger.
    // The result is a charge request for this scan.
    #[plc::cycle]
    pub fn update(
        &mut self,
        pv_watts: i16,
        battery_pct: i16,
        temperature_c: i16,
        enabled: bool,
        acknowledge: bool,
    ) -> bool {
        let battery_below_range = battery_pct < 0;
        let battery_above_range = battery_pct > 100;
        let too_cold = temperature_c < 0;
        let too_hot = temperature_c > 45;
        if pv_watts < 0 || battery_below_range || battery_above_range || too_cold || too_hot {
            self.phase = ChargePhase::Fault;
            return false;
        }

        if self.phase == ChargePhase::Fault {
            if acknowledge {
                self.phase = ChargePhase::Waiting;
            }
            return false;
        }

        // Keep the full latch across faults and charging enable changes.
        if battery_pct >= 95 {
            self.full = true;
        } else if battery_pct <= 90 {
            self.full = false;
        }
        if self.full {
            self.phase = ChargePhase::Full;
            return false;
        }

        if enabled && pv_watts >= 150 {
            self.phase = ChargePhase::Charging;
            true
        } else {
            self.phase = ChargePhase::Waiting;
            false
        }
    }
}

#[plc::data_block]
pub const ROOFTOP_CHARGER: SolarCharger = SolarCharger::new();
