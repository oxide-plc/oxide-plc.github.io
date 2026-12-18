#!/bin/sh
set -eu

root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

if [ "$(wasm-bindgen --version)" != "wasm-bindgen 0.2.130" ]; then
    printf '%s\n' 'Install wasm-bindgen-cli 0.2.130 (see site/README.md).' >&2
    exit 1
fi

target="$root/target/playground"
out="$root/build/site"
cargo rustc --manifest-path site/compiler/Cargo.toml --target-dir "$target" \
    --locked --release --target wasm32-unknown-unknown -- \
    -C link-arg=-z -C link-arg=stack-size=33554432

mkdir -p "$root/build"
stage=$(mktemp -d "$root/build/site.XXXXXX")
trap 'rm -rf "$stage"' 0
trap 'exit 1' HUP INT TERM
bundle="$stage/bundle"
mkdir -p "$bundle/compiler" "$stage/assets"
cp site/public/*.css site/public/*.mjs site/public/*.png "$bundle/"
wasm-bindgen "$target/wasm32-unknown-unknown/release/oxideplc_playground.wasm" \
    --target web --out-dir "$bundle/compiler" --out-name playground --no-typescript

# Give the stylesheet, modules and WASM one shared URL version so a new page
# never loads a cached asset from an older build.
(
    cd "$bundle"
    shasum -a 256 ./*.css ./*.mjs ./*.png ./compiler/*.js ./compiler/*.wasm
) > "$stage/asset-digests"
asset_id=$(shasum -a 256 "$stage/asset-digests" | cut -d ' ' -f 1)
rm "$stage/asset-digests"
mv "$bundle" "$stage/assets/$asset_id"
sed "s|@ASSET_DIR@|./assets/$asset_id|g" site/public/index.html > "$stage/index.html"
cp LICENSE NOTICE THIRD_PARTY_NOTICES.md site/DEPENDENCIES.md site/PLAYGROUND_NOTICES.txt "$stage/"
# build/site is a generated tree. Replace it only after the staging build passes.
rm -rf "$out"
mv "$stage" "$out"
printf 'Built %s\n' "$out"
