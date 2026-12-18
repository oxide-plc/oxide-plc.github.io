let wasm;

export async function loadSimulationCompiler() {
  wasm ??= import("./compiler/playground.js").then(async (module) => {
    await module.default();
    return module;
  }).catch((error) => {
    wasm = undefined;
    throw error;
  });
  return wasm;
}
