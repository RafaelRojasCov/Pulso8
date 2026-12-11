#!/usr/bin/env bash
# Compila el motor a WebAssembly y lo copia a public/pulso8.wasm.
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build -p pulso8-engine-wasm --target wasm32-unknown-unknown --release
mkdir -p public
cp target/wasm32-unknown-unknown/release/pulso8_engine_wasm.wasm public/pulso8.wasm
