#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Building payrail-escrow Soroban WASM..."
stellar contract build --manifest-path contracts/payrail-escrow/Cargo.toml

WASM_PATH="target/wasm32v1-none/release/payrail_escrow.wasm"
if [[ ! -f "$WASM_PATH" ]]; then
  WASM_PATH="target/wasm32-unknown-unknown/release/payrail_escrow.wasm"
fi

if [[ -f "$WASM_PATH" ]]; then
  SIZE_BYTES=$(wc -c < "$WASM_PATH")
  echo "Built WASM: $WASM_PATH ($SIZE_BYTES bytes)"
else
  echo "Error: WASM output not found" >&2
  exit 1
fi
