import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";

import type {
  Agreement,
  AgreementKind,
  AgreementStatus,
  BatchStreamItem,
  Milestone,
  MilestoneInput,
  MilestoneStatus,
  NetworkPreset,
  PayRailConfig,
  ProtocolConfig,
  StreamParams,
  SubmitTxResult,
} from "./types.js";

const DEFAULT_RPC_URLS: Record<NetworkPreset, string> = {
  testnet: "https://soroban-testnet.stellar.org",
  mainnet: "https://mainnet.sorobanrpc.com",
};

const DEFAULT_PASSPHRASES: Record<NetworkPreset, string> = {
  testnet: Networks.TESTNET,
  mainnet: Networks.PUBLIC,
};

const DUMMY_SOURCE_ACCOUNT =
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export const BPS_DENOMINATOR = 10_000n;

export const PAYRAIL_ERROR_MESSAGES: Record<number, string> = {
  1: "Contract is already initialized.",
  2: "Contract is not initialized.",
  3: "Unauthorized caller for this agreement action.",
  4: "Amount must be greater than zero.",
  5: "Invalid stream time range (check start, cliff, and end times).",
  6: "Protocol fee exceeds the 5.00% (500 bps) hard cap.",
  7: "Agreement not found on-chain.",
  8: "Invalid agreement type for this operation.",
  9: "This stream is non-cancellable.",
  10: "Agreement is already completed or cancelled.",
  11: "Nothing is currently claimable (before cliff or already claimed).",
  12: "Milestone index is out of bounds.",
  13: "Invalid milestone status transition.",
  14: "Batch or milestone list cannot be empty.",
  15: "Dispute split basis points cannot exceed 10,000 (100%).",
  16: "Arithmetic overflow in escrow calculation.",
  17: "Protocol is currently paused by the administrator.",
  18: "Dispute has not reached the 14-day timeout yet.",
};

/** Decode a Soroban contract error or RPC failure into a human-readable message. */
export function decodePayRailError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const match = raw.match(/Error\(Contract,\s*#(\d+)\)/);
  if (match) {
    const code = Number(match[1]);
    if (PAYRAIL_ERROR_MESSAGES[code]) {
      return `PayRail Error #${code}: ${PAYRAIL_ERROR_MESSAGES[code]}`;
    }
  }
  return raw;
}

/** Validate a Stellar account (G...) or contract (C...) StrKey address. */
export function isValidStellarAddress(address: string): boolean {
  const trimmed = address.trim();
  return (
    StrKey.isValidEd25519PublicKey(trimmed) || StrKey.isValidContract(trimmed)
  );
}

/** Compute protocol fee and net payout matching `disburse_with_fee` 1:1. */
export function computeProtocolFee(
  grossAmount: bigint,
  feeBps: number
): { fee: bigint; net: bigint } {
  const fee = (grossAmount * BigInt(feeBps)) / BPS_DENOMINATOR;
  return { fee, net: grossAmount - fee };
}

/** Convert a decimal token amount (e.g. "1250.50") to 7-decimal Stellar stroops. */
export function toStroops(amount: number | string, decimals = 7): bigint {
  const str = String(amount).trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new Error(`Invalid token amount: ${amount}`);
  }
  const [whole, frac = ""] = str.split(".");
  const paddedFrac = (frac + "0".repeat(decimals)).slice(0, decimals);
  return BigInt(whole) * 10n ** BigInt(decimals) + BigInt(paddedFrac);
}

/** Format 7-decimal Stellar stroops into a trimmed decimal string. */
export function fromStroops(stroops: bigint, decimals = 7): string {
  const neg = stroops < 0n;
  const abs = neg ? -stroops : stroops;
  const base = 10n ** BigInt(decimals);
  const whole = abs / base;
  const frac = (abs % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  const formatted = frac.length > 0 ? `${whole}.${frac}` : `${whole}`;
  return neg ? `-${formatted}` : formatted;
}

/**
 * Pure linear vesting calculation matching the `payrail-escrow` Soroban contract 1:1.
 */
export function computeVestedAmount(
  totalAmount: bigint,
  startTime: number,
  cliffTime: number,
  endTime: number,
  now: number
): bigint {
  if (now < cliffTime) return 0n;
  if (now >= endTime) return totalAmount;
  const elapsed = BigInt(Math.max(0, now - startTime));
  const duration = BigInt(Math.max(1, endTime - startTime));
  return (totalAmount * elapsed) / duration;
}

const AGREEMENT_KIND_BY_CODE: Record<number, AgreementKind> = {
  0: "Stream",
  1: "Milestone",
};

const AGREEMENT_STATUS_BY_CODE: Record<number, AgreementStatus> = {
  0: "Active",
  1: "Completed",
  2: "Cancelled",
};

const MILESTONE_STATUS_BY_CODE: Record<number, MilestoneStatus> = {
  0: "Pending",
  1: "Submitted",
  2: "Approved",
  3: "Disputed",
  4: "Resolved",
};

function parseEnumByMap<T extends string>(
  val: unknown,
  byCode: Record<number, T>,
  fallback: T
): T {
  if (typeof val === "number" && val in byCode) {
    return byCode[val];
  }
  if (typeof val === "bigint" && Number(val) in byCode) {
    return byCode[Number(val)];
  }
  if (typeof val === "string") {
    const asNum = Number(val);
    if (!Number.isNaN(asNum) && val.trim() !== "" && asNum in byCode) {
      return byCode[asNum];
    }
    return val as T;
  }
  if (Array.isArray(val) && val.length > 0) {
    return parseEnumByMap(val[0], byCode, fallback);
  }
  return fallback;
}

export function parseAgreementKind(val: unknown): AgreementKind {
  return parseEnumByMap(val, AGREEMENT_KIND_BY_CODE, "Stream");
}

export function parseAgreementStatus(val: unknown): AgreementStatus {
  return parseEnumByMap(val, AGREEMENT_STATUS_BY_CODE, "Active");
}

export function parseMilestoneStatus(val: unknown): MilestoneStatus {
  return parseEnumByMap(val, MILESTONE_STATUS_BY_CODE, "Pending");
}

export class PayRailClient {
  public readonly contractId: string;
  public readonly network: NetworkPreset;
  public readonly rpcUrl: string;
  public readonly networkPassphrase: string;
  public readonly server: rpc.Server;
  private readonly contract: Contract;

  constructor(config: PayRailConfig) {
    this.contractId = config.contractId;
    this.network = config.network ?? "testnet";
    this.rpcUrl = config.rpcUrl ?? DEFAULT_RPC_URLS[this.network];
    this.networkPassphrase =
      config.networkPassphrase ?? DEFAULT_PASSPHRASES[this.network];
    this.server = new rpc.Server(this.rpcUrl);
    this.contract = new Contract(this.contractId);
  }

  public async buildCreateStreamTx(params: StreamParams): Promise<Transaction> {
    const args = [
      Address.fromString(params.employer).toScVal(),
      Address.fromString(params.recipient).toScVal(),
      Address.fromString(params.token).toScVal(),
      nativeToScVal(params.totalAmount, { type: "i128" }),
      nativeToScVal(params.startTime, { type: "u64" }),
      nativeToScVal(params.cliffTime, { type: "u64" }),
      nativeToScVal(params.endTime, { type: "u64" }),
      nativeToScVal(params.cancellable, { type: "bool" }),
    ];
    return this.buildContractTx(params.employer, "create_stream", args);
  }

  public async buildBatchStreamsTx(
    employer: string,
    token: string,
    items: BatchStreamItem[]
  ): Promise<Transaction> {
    const scItems = items.map((item) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("cancellable", { type: "symbol" }),
          val: nativeToScVal(item.cancellable, { type: "bool" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("cliff_time", { type: "symbol" }),
          val: nativeToScVal(item.cliffTime, { type: "u64" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("end_time", { type: "symbol" }),
          val: nativeToScVal(item.endTime, { type: "u64" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("recipient", { type: "symbol" }),
          val: Address.fromString(item.recipient).toScVal(),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("start_time", { type: "symbol" }),
          val: nativeToScVal(item.startTime, { type: "u64" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("total_amount", { type: "symbol" }),
          val: nativeToScVal(item.totalAmount, { type: "i128" }),
        }),
      ])
    );

    const args = [
      Address.fromString(employer).toScVal(),
      Address.fromString(token).toScVal(),
      xdr.ScVal.scvVec(scItems),
    ];
    return this.buildContractTx(employer, "create_batch_streams", args);
  }

  public async buildClaimStreamTx(
    recipient: string,
    agreementId: bigint | number
  ): Promise<Transaction> {
    return this.buildContractTx(recipient, "claim_stream", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
    ]);
  }

  public async buildCancelStreamTx(
    employer: string,
    agreementId: bigint | number
  ): Promise<Transaction> {
    return this.buildContractTx(employer, "cancel_stream", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
    ]);
  }

  public async buildCreateMilestoneEscrowTx(
    employer: string,
    recipient: string,
    arbiter: string,
    token: string,
    milestones: MilestoneInput[]
  ): Promise<Transaction> {
    const scMilestones = milestones.map((m) =>
      xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: nativeToScVal("amount", { type: "symbol" }),
          val: nativeToScVal(m.amount, { type: "i128" }),
        }),
        new xdr.ScMapEntry({
          key: nativeToScVal("description", { type: "symbol" }),
          val: nativeToScVal(m.description, { type: "string" }),
        }),
      ])
    );

    const args = [
      Address.fromString(employer).toScVal(),
      Address.fromString(recipient).toScVal(),
      Address.fromString(arbiter).toScVal(),
      Address.fromString(token).toScVal(),
      xdr.ScVal.scvVec(scMilestones),
    ];
    return this.buildContractTx(employer, "create_milestone_escrow", args);
  }

  public async buildSubmitMilestoneTx(
    recipient: string,
    agreementId: bigint | number,
    milestoneIndex: number
  ): Promise<Transaction> {
    return this.buildContractTx(recipient, "submit_milestone", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
      nativeToScVal(milestoneIndex, { type: "u32" }),
    ]);
  }

  public async buildApproveMilestoneTx(
    employer: string,
    agreementId: bigint | number,
    milestoneIndex: number
  ): Promise<Transaction> {
    return this.buildContractTx(employer, "approve_milestone", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
      nativeToScVal(milestoneIndex, { type: "u32" }),
    ]);
  }

  public async buildRaiseDisputeTx(
    caller: string,
    agreementId: bigint | number,
    milestoneIndex: number
  ): Promise<Transaction> {
    return this.buildContractTx(caller, "raise_dispute", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
      nativeToScVal(milestoneIndex, { type: "u32" }),
      Address.fromString(caller).toScVal(),
    ]);
  }

  public async buildResolveDisputeTx(
    arbiter: string,
    agreementId: bigint | number,
    milestoneIndex: number,
    recipientBps: number
  ): Promise<Transaction> {
    return this.buildContractTx(arbiter, "resolve_dispute", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
      nativeToScVal(milestoneIndex, { type: "u32" }),
      nativeToScVal(recipientBps, { type: "u32" }),
    ]);
  }

  public async buildCancelExpiredDisputeTx(
    employer: string,
    agreementId: bigint | number,
    milestoneIndex: number
  ): Promise<Transaction> {
    return this.buildContractTx(employer, "cancel_expired_dispute", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
      nativeToScVal(milestoneIndex, { type: "u32" }),
    ]);
  }

  public async buildUpdateFeeTx(
    admin: string,
    feeCollector: string,
    feeBps: number
  ): Promise<Transaction> {
    return this.buildContractTx(admin, "update_fee", [
      Address.fromString(feeCollector).toScVal(),
      nativeToScVal(feeBps, { type: "u32" }),
    ]);
  }

  public async buildSetPausedTx(
    admin: string,
    paused: boolean
  ): Promise<Transaction> {
    return this.buildContractTx(admin, "set_paused", [
      nativeToScVal(paused, { type: "bool" }),
    ]);
  }

  public async buildTransferAdminTx(
    admin: string,
    newAdmin: string
  ): Promise<Transaction> {
    return this.buildContractTx(admin, "transfer_admin", [
      Address.fromString(newAdmin).toScVal(),
    ]);
  }

  /**
   * Submit a signed Soroban transaction XDR, poll until finalized, and decode its return value.
   */
  public async submitSignedTransaction<T = unknown>(
    signedXdr: string,
    options?: { pollIntervalMs?: number; timeoutMs?: number }
  ): Promise<SubmitTxResult<T>> {
    const pollIntervalMs = options?.pollIntervalMs ?? 1500;
    const timeoutMs = options?.timeoutMs ?? 60_000;

    const tx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    const sendRes = await this.server.sendTransaction(tx);

    if (sendRes.status === "ERROR") {
      throw new Error(
        `Transaction rejected by Soroban RPC: ${JSON.stringify(sendRes.errorResult ?? sendRes)}`
      );
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const txRes = await this.server.getTransaction(sendRes.hash);
      if (txRes.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        const returnValue = txRes.returnValue
          ? (scValToNative(txRes.returnValue) as T)
          : (undefined as T);
        return {
          hash: sendRes.hash,
          ledger: txRes.ledger,
          returnValue,
        };
      }
      if (txRes.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new Error(
          `Transaction failed on-chain (${sendRes.hash}): ${JSON.stringify(txRes.resultXdr ?? "FAILED")}`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }

    throw new Error(
      `Timed out waiting for transaction ${sendRes.hash} to confirm`
    );
  }

  public async getAgreement(agreementId: bigint | number): Promise<Agreement> {
    const raw = await this.simulateRead("get_agreement", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
    ]);
    return parseAgreement(raw);
  }

  public async getClaimable(agreementId: bigint | number): Promise<bigint> {
    const raw = await this.simulateRead("get_claimable", [
      nativeToScVal(BigInt(agreementId), { type: "u64" }),
    ]);
    return BigInt(raw as string | number | bigint);
  }

  public async getEmployerAgreements(employer: string): Promise<bigint[]> {
    const raw = await this.simulateRead("get_employer_agreements", [
      Address.fromString(employer).toScVal(),
    ]);
    return Array.isArray(raw) ? raw.map((v) => BigInt(v)) : [];
  }

  public async getRecipientAgreements(recipient: string): Promise<bigint[]> {
    const raw = await this.simulateRead("get_recipient_agreements", [
      Address.fromString(recipient).toScVal(),
    ]);
    return Array.isArray(raw) ? raw.map((v) => BigInt(v)) : [];
  }

  public async getArbiterAgreements(arbiter: string): Promise<bigint[]> {
    const raw = await this.simulateRead("get_arbiter_agreements", [
      Address.fromString(arbiter).toScVal(),
    ]);
    return Array.isArray(raw) ? raw.map((v) => BigInt(v)) : [];
  }

  public async getEmployerAgreementsPage(
    employer: string,
    offset: number,
    limit: number
  ): Promise<bigint[]> {
    const raw = await this.simulateRead("get_employer_agreements_page", [
      Address.fromString(employer).toScVal(),
      nativeToScVal(offset, { type: "u32" }),
      nativeToScVal(limit, { type: "u32" }),
    ]);
    return Array.isArray(raw) ? raw.map((v) => BigInt(v)) : [];
  }

  public async getRecipientAgreementsPage(
    recipient: string,
    offset: number,
    limit: number
  ): Promise<bigint[]> {
    const raw = await this.simulateRead("get_recipient_agreements_page", [
      Address.fromString(recipient).toScVal(),
      nativeToScVal(offset, { type: "u32" }),
      nativeToScVal(limit, { type: "u32" }),
    ]);
    return Array.isArray(raw) ? raw.map((v) => BigInt(v)) : [];
  }

  public async getArbiterAgreementsPage(
    arbiter: string,
    offset: number,
    limit: number
  ): Promise<bigint[]> {
    const raw = await this.simulateRead("get_arbiter_agreements_page", [
      Address.fromString(arbiter).toScVal(),
      nativeToScVal(offset, { type: "u32" }),
      nativeToScVal(limit, { type: "u32" }),
    ]);
    return Array.isArray(raw) ? raw.map((v) => BigInt(v)) : [];
  }

  public async getAgreementCount(): Promise<bigint> {
    const raw = await this.simulateRead("get_agreement_count", []);
    return BigInt(raw as string | number | bigint);
  }

  public async getProtocolConfig(): Promise<ProtocolConfig> {
    const raw = (await this.simulateRead("get_protocol_config", [])) as Record<
      string,
      unknown
    >;
    return {
      admin: String(raw.admin),
      feeCollector: String(raw.fee_collector),
      feeBps: Number(raw.fee_bps),
      paused: Boolean(raw.paused),
    };
  }

  private async buildContractTx(
    sourceAddress: string,
    method: string,
    args: xdr.ScVal[]
  ): Promise<Transaction> {
    const account = await this.server.getAccount(sourceAddress);
    const tx = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(60)
      .build();

    return this.server.prepareTransaction(tx);
  }

  private async simulateRead(
    method: string,
    args: xdr.ScVal[]
  ): Promise<unknown> {
    const dummyAccount = new Account(DUMMY_SOURCE_ACCOUNT, "0");
    const tx = new TransactionBuilder(dummyAccount, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    })
      .addOperation(this.contract.call(method, ...args))
      .setTimeout(30)
      .build();

    const sim = await this.server.simulateTransaction(tx);
    if (rpc.Api.isSimulationError(sim)) {
      throw new Error(`Soroban simulation failed for ${method}: ${sim.error}`);
    }
    if (!sim.result) {
      throw new Error(`No simulation result returned for ${method}`);
    }
    return scValToNative(sim.result.retval);
  }
}

export function parseAgreement(raw: unknown): Agreement {
  const data = raw as Record<string, unknown>;
  const rawMilestones = Array.isArray(data.milestones) ? data.milestones : [];
  const milestones: Milestone[] = rawMilestones.map((item) => {
    const m = item as Record<string, unknown>;
    return {
      description: String(m.description),
      amount: BigInt(m.amount as string | number | bigint),
      status: parseMilestoneStatus(m.status),
      disputedAt: Number(m.disputed_at ?? 0),
    };
  });

  return {
    id: BigInt(data.id as string | number | bigint),
    kind: parseAgreementKind(data.kind),
    status: parseAgreementStatus(data.status),
    employer: String(data.employer),
    recipient: String(data.recipient),
    arbiter: data.arbiter ? String(data.arbiter) : null,
    token: String(data.token),
    totalAmount: BigInt(data.total_amount as string | number | bigint),
    claimedAmount: BigInt(data.claimed_amount as string | number | bigint),
    startTime: Number(data.start_time),
    cliffTime: Number(data.cliff_time),
    endTime: Number(data.end_time),
    cancellable: Boolean(data.cancellable),
    milestones,
    createdAt: Number(data.created_at),
  };
}
