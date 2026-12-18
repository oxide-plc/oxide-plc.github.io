use oxide_compiler::{MAX_SOURCE_BYTES, Target};
use wasm_bindgen::prelude::*;

#[expect(
    clippy::too_many_arguments,
    reason = "The exported cycle has separate scalar PLC inputs."
)]
mod bottling_simulation;

// Compile only bundled, trusted fixtures for simulation. Editor input
// still goes through oxide_compiler and is never executed.
include!("tank.rs");

impl Default for TankFill {
    fn default() -> Self {
        Self::new()
    }
}

#[wasm_bindgen]
pub struct TankSimulation {
    controller: TankFill,
}

#[wasm_bindgen]
impl TankSimulation {
    pub fn scan(&mut self, level: i16, automatic: bool, supply_ok: bool, reset: bool) -> bool {
        self.controller.update(level, automatic, supply_ok, reset)
    }

    pub fn phase(&self) -> String {
        match self.controller.phase {
            FillPhase::Idle => "Idle",
            FillPhase::Filling => "Filling",
            FillPhase::Fault => "Fault",
        }
        .into()
    }
}

#[wasm_bindgen]
pub fn new_tank() -> TankSimulation {
    TankSimulation {
        controller: TankFill::new(),
    }
}

#[wasm_bindgen]
pub fn tank_source() -> String {
    include_str!("tank.rs").into()
}

mod solar {
    use wasm_bindgen::prelude::*;

    include!("solar.rs");

    #[wasm_bindgen]
    pub struct SolarSimulation {
        controller: SolarCharger,
    }

    #[wasm_bindgen]
    impl SolarSimulation {
        pub fn scan(
            &mut self,
            pv_watts: i16,
            battery_pct: i16,
            temperature_c: i16,
            enabled: bool,
            acknowledge: bool,
        ) -> bool {
            self.controller
                .update(pv_watts, battery_pct, temperature_c, enabled, acknowledge)
        }

        pub fn phase(&self) -> String {
            match self.controller.phase {
                ChargePhase::Waiting => "Waiting",
                ChargePhase::Charging => "Charging",
                ChargePhase::Full => "Full",
                ChargePhase::Fault => "Fault",
            }
            .into()
        }
    }

    #[wasm_bindgen]
    pub fn new_solar() -> SolarSimulation {
        SolarSimulation {
            controller: ROOFTOP_CHARGER,
        }
    }

    #[wasm_bindgen]
    pub fn solar_source() -> String {
        include_str!("solar.rs").into()
    }
}

#[wasm_bindgen]
pub fn max_source_bytes() -> usize {
    MAX_SOURCE_BYTES
}

#[wasm_bindgen]
pub fn generate(source: &str, profile: &str) -> Result<String, JsError> {
    let target = match profile {
        "s7-1200" => Target::S7_1200,
        "s7-1500" => Target::S7_1500,
        "iec-st" => Target::IecSt,
        _ => return Err(JsError::new("Select a supported output target.")),
    };
    oxide_compiler::compile(source, target)
        .map_err(|diagnostic| JsError::new(&diagnostic.render("playground.rs", source)))
}
