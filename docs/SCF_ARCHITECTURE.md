# PayRail — Technical Architecture & SCF Review Guide

## 1. Soroban Contract Design (`payrail-escrow`)

### Storage & TTL Strategy
- **Instance Storage:** Holds `ProtocolConfig` (admin, fee collector, fee bps capped at `500` bps / 5%) and `AgreementCount`. Instance TTL is extended on every state-mutating call (`INSTANCE_TTL_THRESHOLD = 100_000`, `INSTANCE_TTL_EXTEND = 518_400`).
- **Persistent Storage:** Holds `Agreement(u64)` records and per-party index vectors (`EmployerAgreements(Address)`, `RecipientAgreements(Address)`), preventing unbounded instance-storage bloat as agreement volume scales.

### Core Invariants
1. **Upfront Solvency:** Every `create_stream`, `create_batch_streams`, and `create_milestone_escrow` transfers `total_amount` from `employer` to the contract via Stellar Asset Contract (`token::Client`) before writing state.
2. **Strict Authorization:**
   - `create_*`, `cancel_stream`, `approve_milestone`: require `employer.require_auth()`.
   - `claim_stream`, `submit_milestone`: require `recipient.require_auth()`.
   - `raise_dispute`: requires `caller.require_auth()` where `caller` is `employer` or `recipient`.
   - `resolve_dispute`: requires `arbiter.require_auth()` with `recipient_bps <= 10_000`.
3. **Zero-Stuck-Funds Guarantee:** Cancelling a stream atomically settles accrued `claimable` funds to the recipient and refunds unvested funds to the employer. Disputed milestones split 100% of the milestone amount (`recipient_gross + employer_refund == milestone.amount`).

---

## 2. TypeScript SDK (`@payrail/sdk`)

- **`PayRailClient`:** Builds and prepares Soroban transactions via `rpc.Server.prepareTransaction`, and simulates read-only queries (`get_agreement`, `get_claimable`, `get_employer_agreements`, `get_recipient_agreements`).
- **`PathPaymentEngine`:** Queries Stellar Horizon `strictSendPaths` and `strictReceivePaths` and builds slippage-protected `Operation.pathPaymentStrictSend` operations.
- **`AnchorDiscovery`:** Parses SEP-1 `stellar.toml` (`WEB_AUTH_ENDPOINT`, `TRANSFER_SERVER_SEP0024`) and queries SEP-24 `/info` endpoints for fiat withdrawal rails.

---

## 3. Target Mainnet KPIs (SCF Build Award)

- **Settlement Cost:** <$0.01 per payroll disbursement vs. $25–$45 traditional SWIFT wire fees.
- **Settlement Latency:** ~5 seconds ledger finality for stablecoin streaming and path-payment conversion.
- **Target Adoption (6 months post-Mainnet):** 25+ remote-first SMBs / DAOs, 250+ international contractors, $500k+ monthly recurring payroll volume on Stellar Mainnet.
