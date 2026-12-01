# PayRail — Programmable Cross-Border Payroll & Milestone Escrow on Stellar

**PayRail** (`stellar-payrail`) is a Stellar-native PayFi protocol and developer SDK for **streaming global payroll**, **milestone-based contractor escrow with on-chain arbitration**, and **instant cross-border FX settlement** via Stellar Path Payments and SEP-24 anchors.

Built exclusively for the Stellar ecosystem using **Soroban smart contracts (Rust)**, **Stellar Asset Contracts (SAC)**, **`@stellar/stellar-sdk`**, and **Freighter Wallet**.

---

## Live Stellar Testnet Deployment

| Item | Value |
|---|---|
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Contract ID** | `CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI` |
| **WASM Hash** | `f9e4e118a1ce6e635dd9e3b640a97e50890d21707967a75f34f50ed9122fbe67` |
| **Protocol Fee** | `50 bps` (0.50%) |
| **Stellar Expert** | [View Contract on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI) |
| **Stellar Lab** | [Inspect in Stellar Lab](https://lab.stellar.org/r/testnet/contract/CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI) |

---

## Why Stellar + Soroban?

Traditional cross-border contractor payroll loses **3–7%** to correspondent banking fees and takes **2–5 business days** to settle. PayRail combines:
1. **Soroban Programmable Escrow (`contracts/payrail-escrow`)** — Linear per-second streaming payroll with cliff support, atomic multi-recipient batch payrolls, and milestone escrows with configurable arbiter split resolution.
2. **Stellar Asset Contracts (SAC)** — Native USDC and Stellar-issued stablecoins flow directly through Soroban without wrapping or bridge risk.
3. **Stellar Path Payments & SEP-24 Anchors (`packages/sdk`)** — Recipients settle in local stablecoins (`EURC`, `NGNC`, `BRL`, `ARS`, `PHP`, `XLM`) in ~5 seconds and off-ramp via regulated SEP-24 anchors.

---

## Architecture

```mermaid
flowchart LR
    Employer["Employer / Treasury (Freighter)"] -->|"create_stream / create_batch_streams / create_milestone_escrow"| Soroban["PayRailEscrowContract (Soroban WASM)"]
    Soroban <-->|"SAC transfer (USDC)"| Vault["Contract Escrow Balance"]
    Contractor["Global Contractor"] -->|"claim_stream / submit_milestone"| Soroban
    Arbiter["Arbiter"] -->|"resolve_dispute (bps split)"| Soroban
    Contractor -->|"PathPaymentStrictSend"| SDEX["Stellar DEX / Path Payments"]
    SDEX -->|"SEP-1 / SEP-10 / SEP-24"| Anchor["Local Fiat Anchor Off-Ramp"]
```

---

## Monorepo Structure

```text
stellar-payrail/
├── contracts/
│   └── payrail-escrow/       # Soroban Rust smart contract + 7 unit tests
├── packages/
│   └── sdk/                  # @payrail/sdk (Soroban client, Path Payments, SEP-24 discovery)
├── apps/
│   └── web/                  # React + Vite + Tailwind dashboard (Freighter + Sandbox mode)
├── scripts/
│   ├── build-contracts.sh    # Optimized Soroban WASM build
│   └── deploy-testnet.sh     # One-command Stellar Testnet deploy & initialize
└── docs/
    └── ARCHITECTURE.md       # Technical architecture, invariants & security model
```

---

## Quickstart

### Prerequisites
- Rust + `wasm32v1-none` / `wasm32-unknown-unknown` target
- `stellar` CLI (`v28.0.0+`)
- Node.js (`v22+`) & `pnpm`

### 1. Test & Build Soroban Contract
```bash
cargo test --workspace
bash scripts/build-contracts.sh
```

### 2. Test & Build TypeScript SDK
```bash
pnpm install
pnpm --filter @payrail/sdk test
pnpm --filter @payrail/sdk build
```

### 3. Launch Web Dashboard
```bash
pnpm --filter @payrail/web build
pnpm dev:web
```

### 4. Deploy to Stellar Testnet
```bash
bash scripts/deploy-testnet.sh
```

---

## SDK Usage Example

```ts
import { PayRailClient, PathPaymentEngine, toStroops } from "@payrail/sdk";

const client = new PayRailClient({
  contractId: process.env.VITE_PAYRAIL_CONTRACT_ID!,
  network: "testnet",
});

const tx = await client.buildCreateStreamTx({
  employer: "GB...",
  recipient: "GD...",
  token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA", // Testnet USDC SAC
  totalAmount: toStroops("3000"),
  startTime: Math.floor(Date.now() / 1000),
  cliffTime: Math.floor(Date.now() / 1000) + 3 * 86400,
  endTime: Math.floor(Date.now() / 1000) + 30 * 86400,
  cancellable: true,
});
```

---

## Roadmap

| Milestone | Scope | Verification Deliverables |
|---|---|---|
| **M1 — Testnet MVP & SDK** *(Current)* | `payrail-escrow` Soroban contract, `@payrail/sdk`, Freighter + Sandbox Web UI | Passing unit tests, optimized WASM, public Testnet deployment |
| **M2 — Security Audit & SEP-24 Pilots** | External Soroban audit, SEP-10 WebAuth + live SEP-24 anchor off-ramp flows, passkey smart-wallet support | Audit report, 2 live regional anchor integrations |
| **M3 — Mainnet Launch & B2B Onboarding** | Mainnet deployment, treasury multi-sig support, CSV/API payroll automation | Mainnet contract, active B2B cohorts, monthly on-chain payroll volume KPIs |

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for contract invariants, TTL management, and security design.
