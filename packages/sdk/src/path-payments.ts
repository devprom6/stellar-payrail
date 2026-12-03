import {
  Asset,
  BASE_FEE,
  Horizon,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  xdr,
} from "@stellar/stellar-sdk";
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

const DEFAULT_PASSPHRASES: Record<NetworkPreset, string> = {
  testnet: Networks.TESTNET,
  mainnet: Networks.PUBLIC,
};

export const TESTNET_USDC_ASSET: AssetDescriptor = {
  code: "USDC",
  issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
};

export const MAINNET_USDC_ASSET: AssetDescriptor = {
  code: "USDC",
  issuer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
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
    mainnetAsset: {
      code: "EURC",
      issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
    },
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
    mainnetAsset: {
      code: "BRL",
      issuer: "GDVKY2GU2DRXWTBEYJJWSFXIGBZV6AZNBVVSUHEPZI54LIS6BA7DVVSP",
    },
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
    mainnetAsset: {
      code: "ARS",
      issuer: "GCYE7C77Z5PO63OG7E5475S3N23C3W6V2V33Z7K477E3S4W5X6Y7Z8AB",
    },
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
    testnetAsset: { code: "XLM" },
    mainnetAsset: { code: "XLM" },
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
  public readonly networkPassphrase: string;

  constructor(
    networkOrUrl: NetworkPreset | string = "testnet",
    networkPassphrase?: string
  ) {
    const url =
      networkOrUrl === "testnet" || networkOrUrl === "mainnet"
        ? DEFAULT_HORIZON_URLS[networkOrUrl]
        : networkOrUrl;
    this.server = new Horizon.Server(url);
    this.networkPassphrase =
      networkPassphrase ??
      (networkOrUrl === "mainnet"
        ? DEFAULT_PASSPHRASES.mainnet
        : DEFAULT_PASSPHRASES.testnet);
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

  /** Check whether an account holds a trustline for a given asset (XLM always true). */
  public async checkTrustline(
    accountId: string,
    asset: AssetDescriptor
  ): Promise<boolean> {
    if (!asset.issuer || asset.code.toUpperCase() === "XLM") {
      return true;
    }
    const account = await this.server.loadAccount(accountId);
    return account.balances.some(
      (b) =>
        b.asset_type !== "native" &&
        "asset_code" in b &&
        b.asset_code === asset.code &&
        b.asset_issuer === asset.issuer
    );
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

  /**
   * Build a signable Horizon transaction for a path payment (optionally adding a changeTrust op).
   */
  public async buildPathPaymentTx(params: {
    sourceAccount: string;
    sourceAsset: AssetDescriptor;
    sendAmount: string;
    destination: string;
    destinationAsset: AssetDescriptor;
    expectedDestAmount: string;
    slippageBps?: number;
    path?: AssetDescriptor[];
    includeTrustlineIfMissing?: boolean;
  }): Promise<Transaction> {
    const account = await this.server.loadAccount(params.sourceAccount);
    const builder = new TransactionBuilder(account, {
      fee: BASE_FEE,
      networkPassphrase: this.networkPassphrase,
    });

    if (
      params.includeTrustlineIfMissing &&
      params.destination === params.sourceAccount &&
      params.destinationAsset.issuer &&
      params.destinationAsset.code.toUpperCase() !== "XLM"
    ) {
      const hasTrustline = await this.checkTrustline(
        params.sourceAccount,
        params.destinationAsset
      );
      if (!hasTrustline) {
        builder.addOperation(
          Operation.changeTrust({
            asset: toStellarAsset(params.destinationAsset),
          })
        );
      }
    }

    builder.addOperation(this.buildPathPaymentStrictSendOp(params));
    return builder.setTimeout(60).build();
  }

  /** Submit a signed Horizon transaction XDR and return its ledger hash. */
  public async submitTransaction(signedXdr: string): Promise<{ hash: string }> {
    const tx = TransactionBuilder.fromXDR(signedXdr, this.networkPassphrase);
    const res = await this.server.submitTransaction(tx);
    return { hash: res.hash };
  }
}
