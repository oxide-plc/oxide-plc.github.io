const panel = document.querySelector("#bottling-simulation");
const lanesElement = document.querySelector("#bottling-lanes");
const template = document.querySelector("#bottling-lane-template");
const run = document.querySelector("#bottling-run");
const step = document.querySelector("#bottling-step");
const scanMs = 200;
const fillMs = 1600;

let lanes = [];
let clock;

function resetReadout(lane) {
  lane.present = false;
  lane.acknowledge = false;
  lane.card.dataset.phase = "waiting";
  lane.card.dataset.valve = "closed";
  lane.state.textContent = "Waiting for scan";
  lane.liquid.style.height = "0%";
  lane.fill.textContent = "0.0 s";
  lane.accepted.textContent = "0";
  lane.rejected.textContent = "0";
  lane.inputs.textContent = "Waiting for scan";
  lane.outputs.textContent = "Waiting for scan";
  lane.queue.disabled = false;
  lane.ack.disabled = true;
}

function createLane(simulation, name) {
  const card = template.content.firstElementChild.cloneNode(true);
  const select = (name) => card.querySelector(`[data-${name}]`);
  const lane = {
    simulation, card,
    state: card.querySelector(".bottling-state"),
    liquid: card.querySelector(".bottling-liquid"),
    fill: select("fill"), accepted: select("accepted"), rejected: select("rejected"),
    volume: select("volume"), sealed: select("sealed"), label: select("label"), jam: select("jam"),
    queue: select("queue"), ack: select("ack"),
    inputs: select("input-image"), outputs: select("output-image"),
  };
  card.querySelector("h4").textContent = name;
  for (const [action, button] of [["Queue bottle", lane.queue], ["Acknowledge jam", lane.ack], ["Warm restart", select("restart")]]) {
    button.setAttribute("aria-label", `${action} on ${name}`);
  }
  lane.queue.addEventListener("click", () => {
    lane.present = true;
    lane.queue.disabled = true;
    lane.state.textContent = "Bottle queued for next scan";
  });
  lane.ack.addEventListener("click", () => {
    lane.acknowledge = true;
    lane.ack.disabled = true;
    lane.state.textContent = "Acknowledgement queued for next scan";
  });
  select("restart").addEventListener("click", () => {
    lane.simulation.warm_restart();
    resetReadout(lane);
  });
  resetReadout(lane);
  return lane;
}

function scanLane(lane) {
  const volume = lane.volume.valueAsNumber;
  if (!Number.isInteger(volume) || !lane.volume.checkValidity()) {
    lane.volume.setAttribute("aria-invalid", "true");
    const hint = "Enter a whole volume from 0 to 1000 mL.";
    if (lane.state.textContent !== hint) lane.state.textContent = hint;
    return;
  }
  lane.volume.removeAttribute("aria-invalid");

  const { present, acknowledge } = lane;
  const { checked: jam } = lane.jam;
  const { checked: sealed } = lane.sealed;
  const { checked: labelOk } = lane.label;
  lane.present = false;
  lane.acknowledge = false;
  const scan = lane.simulation.scan(present, volume, sealed, labelOk, jam, acknowledge);
  try {
    const { phase, valve_open: valveOpen, elapsed_ms: elapsed, accepted, rejected, batch_ready: batchReady } = scan;
    lane.card.dataset.phase = phase.toLowerCase();
    lane.card.dataset.valve = valveOpen ? "open" : "closed";
    const waiting = phase === "Waiting";
    const jammed = phase === "Jammed";
    const finished = phase === "Inspecting" || phase === "Accepted" || phase === "Rejected";
    lane.liquid.style.height = `${finished ? 100 : elapsed / fillMs * 100}%`;
    lane.fill.textContent = `${(elapsed / 1_000).toFixed(1)} s`;
    lane.accepted.textContent = String(accepted);
    lane.rejected.textContent = String(rejected);
    const message = jammed ? (jam ? "Jammed · Clear the jam sensor" : "Jammed · Ready to acknowledge") : phase;
    if (lane.state.textContent !== message) lane.state.textContent = message;
    lane.queue.disabled = !(waiting || phase === "Accepted" || phase === "Rejected");
    lane.ack.disabled = !jammed;
    lane.inputs.textContent = `${volume} mL · Cap ${sealed ? "OK" : "failed"} · Label ${labelOk ? "OK" : "failed"} · Jam ${jam ? "on" : "off"}${present ? " · Bottle arrived" : ""}${acknowledge ? " · Ack" : ""}`;
    lane.outputs.textContent = `Valve ${valveOpen ? "open" : "closed"}${batchReady ? " · Batch ready" : ""}`;
  } finally {
    scan.free();
  }
}

function scanLine() {
  lanes.forEach(scanLane);
}

function updateClock() {
  clearInterval(clock);
  step.disabled = run.checked;
  if (run.checked && lanes.length) clock = setInterval(scanLine, scanMs);
}

export function showBottling(module) {
  hideBottling();
  lanes = [
    createLane(module.new_bottling_lane(false), "Lane A"),
    createLane(module.new_bottling_lane(true), "Lane B"),
  ];
  lanesElement.replaceChildren(...lanes.map((lane) => lane.card));
  run.checked = true;
  panel.hidden = false;
  scanLine();
  updateClock();
}

export function hideBottling() {
  clearInterval(clock);
  panel.hidden = true;
  lanes.forEach((lane) => lane.simulation.free());
  lanes = [];
}

run.addEventListener("change", updateClock);
step.addEventListener("click", scanLine);
