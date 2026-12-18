import { highlightEditor } from "./highlight.mjs";
import { hideBottling, showBottling } from "./bottling-simulation.mjs";
import { loadSimulationCompiler } from "./simulation-compiler.mjs";
import { hideSolar, showSolar } from "./solar-simulation.mjs";
import { hideTank, showTank } from "./tank-simulation.mjs";

const source = document.querySelector("#source");
const example = document.querySelector("#example");
const exampleDetail = document.querySelector("#example-detail");
const profile = document.querySelector("#profile");
const iecOption = profile.querySelector('[value="iec-st"]');
const output = document.querySelector("#output");
const outputLabel = document.querySelector("#output-label");
const status = document.querySelector("#status");
const reset = document.querySelector("#reset");
const copy = document.querySelector("#copy");
const starter = source.defaultValue;
const tankDetail = exampleDetail.textContent;
const highlightSource = highlightEditor(source);
const highlightOutput = highlightEditor(output);
const simulations = {
  "tank-fill": {
    source: (module) => module.tank_source(),
    show: showTank,
    detail: tankDetail,
  },
  "solar-charge": {
    source: (module) => module.solar_source(),
    show: showSolar,
    detail: "The charger example uses a function block and a data block. Choose either Siemens SCL target.",
  },
  "bottling-line": {
    source: (module) => module.bottling_source(),
    show: showBottling,
    detail: "This example emits two SCL data blocks from one lane controller. It also demonstrates enum states, Copy records, fixed arrays, and a bounded repeat.",
  },
};

let worker;
let timeout;
let editTimer;
let exampleRequest = 0;
let fixtureSource;

function updateTargets() {
  const builtInSimulation = source.value.trim() === fixtureSource?.trim();
  iecOption.disabled = builtInSimulation;
  if (builtInSimulation && profile.value === "iec-st") profile.value = "s7-1500";
}

function announce(message, error = false) {
  status.textContent = message;
  status.dataset.error = String(error);
}

function stop() {
  worker?.terminate();
  worker = undefined;
  clearTimeout(timeout);
  clearTimeout(editTimer);
  output.removeAttribute("aria-busy");
}

function clearResult() {
  stop();
  output.value = "";
  highlightOutput();
  outputLabel.textContent = "Generated source";
  copy.disabled = true;
}

function compile() {
  if (source.readOnly) return;
  clearResult();
  if (!source.value.trim()) {
    announce("Enter some Rust source first.", true);
    return;
  }
  const target = profile.value;
  try {
    const active = new Worker(new URL("./compiler-worker.mjs", import.meta.url), { type: "module" });
    worker = active;
    output.setAttribute("aria-busy", "true");
    announce("Compiling in your browser…");
    timeout = setTimeout(() => {
      stop();
      announce("Compilation timed out. Try a smaller example or reload the page.", true);
    }, 15_000);
    active.onmessage = ({ data }) => {
      if (worker !== active) return;
      stop();
      if (data.kind === "output") {
        const ext = target === "iec-st" ? "st" : "scl";
        outputLabel.textContent = `playground.${ext}`;
        output.value = data.text;
        highlightOutput("plc");
        copy.disabled = false;
        announce(`Generated ${ext.toUpperCase()} for ${target}.`);
      } else {
        outputLabel.textContent = "Compiler diagnostic";
        output.value = data.text;
        announce("Generation failed. See the diagnostic.", true);
      }
    };
    active.onerror = () => {
      if (worker !== active) return;
      stop();
      announce("Could not start the playground. Serve the built site over HTTP and reload.", true);
    };
    active.postMessage({ source: source.value, target });
  } catch {
    stop();
    announce("Could not start the playground. Serve the built site over HTTP and reload.", true);
  }
}

source.addEventListener("input", () => {
  updateTargets();
  highlightSource("rust");
  clearResult();
  announce("Updating output after your edits…");
  editTimer = setTimeout(compile, 350);
});
profile.addEventListener("change", compile);
async function loadExample() {
  const request = ++exampleRequest;
  const simulation = simulations[example.value];
  hideBottling();
  hideTank();
  hideSolar();
  fixtureSource = undefined;
  if (simulation) {
    clearResult();
    source.readOnly = true;
    announce("Loading the simulation…");
    try {
      const module = await loadSimulationCompiler();
      if (request !== exampleRequest) return;
      fixtureSource = simulation.source(module);
      source.value = fixtureSource;
      exampleDetail.textContent = simulation.detail;
      simulation.show(module);
    } catch {
      if (request !== exampleRequest) return;
      source.readOnly = false;
      announce("Could not load the simulation. Reload the page and try again.", true);
      return;
    }
  } else {
    source.value = starter;
    exampleDetail.textContent = "A Boolean start condition supported by all three targets.";
  }
  source.readOnly = false;
  updateTargets();
  highlightSource("rust");
  compile();
}

example.addEventListener("change", loadExample);
reset.addEventListener("click", loadExample);
copy.addEventListener("click", async () => {
  const value = output.value;
  try {
    await navigator.clipboard.writeText(value);
    if (output.value === value) announce("Generated source copied.");
  } catch {
    if (output.value !== value) return;
    output.focus();
    output.select();
    announce("Generated source selected. Use your keyboard to copy it.");
  }
});

reset.disabled = false;
example.disabled = false;
const requestedExample = new URLSearchParams(location.search).get("example");
if (Array.from(example.options).some((option) => option.value === requestedExample)) {
  example.value = requestedExample;
}
loadExample();
