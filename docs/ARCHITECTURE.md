# PayRail — Technical Architecture Guide

## 1. Soroban Contract Design (`payrail-escrow`)

### Initialization & Governance
- **Atomic Constructor (`__constructor`):** Sets `admin`, `fee_collector`, `fee_bps` (hard-capped at `500` bps / 5%), and `paused = false` atomically at deployment, eliminating initialization front-running.
- **Governance Controls:**
  - `set_paused(paused)`: Admin-only circuit breaker that blocks new agreement creation (`ContractPaused`) while keeping `claim_stream`, `cancel_stream`, `approve_milestone`, `resolve_dispute`, and `cancel_expired_dispute` operational so user funds are never frozen.
  - `transfer_admin(new_admin)`: Requires two-party authorization (`admin.require_auth()` and `new_admin.require_auth()`).
  - `upgrade(new_wasm_hash)`: Admin-only contract upgrade via `env.deployer().update_current_contract(...)`.

### Storage & TTL Strategy
- **Instance Storage:** Holds `ProtocolConfig` and `AgreementCount`. Instance TTL is extended on every state-mutating call (`INSTANCE_TTL_THRESHOLD = 100_000`, `INSTANCE_TTL_EXTEND = 518_400`).
- **Persistent Storage:** Holds `Agreement(u64)` records and O(1) indexed per-party keys (`PartyCount(Address, role)`, `PartyAgreement(Address, role, idx)`) for employers (`0`), recipients (`1`), and arbiters (`2`), preventing unbounded ledger-entry bloat as agreement volume scales.

### Core Invariants
1. **Upfront Solvency & Checked Math:** Every `create_stream`, `create_batch_streams`, and `create_milestone_escrow` transfers `total_amount` from `employer` to the contract via Stellar Asset Contract (`token::Client`) before writing state. All amount, fee, and vesting arithmetic uses `checked_add`, `checked_mul`, and `checked_sub` (`PayRailError::Overflow`).
2. **Strict Authorization:**
   - `create_*`, `cancel_stream`, `approve_milestone`, `cancel_expired_dispute`: require `employer.require_auth()`.
   - `claim_stream`, `submit_milestone`: require `recipient.require_auth()`.
   - `raise_dispute`: requires `caller.require_auth()` where `caller` is `employer` or `recipient`.
   - `resolve_dispute`: requires `arbiter.require_auth()` with `recipient_bps <= 10_000`.
3. **Zero-Stuck-Funds Guarantee:** Cancelling a stream atomically settles accrued `claimable` funds to the recipient and refunds unvested funds to the employer. Disputed milestones split 100% of the milestone amount (`recipient_gross + employer_refund == milestone.amount`), and unresolved disputes can be reclaimed 100% by the employer after `DISPUTE_TIMEOUT_SECS` (14 days) via `cancel_expired_dispute`.

---

## 2. TypeScript SDK (`@payrail/sdk`)

- **`PayRailClient`:** Builds and prepares Soroban transactions via `rpc.Server.prepareTransaction`, submits signed XDRs with confirmation polling (`submitSignedTransaction`), decodes `PayRailError` codes (`decodePayRailError`), and simulates read-only queries (`getAgreement`, `getClaimable`, `getEmployerAgreements`, `getRecipientAgreements`, `getArbiterAgreements`, and paginated `*_page` variants).
- **`PathPaymentEngine`:** Queries Stellar Horizon `strictSendPaths` / `strictReceivePaths`, checks trustlines (`checkTrustline`), builds slippage-protected `pathPaymentStrictSend` transactions (`buildPathPaymentTx`), and submits signed transactions (`submitTransaction`).
- **`AnchorDiscovery`, `Sep10Client`, `Sep24Client`:** Parses SEP-1 `stellar.toml`, performs SEP-10 WebAuth challenge/JWT exchange, and initiates/polls SEP-24 interactive withdrawals.

---

## 3. Target Mainnet KPIs

- **Settlement Cost:** <$0.01 per payroll disbursement vs. $25–$45 traditional SWIFT wire fees.
- **Settlement Latency:** ~5 seconds ledger finality for stablecoin streaming and path-payment conversion.
- **Target Adoption (6 months post-Mainnet):** 25+ remote-first SMBs / DAOs, 250+ international contractors, $500k+ monthly recurring payroll volume on Stellar Mainnet.
