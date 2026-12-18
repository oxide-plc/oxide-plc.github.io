import { loadSimulationCompiler } from "./simulation-compiler.mjs";

const panel = document.querySelector("#solar-simulation");
const pv = document.querySelector("#solar-pv");
const battery = document.querySelector("#solar-battery");
const temperature = document.querySelector("#solar-temperature");
const enabled = document.querySelector("#solar-enabled");
const acknowledge = document.querySelector("#solar-acknowledge");
const restart = document.querySelector("#solar-restart");
const status = document.querySelector("#solar-status");
const pvValue = document.querySelector("#solar-pv-value");
const batteryValue = document.querySelector("#solar-battery-value");
const temperatureValue = document.querySelector("#solar-temperature-value");
const watts = document.querySelector("#solar-input-watts");
const charge = document.querySelector("#solar-charge-level");
const batteryFill = panel.querySelector(".solar-battery-fill");

let simulation;
let scanTimer;

function scan(reset = false) {
  clearTimeout(scanTimer);
  if (!simulation) return;

  const pvWatts = pv.valueAsNumber;
  const batteryPct = battery.valueAsNumber;
  const temperatureC = temperature.valueAsNumber;
  const charging = simulation.scan(pvWatts, batteryPct, temperatureC, enabled.checked, reset);
  const phase = simulation.phase();
  panel.dataset.phase = phase.toLowerCase();
  const solarText = `${pvWatts} W`;
  const batteryText = `${batteryPct}%`;
  const temperatureText = `${temperatureC} °C`;
  if (pvValue.value !== solarText) pvValue.value = solarText;
  if (batteryValue.value !== batteryText) batteryValue.value = batteryText;
  if (temperatureValue.value !== temperatureText) temperatureValue.value = temperatureText;
  pv.setAttribute("aria-valuetext", solarText);
  battery.setAttribute("aria-valuetext", batteryText);
  temperature.setAttribute("aria-valuetext", temperatureText);
  watts.textContent = solarText;
  charge.textContent = batteryText;
  batteryFill.style.width = batteryText;
  acknowledge.disabled = phase !== "Fault";

  let message;
  if (phase === "Fault") {
    const unsafe = temperatureC < 0 || temperatureC > 45;
    message = unsafe ? "Fault · Temperature outside the demo range of 0–45 °C." : "Fault · Temperature recovered. Acknowledge to resume.";
  } else if (reset) {
    message = "Fault cleared.";
  } else if (charging) {
    message = "Charging · Battery level rising.";
  } else if (phase === "Full") {
    message = "Full · Charging can resume at 90%.";
  } else {
    message = enabled.checked ? "Waiting · Solar input below 150 W." : "Waiting · Charging disabled.";
  }
  if (status.textContent !== message) status.textContent = message;

  if (charging || reset && phase === "Waiting") {
    scanTimer = setTimeout(() => {
      if (charging) battery.value = String(batteryPct + 1);
      scan();
    }, charging ? 1_000 : 200);
  }
}

export function showSolar(module) {
  simulation?.free();
  simulation = module.new_solar();
  pv.value = "0";
  battery.value = "72";
  temperature.value = "24";
  enabled.checked = true;
  panel.hidden = false;
  scan();
}

export function hideSolar() {
  clearTimeout(scanTimer);
  panel.hidden = true;
  simulation?.free();
  simulation = undefined;
}

for (const input of [pv, battery, temperature]) {
  input.addEventListener("input", () => scan());
}
enabled.addEventListener("change", () => scan());
acknowledge.addEventListener("click", () => scan(true));
restart.addEventListener("click", async () => showSolar(await loadSimulationCompiler()));
