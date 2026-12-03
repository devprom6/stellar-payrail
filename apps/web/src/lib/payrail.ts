import {
  PayRailClient,
  type NetworkPreset,
  type SubmitTxResult,
} from "@payrail/sdk";
import type { Transaction } from "@stellar/stellar-sdk";
import type { DemoAgreementMeta, PayRailAgreementItem } from "./demo-data";
import { signWithFreighter } from "./wallet";

export const CONTRACT_ID =
  import.meta.env.VITE_PAYRAIL_CONTRACT_ID ??
  "CAJQOZAKLSXXB6QHHKZYLK7AQAPYBTRCTFXFU6MP3EBXQCE7TM5YTRDO";

export const STELLAR_NETWORK: NetworkPreset =
  import.meta.env.VITE_STELLAR_NETWORK === "mainnet" ? "mainnet" : "testnet";

export const SOROBAN_RPC_URL =
  import.meta.env.VITE_SOROBAN_RPC_URL || undefined;

export interface TokenPreset {
  label: string;
  symbol: string;
  contractId: string;
}

export const TOKEN_PRESETS: TokenPreset[] = [
  {
    label: "USDC (Testnet SAC)",
    symbol: "USDC",
    contractId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  },
  {
    label: "XLM (Testnet Native SAC)",
    symbol: "XLM",
    contractId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  },
];

export function createPayRailClient(): PayRailClient | null {
  if (!CONTRACT_ID) return null;
  return new PayRailClient({
    contractId: CONTRACT_ID,
    network: STELLAR_NETWORK,
    rpcUrl: SOROBAN_RPC_URL,
  });
}

function metaStorageKey(agreementId: bigint | number | string): string {
  return `payrail:meta:${CONTRACT_ID}:${agreementId.toString()}`;
}

export function saveAgreementMeta(
  agreementId: bigint | number | string,
  meta: DemoAgreementMeta
): void {
  try {
    localStorage.setItem(metaStorageKey(agreementId), JSON.stringify(meta));
  } catch {
    // Ignore storage quota errors in restricted environments
  }
}

export function getAgreementMeta(
  agreementId: bigint | number | string,
  fallbackTitle: string
): DemoAgreementMeta {
  try {
    const raw = localStorage.getItem(metaStorageKey(agreementId));
    if (raw) {
      return JSON.parse(raw) as DemoAgreementMeta;
    }
  } catch {
    // Ignore parse errors
  }
  return {
    title: fallbackTitle,
    recipientName: "On-Chain Party",
    corridor: "USDC → Local",
    destinationCode: "USDC",
    indicativeRate: 1,
  };
}

export async function loadOnChainAgreements(
  client: PayRailClient,
  walletAddress: string
): Promise<PayRailAgreementItem[]> {
  const [empIds, recIds, arbIds] = await Promise.all([
    client.getEmployerAgreements(walletAddress).catch(() => [] as bigint[]),
    client.getRecipientAgreements(walletAddress).catch(() => [] as bigint[]),
    client.getArbiterAgreements(walletAddress).catch(() => [] as bigint[]),
  ]);

  const uniqueIds = Array.from(
    new Set([...empIds, ...recIds, ...arbIds].map((id) => id.toString()))
  )
    .map((s) => BigInt(s))
    .sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));

  const agreements = await Promise.all(
    uniqueIds.map((id) => client.getAgreement(id))
  );

  return agreements.map((agreement) => ({
    agreement,
    meta: getAgreementMeta(
      agreement.id,
      `${agreement.kind} Agreement #${agreement.id.toString()}`
    ),
  }));
}

export async function signAndSubmitSoroban<T = unknown>(
  client: PayRailClient,
  tx: Transaction,
  signerAddress: string
): Promise<SubmitTxResult<T>> {
  const signedXdr = await signWithFreighter(
    tx.toXDR(),
    signerAddress,
    client.networkPassphrase
  );
  return client.submitSignedTransaction<T>(signedXdr);
}
