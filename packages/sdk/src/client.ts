import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Networks,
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

  public async getProtocolConfig(): Promise<ProtocolConfig> {
    const raw = (await this.simulateRead("get_protocol_config", [])) as Record<
      string,
      unknown
    >;
    return {
      admin: String(raw.admin),
      feeCollector: String(raw.fee_collector),
      feeBps: Number(raw.fee_bps),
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

function parseEnumTag(val: unknown): string {
  if (typeof val === "string") return val;
  if (Array.isArray(val) && val.length > 0) return String(val[0]);
  return String(val);
}

function parseAgreement(raw: unknown): Agreement {
  const data = raw as Record<string, unknown>;
  const rawMilestones = Array.isArray(data.milestones) ? data.milestones : [];
  const milestones: Milestone[] = rawMilestones.map((item) => {
    const m = item as Record<string, unknown>;
    return {
      description: String(m.description),
      amount: BigInt(m.amount as string | number | bigint),
      status: parseEnumTag(m.status) as MilestoneStatus,
    };
  });

  return {
    id: BigInt(data.id as string | number | bigint),
    kind: parseEnumTag(data.kind) as AgreementKind,
    status: parseEnumTag(data.status) as AgreementStatus,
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
