#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

IDENTITY="${STELLAR_IDENTITY:-payrail-deployer}"
FEE_BPS="${PAYRAIL_FEE_BPS:-50}"

echo "1. Ensuring Testnet identity '$IDENTITY' exists..."
if ! stellar keys address "$IDENTITY" >/dev/null 2>&1; then
  stellar keys generate --global "$IDENTITY" --network testnet --fund
else
  stellar keys fund "$IDENTITY" --network testnet || true
fi

ADMIN_ADDR=$(stellar keys address "$IDENTITY")
echo "   Deployer / Admin address: $ADMIN_ADDR"

echo "2. Building Soroban contract WASM..."
bash scripts/build-contracts.sh
WASM_PATH="target/wasm32v1-none/release/payrail_escrow.wasm"
if [[ ! -f "$WASM_PATH" ]]; then
  WASM_PATH="target/wasm32-unknown-unknown/release/payrail_escrow.wasm"
fi

echo "3. Deploying contract to Stellar Testnet..."
CONTRACT_ID=$(stellar contract deploy \
  --wasm "$WASM_PATH" \
  --source "$IDENTITY" \
  --network testnet)
echo "   Deployed Contract ID: $CONTRACT_ID"

echo "4. Initializing PayRailEscrowContract (fee=${FEE_BPS} bps)..."
stellar contract invoke \
  --id "$CONTRACT_ID" \
  --source "$IDENTITY" \
  --network testnet \
  -- \
  initialize \
  --admin "$ADMIN_ADDR" \
  --fee_collector "$ADMIN_ADDR" \
  --fee_bps "$FEE_BPS"

ENV_FILE="$ROOT_DIR/apps/web/.env"
cat > "$ENV_FILE" <<EOF
VITE_PAYRAIL_CONTRACT_ID=$CONTRACT_ID
VITE_STELLAR_NETWORK=testnet
VITE_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
VITE_HORIZON_URL=https://horizon-testnet.stellar.org
EOF

echo "5. Wrote configuration to $ENV_FILE"
echo "Done! Run 'pnpm dev:web' to launch the dashboard."
