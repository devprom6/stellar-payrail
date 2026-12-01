import { Asset, Horizon, Operation, xdr } from "@stellar/stellar-sdk";
import type {
  AssetDescriptor,
  CorridorPreset,
  NetworkPreset,
  PathQuote,
} from "./types.js";

const DEFAULT_HORIZON_URLS: Record<NetworkPreset, string> = {
  testnet: "https://horizon-testnet.stellar.org",
  mainnet: "https://horizon.stellar.org",
};

export const CORRIDOR_PRESETS: CorridorPreset[] = [
  {
    id: "usdc-eurc",
    label: "USDC → EURC (Eurozone)",
    region: "Europe (SEPA)",
    sourceCode: "USDC",
    destinationCode: "EURC",
    destinationCurrency: "EUR",
    anchorDomain: "circle.com",
    indicativeRate: 0.924,
    settlementTime: "~5 sec",
  },
  {
    id: "usdc-ngnc",
    label: "USDC → NGNC (Nigeria)",
    region: "West Africa",
    sourceCode: "USDC",
    destinationCode: "NGNC",
    destinationCurrency: "NGN",
    anchorDomain: "linkio.africa",
    indicativeRate: 1585.0,
    settlementTime: "~5 sec",
  },
  {
    id: "usdc-brl",
    label: "USDC → BRL (Brazil)",
    region: "LATAM (PIX)",
    sourceCode: "USDC",
    destinationCode: "BRL",
    destinationCurrency: "BRL",
    anchorDomain: "ntokens.com",
    indicativeRate: 5.78,
    settlementTime: "~5 sec",
  },
  {
    id: "usdc-ars",
    label: "USDC → ARS (Argentina)",
    region: "LATAM",
    sourceCode: "USDC",
    destinationCode: "ARS",
    destinationCurrency: "ARS",
    anchorDomain: "vibrant.app",
    indicativeRate: 1015.0,
    settlementTime: "~5 sec",
  },
  {
    id: "usdc-php",
    label: "USDC → PHP (Philippines)",
    region: "Southeast Asia",
    sourceCode: "USDC",
    destinationCode: "PHP",
    destinationCurrency: "PHP",
    anchorDomain: "coins.ph",
    indicativeRate: 58.6,
    settlementTime: "~5 sec",
  },
  {
    id: "usdc-xlm",
    label: "USDC → XLM (Native)",
    region: "Global Stellar",
    sourceCode: "USDC",
    destinationCode: "XLM",
    destinationCurrency: "XLM",
    anchorDomain: "stellar.org",
    indicativeRate: 2.35,
    settlementTime: "~5 sec",
  },
];

export function toStellarAsset(descriptor: AssetDescriptor): Asset {
  if (!descriptor.issuer || descriptor.code.toUpperCase() === "XLM") {
    return Asset.native();
  }
  return new Asset(descriptor.code, descriptor.issuer);
}

export function fromHorizonAsset(record: {
  asset_type: string;
  asset_code?: string;
  asset_issuer?: string;
}): AssetDescriptor {
  if (record.asset_type === "native") {
    return { code: "XLM" };
  }
  return {
    code: record.asset_code ?? "UNKNOWN",
    issuer: record.asset_issuer,
  };
}

export class PathPaymentEngine {
  public readonly server: Horizon.Server;

  constructor(networkOrUrl: NetworkPreset | string = "testnet") {
    const url =
      networkOrUrl === "testnet" || networkOrUrl === "mainnet"
        ? DEFAULT_HORIZON_URLS[networkOrUrl]
        : networkOrUrl;
    this.server = new Horizon.Server(url);
  }

  public async findStrictSendPaths(
    sourceAsset: AssetDescriptor,
    sourceAmount: string,
    destinationAsset: AssetDescriptor
  ): Promise<PathQuote[]> {
    const src = toStellarAsset(sourceAsset);
    const dst = toStellarAsset(destinationAsset);

    const response = await this.server
      .strictSendPaths(src, sourceAmount, [dst])
      .call();

    return response.records.map((rec) => {
      const srcAmt = parseFloat(rec.source_amount) || 0;
      const dstAmt = parseFloat(rec.destination_amount) || 0;
      return {
        sourceAsset,
        destinationAsset,
        sourceAmount: rec.source_amount,
        destinationAmount: rec.destination_amount,
        effectiveRate: srcAmt > 0 ? dstAmt / srcAmt : 0,
        path: rec.path.map(fromHorizonAsset),
      };
    });
  }

  public async findStrictReceivePaths(
    sourceAsset: AssetDescriptor,
    destinationAsset: AssetDescriptor,
    destinationAmount: string
  ): Promise<PathQuote[]> {
    const src = toStellarAsset(sourceAsset);
    const dst = toStellarAsset(destinationAsset);

    const response = await this.server
      .strictReceivePaths([src], dst, destinationAmount)
      .call();

    return response.records.map((rec) => {
      const srcAmt = parseFloat(rec.source_amount) || 0;
      const dstAmt = parseFloat(rec.destination_amount) || 0;
      return {
        sourceAsset,
        destinationAsset,
        sourceAmount: rec.source_amount,
        destinationAmount: rec.destination_amount,
        effectiveRate: srcAmt > 0 ? dstAmt / srcAmt : 0,
        path: rec.path.map(fromHorizonAsset),
      };
    });
  }

  /**
   * Build a Stellar PathPaymentStrictSend operation with slippage protection.
   */
  public buildPathPaymentStrictSendOp(params: {
    sourceAsset: AssetDescriptor;
    sendAmount: string;
    destination: string;
    destinationAsset: AssetDescriptor;
    expectedDestAmount: string;
    slippageBps?: number;
    path?: AssetDescriptor[];
  }): xdr.Operation {
    const slippageBps = params.slippageBps ?? 100; // 1.00% default
    const expected = parseFloat(params.expectedDestAmount);
    const destMin = Math.max(0, expected * (1 - slippageBps / 10_000)).toFixed(7);

    return Operation.pathPaymentStrictSend({
      sendAsset: toStellarAsset(params.sourceAsset),
      sendAmount: params.sendAmount,
      destination: params.destination,
      destAsset: toStellarAsset(params.destinationAsset),
      destMin,
      path: (params.path ?? []).map(toStellarAsset),
    });
  }
}
