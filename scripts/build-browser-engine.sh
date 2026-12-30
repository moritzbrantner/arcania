#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ "$(wasm-bindgen --version)" != "wasm-bindgen 0.2.130" ]]; then
  echo 'Install wasm-bindgen-cli 0.2.130 with cargo install wasm-bindgen-cli --version 0.2.130 --locked' >&2
  exit 1
fi
output=frontend/arena-public/engine
features=()
if [[ "${1:-}" == "--workshop" ]]; then
  output=frontend/public/engine
  features=(--features workshop)
else
  bun scripts/fetch-board-kit.ts
fi
cargo build "${features[@]}" --locked -p rune-lanes-browser --target wasm32-unknown-unknown --release
wasm-bindgen --target web --out-dir "$output" --out-name rune_lanes_browser target/wasm32-unknown-unknown/release/rune_lanes_browser.wasm
