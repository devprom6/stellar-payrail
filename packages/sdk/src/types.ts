export type NetworkPreset = "testnet" | "mainnet";

export interface PayRailConfig {
  contractId: string;
  network?: NetworkPreset;
  rpcUrl?: string;
  horizonUrl?: string;
  networkPassphrase?: string;
}

export type AgreementKind = "Stream" | "Milestone";
export type AgreementStatus = "Active" | "Completed" | "Cancelled";
export type MilestoneStatus =
  | "Pending"
  | "Submitted"
  | "Approved"
  | "Disputed"
  | "Resolved";

export interface Milestone {
  description: string;
  amount: bigint;
  status: MilestoneStatus;
}

export interface MilestoneInput {
  description: string;
  amount: bigint;
}

export interface BatchStreamItem {
  recipient: string;
  totalAmount: bigint;
  startTime: number;
  cliffTime: number;
  endTime: number;
  cancellable: boolean;
}

export interface StreamParams {
  employer: string;
  recipient: string;
  token: string;
  totalAmount: bigint;
  startTime: number;
  cliffTime: number;
  endTime: number;
  cancellable: boolean;
}

export interface Agreement {
  id: bigint;
  kind: AgreementKind;
  status: AgreementStatus;
  employer: string;
  recipient: string;
  arbiter: string | null;
  token: string;
  totalAmount: bigint;
  claimedAmount: bigint;
  startTime: number;
  cliffTime: number;
  endTime: number;
  cancellable: boolean;
  milestones: Milestone[];
  createdAt: number;
}

export interface ProtocolConfig {
  admin: string;
  feeCollector: string;
  feeBps: number;
}

export interface AssetDescriptor {
  code: string;
  issuer?: string;
}

export interface PathQuote {
  sourceAsset: AssetDescriptor;
  destinationAsset: AssetDescriptor;
  sourceAmount: string;
  destinationAmount: string;
  effectiveRate: number;
  path: AssetDescriptor[];
}

export interface CorridorPreset {
  id: string;
  label: string;
  region: string;
  sourceCode: string;
  destinationCode: string;
  destinationCurrency: string;
  anchorDomain: string;
  indicativeRate: number;
  settlementTime: string;
}

export interface Sep24AssetInfo {
  enabled: boolean;
  minAmount?: number;
  maxAmount?: number;
  feeFixed?: number;
  feePercent?: number;
}

export interface Sep24AnchorInfo {
  domain: string;
  transferServerSep24: string | null;
  webAuthEndpoint: string | null;
  withdrawAssets: Record<string, Sep24AssetInfo>;
  depositAssets: Record<string, Sep24AssetInfo>;
}
