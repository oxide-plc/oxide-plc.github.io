# OxidePLC landing page

This is the source for [oxide-plc.github.io](https://oxide-plc.github.io/). The static site links to the existing public docs and runs the same OxidePLC
compiler as the CLI in a WebAssembly worker. Source stays in memory in the
browser. No backend, account, analytics, npm install, or external script is
required. The worker applies the compiler's input size limit and can be stopped
if compilation takes too long. It generates source only.

The playground opens with **Tank filling controller** selected. Drag the water level,
enter a sensor reading directly, or toggle the supply and automatic mode. The
pump adds 5 percentage points per second. Opening the drain removes 2.5 points
per second, so the level rises at half speed with both controls active. With
the pump off, the drain can lower the level until the pump starts again in
automatic mode or the tank reaches 0%. The simulator runs the original Rust
controller after each level update.

Select **Solar battery charger** to vary solar power, battery charge, and
battery temperature. The fictional controller has a low-solar cutoff, a full
battery latch, and a temperature fault that requires acknowledgement. Both
simulations use their own bundled Rust example for both simulation and SCL
generation. The output regenerates automatically after you pause while editing.

Select **Two-lane bottling line** to see a function block used by two independent
lanes. The controller source includes enum transitions, structured recipes,
fixed arrays, and a bounded repeat. The browser drives a native logical task,
timer, and counters outside the SCL source. Turn off **Run scans** to step
through each input snapshot and output. Each lane can jam and warm restart
independently.

## Local preview

From the repository root, with the repository's Rust toolchain:

```sh
git clone https://github.com/oxide-plc/oxide-plc.git .compiler
git -C .compiler checkout --detach e13d11accb442c27e2ff980440db8c42099e3b8915bf3833f20fc30b05486833
git -C .compiler apply ../site/compiler/wasm.patch
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
sh site/build.sh
python3 -m http.server 8765 --bind 127.0.0.1 --directory build/site
```

Open [localhost:8765](http://127.0.0.1:8765/). Serve the built directory over HTTP
rather than opening `index.html` as a file, because the worker loads an ES module
and a WebAssembly file. Rebuild and reload after changes.

Run the browser compiler parity checks from the repository root with Node 24+
after building the site:

```sh
cargo build --manifest-path .compiler/Cargo.toml -p oxideplc-cli --locked
node --test site/playground.test.mjs
```

The [project website](https://oxide-plc.github.io/) uses GitHub Pages
with GitHub Actions as its publishing source.
The [website workflow](../.github/workflows/pages.yml) builds and tests the WebAssembly
playground on pull requests, then uploads only `build/site/` to Pages after checks
pass on `main`. The built page references a content-versioned bundle of CSS,
JavaScript and WebAssembly so browsers load matching assets after a deployment.
Paths stay relative so the same build works on localhost.

The monogram is the unchanged `assets/icon.png` from the
[extension's v0.1.1 source](https://github.com/oxide-plc/vscode-oxideplc/blob/15866c8faaefa1843c4d61f8c6991ea90e5ebab8/assets/icon.png).
See [browser build dependencies](DEPENDENCIES.md) for dependency scope and notices.
