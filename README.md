# PayRail — Programmable Cross-Border Payroll & Milestone Escrow on Stellar

[![PayRail CI](https://github.com/devprom6/stellar-payrail/actions/workflows/ci.yml/badge.svg)](https://github.com/devprom6/stellar-payrail/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Stellar Soroban](https://img.shields.io/badge/Stellar-Soroban%20SDK%20v28-00C2FF.svg)](https://soroban.stellar.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6.svg)](packages/sdk)

**PayRail** (`stellar-payrail`) is a Stellar-native PayFi protocol, TypeScript SDK, and web console for **real-time streaming global payroll**, **milestone-based contractor escrow with on-chain arbitration**, and **instant cross-border FX settlement** via Stellar Path Payments and SEP-24 anchors.

Built exclusively for the Stellar ecosystem using **Soroban smart contracts (Rust)**, **Stellar Asset Contracts (SAC)**, **`@stellar/stellar-sdk`**, and **Freighter Wallet** — with zero EVM dependencies or cross-chain bridges.

---

## Table of Contents

- [Overview & Why Stellar](#overview--why-stellar)
- [Live Stellar Testnet Deployment](#live-stellar-testnet-deployment)
- [Core Capabilities](#core-capabilities)
- [System Architecture](#system-architecture)
- [Soroban Smart Contract Reference (`payrail-escrow`)](#soroban-smart-contract-reference-payrail-escrow)
- [TypeScript SDK Reference (`@payrail/sdk`)](#typescript-sdk-reference-payrailsdk)
- [Web Dashboard (`@payrail/web`)](#web-dashboard-payrailweb)
- [Monorepo Structure](#monorepo-structure)
- [Quickstart & Local Development](#quickstart--local-development)
- [Roadmap](#roadmap)
- [License](#license)

---

## Overview & Why Stellar

Global remote teams and distributed organizations paying international contractors still lose **3–7%** to correspondent banking fees and FX spreads, while waiting **2–5 business days** for settlement. Meanwhile, contractors face non-payment risk and employers face upfront delivery risk.

| Dimension | Traditional Wire / Remittance | PayRail on Stellar + Soroban |
|---|---|---|
| **Settlement Finality** | 2–5 business days | **~5 seconds** |
| **Network Fee** | $25–$45 wire + 3–7% FX spread | **<$0.01** network fee + SDEX orderbook FX |
| **Payroll Cadence** | Monthly / bi-weekly batch | **Per-second linear streaming** with optional cliff |
| **Contractor Protection** | Invoice & hope | **Upfront SAC escrow** + milestone arbitration |
| **Local Fiat Off-Ramp** | Fragmented bank corridors | **Stellar Path Payments + SEP-24 anchors** |
| **Custody & Trust** | Custodial intermediary | **Non-custodial Soroban smart contract** |

---

## Live Stellar Testnet Deployment

`PayRailEscrowContract` is deployed and initialized on Stellar Testnet:

| Property | Value |
|---|---|
| **Network** | Stellar Testnet (`Test SDF Network ; September 2015`) |
| **Contract ID** | `CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI` |
| **WASM Hash** | `f9e4e118a1ce6e635dd9e3b640a97e50890d21707967a75f34f50ed9122fbe67` |
| **WASM Size** | `20,339 bytes` (optimized) |
| **Protocol Fee** | `50 bps` (`0.50%`, hard-capped at `500 bps` / `5.00%`) |
| **Stellar Expert** | [View Contract on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI) |
| **Stellar Lab** | [Inspect in Stellar Lab](https://lab.stellar.org/r/testnet/contract/CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI) |

Verify the live contract state directly with the Stellar CLI:

```bash
stellar contract invoke \
  --id CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI \
  --network testnet \
  -- get_protocol_config
```

---

## Core Capabilities

### 1. Linear Streaming Payroll with Cliff & Cancellation
- Employers fund a stream upfront via Stellar Asset Contract (`token::Client::transfer`).
- Funds vest linearly every second from `start_time` to `end_time`, respecting an optional `cliff_time` (`0` claimable before cliff).
- Recipients can withdraw accrued funds at any time via `claim_stream`.
- If `cancellable` is `true`, the employer can call `cancel_stream`, which atomically settles accrued pay to the recipient and refunds the unvested remainder to the employer.

### 2. Atomic Batch Payroll (`create_batch_streams`)
- Fund an entire international payroll run (multiple recipients, amounts, and schedules) in a **single atomic token transfer** and one Soroban transaction.
- Eliminates partial-failure states and reduces transaction overhead for treasury teams.

### 3. Milestone Escrow & On-Chain Arbitration
- Employers lock funds for multi-phase deliverables (`MilestoneInput[]`) with a designated `arbiter` address.
- **Lifecycle:**
  ```mermaid
  stateDiagram-v2
      [*] --> Pending
      Pending --> Submitted : submit_milestone (recipient)
      Pending --> Approved : approve_milestone (employer)
      Submitted --> Approved : approve_milestone (employer)
      Pending --> Disputed : raise_dispute (employer/recipient)
      Submitted --> Disputed : raise_dispute (employer/recipient)
      Disputed --> Resolved : resolve_dispute (arbiter bps split)
      Approved --> [*]
      Resolved --> [*]
  ```
- When all milestones reach `Approved` or `Resolved`, the agreement automatically transitions to `Completed`.

### 4. Stellar Path Payments & SEP-24 Anchor Off-Ramps
- `@payrail/sdk` includes `PathPaymentEngine` to query Stellar Horizon `strictSendPaths` and `strictReceivePaths` and construct slippage-protected `Operation.pathPaymentStrictSend` transactions.
- `AnchorDiscovery` parses SEP-1 `stellar.toml` files (`WEB_AUTH_ENDPOINT`, `TRANSFER_SERVER_SEP0024`) and queries SEP-24 `/info` endpoints for local fiat withdrawal rails.

---

## System Architecture

```mermaid
flowchart LR
    Employer["Employer / Treasury (Freighter)"] -->|"create_stream / create_batch_streams / create_milestone_escrow"| Soroban["PayRailEscrowContract (Soroban WASM)"]
    Soroban <-->|"SAC transfer (USDC)"| Vault["Contract Escrow Balance"]
    Contractor["Global Contractor"] -->|"claim_stream / submit_milestone"| Soroban
    Arbiter["Arbiter"] -->|"resolve_dispute (bps split)"| Soroban
    Contractor -->|"PathPaymentStrictSend"| SDEX["Stellar DEX / Path Payments"]
    SDEX -->|"SEP-1 / SEP-10 / SEP-24"| Anchor["Local Fiat Anchor Off-Ramp"]
```

### End-to-End Payment Flow

```mermaid
sequenceDiagram
    participant E as Employer
    participant C as PayRailEscrowContract
    participant R as Contractor
    participant H as Stellar SDEX / Anchor

    E->>C: create_stream / create_milestone_escrow (SAC transfer)
    Note over C: Funds locked in contract escrow
    R->>C: claim_stream / submit_milestone
    E->>C: approve_milestone (or Arbiter resolve_dispute)
    C->>R: Net USDC payout (minus protocol fee)
    R->>H: PathPaymentStrictSend (USDC -> EURC/NGNC/BRL/ARS/PHP)
    H-->>R: Local fiat off-ramp via SEP-24
```

---

## Soroban Smart Contract Reference (`payrail-escrow`)

Source: [`contracts/payrail-escrow/src/`](contracts/payrail-escrow/src)

### Exported Functions

| Function | Caller Auth | Description |
|---|---|---|
| `__constructor(admin, fee_collector, fee_bps)` | Deployer (atomic) | Atomically initializes protocol admin, fee collector, `paused = false`, and fee (`<= 500` bps) on deploy. |
| `update_fee(fee_collector, fee_bps)` | `admin` | Updates fee collector and fee bps (`<= 500` bps). |
| `set_paused(paused)` | `admin` | Pauses/unpauses new agreement creation without freezing existing claims or refunds. |
| `transfer_admin(new_admin)` | `admin` + `new_admin` | Two-party authorized protocol admin transfer. |
| `upgrade(new_wasm_hash)` | `admin` | Upgrades contract WASM via `update_current_contract`. |
| `create_stream(employer, recipient, token, total_amount, start_time, cliff_time, end_time, cancellable)` | `employer` | Creates and funds a linear vesting stream; returns `u64` agreement ID. |
| `create_batch_streams(employer, token, items)` | `employer` | Atomically funds multiple `BatchStreamItem`s in one transfer; returns `Vec<u64>`. |
| `get_claimable(agreement_id)` | Read-only | Returns currently claimable amount for a stream. |
| `claim_stream(agreement_id)` | `recipient` | Disburses accrued stream balance (net of fee); marks `Completed` at 100%. |
| `cancel_stream(agreement_id)` | `employer` | Settles accrued pay to recipient and refunds unvested balance to employer. |
| `create_milestone_escrow(employer, recipient, arbiter, token, milestones)` | `employer` | Creates and funds a multi-milestone escrow and indexes `arbiter`; returns `u64` agreement ID. |
| `submit_milestone(agreement_id, milestone_index)` | `recipient` | Transitions milestone `Pending -> Submitted`. |
| `approve_milestone(agreement_id, milestone_index)` | `employer` | Releases milestone funds (net of fee); marks `Approved`. |
| `raise_dispute(agreement_id, milestone_index, caller)` | `employer` or `recipient` | Transitions milestone `Pending | Submitted -> Disputed` and records `disputed_at`. |
| `resolve_dispute(agreement_id, milestone_index, recipient_bps)` | `arbiter` | Splits disputed milestone between recipient (`recipient_bps / 10_000`) and employer refund. |
| `cancel_expired_dispute(agreement_id, milestone_index)` | `employer` | Reclaims 100% of a disputed milestone if unresolved after 14 days (`DISPUTE_TIMEOUT_SECS`). |
| `get_agreement(agreement_id)` | Read-only | Returns full `Agreement` struct. |
| `get_employer_agreements(employer)` / `_page` | Read-only | Returns `Vec<u64>` of agreement IDs created by `employer` (O(1) indexed, paginated). |
| `get_recipient_agreements(recipient)` / `_page` | Read-only | Returns `Vec<u64>` of agreement IDs assigned to `recipient` (O(1) indexed, paginated). |
| `get_arbiter_agreements(arbiter)` / `_page` | Read-only | Returns `Vec<u64>` of agreement IDs assigned to `arbiter` (O(1) indexed, paginated). |
| `get_protocol_config()` | Read-only | Returns `ProtocolConfig` (`admin`, `fee_collector`, `fee_bps`, `paused`). |
| `get_agreement_count()` | Read-only | Returns total agreements created (`u64`). |

### Error Codes (`PayRailError`)

| Code | Variant | Meaning |
|---|---|---|
| `1` | `AlreadyInitialized` | Reserved legacy error code |
| `2` | `NotInitialized` | Contract not yet initialized |
| `3` | `Unauthorized` | Caller lacks permission for this action |
| `4` | `InvalidAmount` | Amount must be `> 0` |
| `5` | `InvalidTimeRange` | Invalid `start_time` / `cliff_time` / `end_time` ordering |
| `6` | `FeeTooHigh` | `fee_bps > 500` (5.00% cap) |
| `7` | `AgreementNotFound` | Unknown `agreement_id` |
| `8` | `InvalidAgreementType` | Stream method called on Milestone (or vice versa) |
| `9` | `NotCancellable` | `cancel_stream` called on non-cancellable stream |
| `10` | `AgreementInactive` | Agreement is already `Completed` or `Cancelled` |
| `11` | `NothingToClaim` | `claimable <= 0` |
| `12` | `InvalidMilestoneIndex` | Milestone index out of bounds |
| `13` | `InvalidMilestoneStatus` | Invalid milestone state transition |
| `14` | `EmptyBatch` | Empty `items` or `milestones` vector |
| `15` | `InvalidSplitBps` | `recipient_bps > 10_000` |
| `16` | `Overflow` | Checked arithmetic overflow |
| `17` | `ContractPaused` | New agreement creation paused by admin |
| `18` | `DisputeNotTimedOut` | Dispute has not reached the 14-day timeout |

### Security & Storage Design
- **Instance Storage** stores `ProtocolConfig` and `AgreementCount`, extending TTL (`100_000` threshold / `518_400` ledgers) on mutations.
- **Persistent Storage** stores `Agreement(u64)` and O(1) per-party indexed keys (`PartyCount(Address, role)`, `PartyAgreement(Address, role, idx)`) for employers, recipients, and arbiters with `1_036_800` ledger TTL extensions, preventing unbounded vector bloat.
- **Structured Events:** All mutations emit Soroban `#[contractevent]` events including `agreement_id` topics for off-chain indexing.
- **Zero-Stuck-Funds Invariant:** All stream cancellations, dispute splits, and 14-day expired dispute reclaims account for 100% of escrowed tokens (`net + fee + refund == gross`).

---

## TypeScript SDK Reference (`@payrail/sdk`)

Source: [`packages/sdk/src/`](packages/sdk/src)

### 1. Streaming & Escrow Client (`PayRailClient`)

```ts
import { PayRailClient, toStroops, fromStroops } from "@payrail/sdk";

const client = new PayRailClient({
  contractId: "CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI",
  network: "testnet",
});

// Build an unsigned Soroban transaction for Freighter or keypair signing
const tx = await client.buildCreateStreamTx({
  employer: "GB...",
  recipient: "GD...",
  token: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  totalAmount: toStroops("3000"),
  startTime: Math.floor(Date.now() / 1000),
  cliffTime: Math.floor(Date.now() / 1000) + 3 * 86400,
  endTime: Math.floor(Date.now() / 1000) + 30 * 86400,
  cancellable: true,
});

// Read-only RPC simulations
const agreement = await client.getAgreement(1);
const claimable = await client.getClaimable(1);
console.log("Claimable USDC:", fromStroops(claimable));
```

### 2. Stellar Path Payments FX (`PathPaymentEngine`)

```ts
import { PathPaymentEngine, CORRIDOR_PRESETS } from "@payrail/sdk";

const fx = new PathPaymentEngine("testnet");

const quotes = await fx.findStrictSendPaths(
  { code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" },
  "1000.0000000",
  { code: "XLM" }
);

if (quotes.length > 0) {
  const op = fx.buildPathPaymentStrictSendOp({
    sourceAsset: quotes[0].sourceAsset,
    sendAmount: quotes[0].sourceAmount,
    destination: "GD...",
    destinationAsset: quotes[0].destinationAsset,
    expectedDestAmount: quotes[0].destinationAmount,
    slippageBps: 100, // 1.00% max slippage
    path: quotes[0].path,
  });
}
```

#### Built-in Corridor Presets (`CORRIDOR_PRESETS`)

| Corridor | Region | Destination | Anchor Domain |
|---|---|---|---|
| `USDC → EURC` | Europe (SEPA) | `EUR` | `circle.com` |
| `USDC → NGNC` | West Africa | `NGN` | `linkio.africa` |
| `USDC → BRL` | LATAM (PIX) | `BRL` | `ntokens.com` |
| `USDC → ARS` | LATAM | `ARS` | `vibrant.app` |
| `USDC → PHP` | Southeast Asia | `PHP` | `coins.ph` |
| `USDC → XLM` | Global Stellar | `XLM` | `stellar.org` |

### 3. SEP-1, SEP-10 & SEP-24 Anchor Off-Ramps (`AnchorDiscovery`, `Sep10Client`, `Sep24Client`)

```ts
import { AnchorDiscovery, Sep10Client, Sep24Client } from "@payrail/sdk";

const anchors = new AnchorDiscovery();
const info = await anchors.discoverAnchor("testanchor.stellar.org");

const sep10 = new Sep10Client(info.webAuthEndpoint!);
const challenge = await sep10.fetchChallenge("G...");
// Sign challenge.transaction with Freighter / Keypair, then exchange for JWT:
const jwt = await sep10.submitChallenge(signedChallengeXdr);

const sep24 = new Sep24Client(info.transferServerSep24!);
const withdraw = await sep24.startInteractiveWithdraw({
  jwtToken: jwt,
  assetCode: "USDC",
  account: "G...",
  amount: "100",
});
```

Additional SDK utilities:
- `submitSignedTransaction()` — submits signed Soroban XDR, polls `getTransaction`, and decodes `returnValue`.
- `decodePayRailError()` — maps `Error(Contract, #1..#18)` into human-readable messages.
- `computeProtocolFee()` & `isValidStellarAddress()` — fee math and Stellar StrKey validation.
- `PathPaymentEngine.buildPathPaymentTx()` — builds Horizon `pathPaymentStrictSend` transactions with automatic `changeTrust` when needed.

---

## Web Dashboard (`@payrail/web`)

Source: [`apps/web/src/`](apps/web/src)

The React + Vite + Tailwind CSS v4 dashboard provides:
- **Live Soroban RPC + Freighter Execution** (`@stellar/freighter-api` v6) & **Interactive Sandbox Mode** (toggle between `Employer`, `Recipient`, and `Arbiter` personas without requiring browser extensions).
- **Overview & Agreements:** On-chain agreement sync (`employer`, `recipient`, and `arbiter` indexes), live 1-second ticking streamed progress bars, net payout after protocol fee, claim/cancel actions, milestone submission/approval, arbiter split-resolution slider, and 14-day expired dispute reclaim.
- **Atomic Batch Payroll:** Multi-recipient table with CSV paste import (`Name, Address, USDC, Days`), token SAC selector, StrKey validation, and single-transaction `create_batch_streams` execution.
- **FX Corridors & Off-Ramps:** Live Horizon `PathPaymentStrictSend` quote & swap execution (with automatic trustline check/creation) alongside SEP-1 / SEP-10 / SEP-24 interactive anchor withdrawals.

### Environment Variables (`apps/web/.env`)

See [`apps/web/.env.example`](apps/web/.env.example):

```env
VITE_PAYRAIL_CONTRACT_ID=CCBW65LH6QB6N5ORT2WSMQZ2XUU7ZFGUJTPRYIJLB77UBZCKABRMUCPI
VITE_STELLAR_NETWORK=testnet
VITE_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org
VITE_HORIZON_URL=https://horizon-testnet.stellar.org
```

---

## Monorepo Structure

```text
stellar-payrail/
├── .github/workflows/
│   └── ci.yml                    # Rust contract tests/WASM + SDK tests/build + Web build
├── contracts/
│   └── payrail-escrow/
│       ├── Cargo.toml
│       └── src/
│           ├── lib.rs            # Contract entrypoint & business logic (17 functions)
│           ├── storage.rs        # Instance & persistent storage + TTL helpers
│           ├── types.rs          # Errors, Agreement, Milestone, BatchStreamItem, DataKey
│           └── test.rs           # 7 Soroban integration unit tests
├── packages/
│   └── sdk/
│       ├── package.json
│       └── src/
│           ├── client.ts         # PayRailClient, stroops math, computeVestedAmount
│           ├── path-payments.ts  # PathPaymentEngine & CORRIDOR_PRESETS
│           ├── sep.ts            # AnchorDiscovery & parseStellarToml
│           ├── types.ts
│           └── __tests__/        # Vitest unit suites (6 tests)
├── apps/
│   └── web/
│       ├── .env.example
│       └── src/
│           ├── App.tsx
│           ├── lib/              # wallet.ts (Freighter + Sandbox), demo-data.ts
│           └── components/       # Navbar, StatsOverview, AgreementCard, BatchPayrollPanel,
│                                 # CreateAgreementModal, CorridorQuotePanel
├── scripts/
│   ├── build-contracts.sh        # Builds & reports optimized WASM size
│   └── deploy-testnet.sh         # Funds deployer via Friendbot, deploys & initializes contract
├── docs/
│   └── ARCHITECTURE.md           # Storage layout, invariants & security model
├── Cargo.toml
├── package.json
├── pnpm-workspace.yaml
└── LICENSE                       # Apache-2.0
```

---

## Quickstart & Local Development

### Prerequisites
- **Rust** (`1.84+`) with `wasm32v1-none` or `wasm32-unknown-unknown` target
- **Stellar CLI** (`v25.2.0+`, tested with `v28.0.0`)
- **Node.js** (`v22+`) & **pnpm** (`v10+` / `v12+`)

### 1. Run Soroban Contract Tests & Build WASM
```bash
cargo test --workspace
bash scripts/build-contracts.sh
```

### 2. Install Dependencies, Test & Build SDK
```bash
pnpm install --config.dangerously-allow-all-builds=true
pnpm --filter @payrail/sdk test
pnpm --filter @payrail/sdk build
```

### 3. Build & Run the Web Dashboard
```bash
pnpm --filter @payrail/web build
pnpm dev:web
```

### 4. Deploy Your Own Instance to Stellar Testnet
```bash
bash scripts/deploy-testnet.sh
```
This script generates/funds a `payrail-deployer` Testnet identity, builds the optimized WASM, deploys and initializes the contract, and writes `VITE_PAYRAIL_CONTRACT_ID` to `apps/web/.env`.

---

## Roadmap

### Phase 1 — Core Protocol & Testnet MVP *(Completed)*
- [x] `payrail-escrow` Soroban smart contract (linear streaming with cliff, atomic batch payroll, milestone escrow, arbiter split resolution)
- [x] `@payrail/sdk` TypeScript client, `PathPaymentEngine`, and `AnchorDiscovery`
- [x] React + Vite + Tailwind CSS v4 web console with Interactive Sandbox & Freighter wallet support
- [x] GitHub Actions CI pipeline for Soroban Rust tests, release WASM build, SDK tests, and web build

### Phase 2 — Full-Stack Integration, Hardening & SEP-24 *(Completed)*
- [x] Contract hardening: atomic `__constructor`, O(1) paginated party/arbiter indexing, checked arithmetic, pause/admin-transfer/upgrade governance, 14-day dispute timeout recovery, and `#[contractevent]` events
- [x] SDK completeness: numeric Soroban enum decoding, `submitSignedTransaction` confirmation polling, `decodePayRailError`, `Sep10Client` + `Sep24Client`, and `buildPathPaymentTx` with trustline checks
- [x] Web console live integration: on-chain agreement sync, Freighter signing & submission, address-based role enforcement, protocol fee display, live Horizon path-payment execution, and SEP-10/SEP-24 interactive withdrawals

### Phase 3 — Security Audit, Off-Chain Indexing & Regional Pilots *(Upcoming)*
- [ ] External third-party Soroban smart contract security audit & formal invariant verification
- [ ] Dedicated off-chain indexer (PostgreSQL + Horizon/RPC event ingestion) for cross-device agreement metadata & analytics
- [ ] Live regional SEP-24 anchor pilot integrations (SEPA EURC, West Africa NGNC, LATAM BRL/ARS)
- [ ] Passkey smart-wallet support (SEP-53 / Soroban WebAuthn) for frictionless contractor onboarding

### Phase 4 — Mainnet Launch & Enterprise Treasury *(Planned)*
- [ ] Stellar Mainnet contract deployment & multi-sig admin governance
- [ ] Enterprise treasury multi-sig approval workflows & scheduled recurring CSV/API payroll runs
- [ ] Automated tax/invoice PDF exports and accounting ERP webhooks

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for contract invariants, TTL management, and security design.

---

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
