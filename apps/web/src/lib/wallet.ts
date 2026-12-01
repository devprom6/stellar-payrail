import {
  getAddress,
  isConnected,
  requestAccess,
  signTransaction,
} from "@stellar/freighter-api";
import { Networks } from "@stellar/stellar-sdk";

export type SandboxRole = "employer" | "recipient" | "arbiter";

export interface WalletState {
  mode: "sandbox" | "freighter";
  address: string;
  role: SandboxRole;
  freighterAvailable: boolean;
}

export const SANDBOX_PERSONAS: Record<
  SandboxRole,
  { label: string; address: string; description: string }
> = {
  employer: {
    label: "Employer (Treasury)",
    address: "GBEMPLOYER7PAYRAILSTELLARTESTNETACCOUNT000000000000001",
    description: "Funds streams, batch payrolls, and approves milestones",
  },
  recipient: {
    label: "Contractor (Recipient)",
    address: "GDCONTRACTORPAYRAILSTELLARTESTNETACCOUNT0000000000002",
    description: "Claims streamed USDC and submits milestone deliverables",
  },
  arbiter: {
    label: "Arbiter (Mediator)",
    address: "GAARBITER77PAYRAILSTELLARTESTNETACCOUNT00000000000003",
    description: "Resolves disputed milestones with programmable splits",
  },
};

export function shortenAddress(addr: string): string {
  if (addr.length <= 12) return addr;
  return `${addr.slice(0, 6)}...${addr.slice(-5)}`;
}

export async function detectFreighter(): Promise<boolean> {
  try {
    const res = await isConnected();
    return Boolean(res.isConnected);
  } catch {
    return false;
  }
}

export async function connectFreighter(): Promise<string> {
  const access = await requestAccess();
  if (access.error || !access.address) {
    const fallback = await getAddress();
    if (fallback.error || !fallback.address) {
      throw new Error(
        access.error?.message ?? "Freighter wallet connection rejected"
      );
    }
    return fallback.address;
  }
  return access.address;
}

export async function signWithFreighter(
  txXdr: string,
  address: string,
  networkPassphrase: string = Networks.TESTNET
): Promise<string> {
  const res = await signTransaction(txXdr, {
    networkPassphrase,
    address,
  });
  if (res.error || !res.signedTxXdr) {
    throw new Error(res.error?.message ?? "Transaction signing failed");
  }
  return res.signedTxXdr;
}
