const panel = document.querySelector("#tank-simulation");
const level = document.querySelector("#tank-level");
const reading = document.querySelector("#tank-reading");
const automatic = document.querySelector("#tank-auto");
const supply = document.querySelector("#tank-supply");
const drain = document.querySelector("#tank-drain");
const acknowledge = document.querySelector("#tank-acknowledge");
const restart = document.querySelector("#tank-restart");
const state = document.querySelector("#tank-state");
const displayedLevel = document.querySelector("#tank-current-level");
const water = panel.querySelector(".tank-water");
const fillIntervalMs = 200;
const drainIntervalMs = 400;

let wasm;
let simulation;
let levelTimer;
let readingEdited = false;

export async function loadTank() {
  wasm ??= import("./compiler/playground.js").then(async (module) => {
    await module.default();
    return module;
  }).catch((error) => {
    wasm = undefined;
    throw error;
  });
  return wasm;
}

function scan({ reset = false, justCleared = false } = {}) {
  clearTimeout(levelTimer);
  if (!simulation) return;
  const value = reading.valueAsNumber;
  if (!Number.isInteger(value) || value < -32768 || value > 32767) {
    reading.setAttribute("aria-invalid", "true");
    displayedLevel.textContent = "—";
    panel.dataset.phase = "invalid";
    panel.dataset.pump = "off";
    panel.dataset.drain = "still";
    state.textContent = "Enter a whole sensor reading from −32768 to 32767.";
    acknowledge.disabled = true;
    return;
  }
  reading.removeAttribute("aria-invalid");
  const clamped = Math.min(100, Math.max(0, value));
  level.value = String(clamped);
  water.style.height = `${clamped}%`;
  const pump = simulation.scan(value, automatic.checked, supply.checked, reset);
  const phase = simulation.phase();
  panel.dataset.phase = phase.toLowerCase();
  panel.dataset.pump = pump ? "flowing" : "off";
  panel.dataset.drain = drain.checked && value === clamped && value > 0 ? "flowing" : "still";
  let fault = "";
  if (phase === "Fault") {
    const recovery = [];
    if (!supply.checked) recovery.push("Restore the supply.");
    if (value !== clamped) recovery.push("Set the sensor reading to 0–100%.");
    const hint = recovery.length ? recovery.join(" ") : "Ready to acknowledge.";
    fault = ` · ${reset ? "Acknowledgement blocked. " : ""}${hint}`;
  } else if (reset || justCleared) {
    fault = " · Fault cleared.";
  }
  displayedLevel.textContent = `${value}%`;
  const message = `Pump ${pump ? "ON" : "OFF"} · ${phase}${fault}`;
  if (state.textContent !== message) state.textContent = message;
  acknowledge.disabled = phase !== "Fault";
  // An acknowledgement returns the controller to Idle for one scan. Schedule
  // the next scan even though the pump is still off, so auto can start it again.
  const resumeAutomatic = reset && phase === "Idle" && automatic.checked;
  const intervalMs = drain.checked ? drainIntervalMs : fillIntervalMs;
  const inflow = pump ? intervalMs / fillIntervalMs : 0;
  const outflow = drain.checked ? 1 : 0;
  // Keep manually injected out-of-range readings until the user corrects them.
  const nextLevel = value === clamped ? Math.max(0, Math.min(100, value + inflow - outflow)) : value;
  if (nextLevel !== value || resumeAutomatic) {
    levelTimer = setTimeout(() => {
      reading.value = String(nextLevel);
      scan({ justCleared: resumeAutomatic });
    }, intervalMs);
  }
}

export function showTank(module) {
  simulation?.free();
  simulation = module.new_tank();
  readingEdited = false;
  level.value = reading.value = "50";
  automatic.checked = supply.checked = true;
  drain.checked = false;
  panel.hidden = false;
  scan();
}

export function hideTank() {
  clearTimeout(levelTimer);
  panel.hidden = true;
  simulation?.free();
  simulation = undefined;
}

level.addEventListener("input", () => {
  readingEdited = false;
  reading.value = level.value;
  scan();
});
reading.addEventListener("input", () => {
  readingEdited = true;
  clearTimeout(levelTimer);
});
function commitReading() {
  if (!readingEdited) return;
  readingEdited = false;
  scan();
}
reading.addEventListener("change", commitReading);
reading.addEventListener("blur", commitReading);
reading.addEventListener("keydown", (event) => {
  if (event.key === "Enter") commitReading();
});
automatic.addEventListener("change", () => scan());
supply.addEventListener("change", () => scan());
drain.addEventListener("change", () => scan());
acknowledge.addEventListener("click", () => scan({ reset: true }));
restart.addEventListener("click", async () => showTank(await loadTank()));
