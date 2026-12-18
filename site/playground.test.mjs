import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
const assets = new URL("../build/site/assets/", import.meta.url);
const bundles = readdirSync(assets, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^[a-f0-9]{64}$/.test(entry.name));
assert.equal(bundles.length, 1, "build a fresh site with sh site/build.sh");
const compiler = new URL(`${bundles[0].name}/compiler/`, assets);
const { default: init, bottling_source, generate, max_source_bytes, new_bottling_lane, new_solar, new_tank, solar_source, tank_source } =
  await import(new URL("playground.js", compiler));
await init({ module_or_path: readFileSync(new URL("playground_bg.wasm", compiler)) });
const exe = `.compiler/target/debug/oxideplc${process.platform === "win32" ? ".exe" : ""}`;
const work = mkdtempSync(join(tmpdir(), "oxideplc-playground-"));
after(() => rmSync(work, { recursive: true, force: true }));

for (const target of ["s7-1200", "s7-1500", "iec-st"]) {
  test(`WASM output matches the CLI for ${target}`, () => {
    const input = ".compiler/examples/valid/motor_control.rs";
    const path = join(work, `${target}.${target === "iec-st" ? "st" : "scl"}`);
    execFileSync(exe, ["build", input, "--target", target, "--output", path]);
    assert.equal(generate(readFileSync(input, "utf8"), target), readFileSync(path, "utf8"));
  });
}

test("WASM errors preserve the native diagnostic code and source location", () => {
  const source = "pub fn valid() -> bool { true }\n\npub fn invalid() -> bool { loop {} }";
  const path = join(work, "invalid.rs");
  writeFileSync(path, source);
  const native = spawnSync(exe, ["--message-format", "json", "check", path, "--target", "s7-1500"], { encoding: "utf8" });
  assert.equal(native.status, 1, native.error?.message);
  const { code, location } = JSON.parse(native.stderr);
  assert.throws(
    () => generate(source, "s7-1500"),
    ({ message }) => message.includes(`error[${code}]`)
      && message.includes(`playground.rs:${location.line}:${location.column}`),
  );
});

test("WASM enforces the compiler input limit", () => {
  assert.throws(() => generate(" ".repeat(max_source_bytes() + 1), "iec-st"), /source exceeds the 256 KiB limit/);
});

test("the bundled tank compiles and its simulation preserves hysteresis and fault state", () => {
  for (const target of ["s7-1200", "s7-1500"]) {
    const scl = generate(tank_source(), target);
    assert.match(scl, /^FUNCTION_BLOCK "ox_TankFill"/m);
    assert.equal(scl.match(/^DATA_BLOCK /gm)?.length, 2);
  }
  const tank = new_tank();
  try {
    assert.equal(tank.scan(26, true, true, false), false);
    assert.equal(tank.scan(25, true, true, false), true);
    assert.equal(tank.scan(79, true, true, false), true);
    assert.equal(tank.scan(80, true, true, false), false);
    assert.equal(tank.scan(20, true, true, false), true);
    assert.equal(tank.scan(20, true, false, false), false);
    assert.equal(tank.phase(), "Fault");
    assert.equal(tank.scan(20, true, false, true), false);
    assert.equal(tank.phase(), "Fault");
    assert.equal(tank.scan(101, true, true, true), false);
    assert.equal(tank.phase(), "Fault");
    assert.equal(tank.scan(20, true, true, false), false);
    assert.equal(tank.phase(), "Fault");
    assert.equal(tank.scan(20, true, true, true), false);
    assert.equal(tank.phase(), "Idle");
    assert.equal(tank.scan(20, true, true, false), true);
    assert.equal(tank.scan(-1, true, true, false), false);
    assert.equal(tank.phase(), "Fault");
  } finally {
    tank.free();
  }
});

test("the bundled charger compiles and handles low solar, full charge, and a latched temperature fault", () => {
  for (const target of ["s7-1200", "s7-1500"]) {
    const scl = generate(solar_source(), target);
    assert.match(scl, /^FUNCTION_BLOCK "ox_SolarCharger"/m);
    assert.match(scl, /^DATA_BLOCK "ox_ROOFTOP_CHARGER"/m);
  }
  const solar = new_solar();
  try {
    assert.equal(solar.scan(149, 70, 24, true, false), false);
    assert.equal(solar.phase(), "Waiting");
    assert.equal(solar.scan(150, 70, 24, true, false), true);
    assert.equal(solar.scan(150, 95, 24, true, false), false);
    assert.equal(solar.phase(), "Full");
    assert.equal(solar.scan(150, 91, 46, true, false), false);
    assert.equal(solar.phase(), "Fault");
    assert.equal(solar.scan(150, 91, 46, true, true), false);
    assert.equal(solar.phase(), "Fault");
    assert.equal(solar.scan(150, 91, 24, true, false), false);
    assert.equal(solar.phase(), "Fault");
    assert.equal(solar.scan(150, 91, 24, true, true), false);
    assert.equal(solar.phase(), "Waiting");
    assert.equal(solar.scan(150, 91, 24, true, false), false);
    assert.equal(solar.phase(), "Full");
    assert.equal(solar.scan(150, 90, 24, false, false), false);
    assert.equal(solar.scan(150, 90, 24, true, false), true);
  } finally {
    solar.free();
  }
});

test("the bottling controller emits two lanes and the host models independent scans", () => {
  for (const target of ["s7-1200", "s7-1500"]) {
    const scl = generate(bottling_source(), target);
    assert.match(scl, /^FUNCTION_BLOCK "ox_BottlingLane"/m);
    assert.match(scl, /^DATA_BLOCK "ox_LANE_A"/m);
    assert.match(scl, /^DATA_BLOCK "ox_LANE_B"/m);
    assert.match(scl, /^TYPE /m);
  }
  assert.throws(() => generate(bottling_source(), "iec-st"), /OXIDE-E0021/);

  const first = new_bottling_lane(false);
  const second = new_bottling_lane(true);
  function scan(lane, { bottle = false, volume = 500, sealed = true, jam = false, ack = false } = {}) {
    const reading = lane.scan(bottle, volume, sealed, true, jam, ack);
    try {
      return {
        phase: reading.phase, valve: reading.valve_open, elapsed: reading.elapsed_ms,
        accepted: reading.accepted, rejected: reading.rejected, batch: reading.batch_ready,
      };
    } finally {
      reading.free();
    }
  }
  function finishBottle(lane, input) {
    assert.equal(scan(lane, { ...input, bottle: true }).valve, true);
    for (let scanIndex = 0; scanIndex < 7; scanIndex++) assert.equal(scan(lane, input).valve, true);
    const filled = scan(lane, input);
    assert.equal(filled.elapsed, 1600);
    assert.equal(filled.phase, "Inspecting");
    assert.equal(filled.valve, false);
    return scan(lane, input);
  }
  try {
    assert.equal(scan(second, { jam: true }).phase, "Jammed");
    for (let accepted = 1; accepted <= 3; accepted++) {
      const result = finishBottle(first);
      assert.equal(result.phase, "Accepted");
      assert.equal(result.accepted, accepted);
      assert.equal(result.batch, accepted === 3);
    }
    assert.equal(scan(second).phase, "Jammed");
    assert.equal(scan(second, { ack: true }).phase, "Waiting");
    assert.equal(finishBottle(second, { volume: 420 }).rejected, 1);
    assert.equal(scan(second).accepted, 0);
    assert.equal(scan(first).accepted, 3);
    first.warm_restart();
    assert.deepEqual(scan(first), { phase: "Waiting", valve: false, elapsed: 0, accepted: 0, rejected: 0, batch: false });
    assert.equal(scan(second).rejected, 1);
  } finally {
    first.free();
    second.free();
  }
});
