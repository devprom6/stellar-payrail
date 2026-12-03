import type {
  Sep10ChallengeResponse,
  Sep24AnchorInfo,
  Sep24AssetInfo,
  Sep24TransactionStatus,
  Sep24WithdrawResponse,
} from "./types.js";

/**
 * Parse a Stellar SEP-1 `stellar.toml` string for SEP-10 and SEP-24 endpoints.
 */
export function parseStellarToml(tomlText: string): {
  transferServerSep24: string | null;
  webAuthEndpoint: string | null;
} {
  const extract = (key: string): string | null => {
    const regex = new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']+)["']`, "m");
    const match = tomlText.match(regex);
    return match ? match[1].trim() : null;
  };

  return {
    transferServerSep24: extract("TRANSFER_SERVER_SEP0024"),
    webAuthEndpoint: extract("WEB_AUTH_ENDPOINT"),
  };
}

export class AnchorDiscovery {
  public async discoverAnchor(domain: string): Promise<Sep24AnchorInfo> {
    const cleanDomain = domain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const tomlRes = await fetch(`https://${cleanDomain}/.well-known/stellar.toml`);
    if (!tomlRes.ok) {
      throw new Error(
        `Failed to fetch stellar.toml from ${cleanDomain}: ${tomlRes.status}`
      );
    }

    const tomlText = await tomlRes.text();
    const { transferServerSep24, webAuthEndpoint } = parseStellarToml(tomlText);

    let withdrawAssets: Record<string, Sep24AssetInfo> = {};
    let depositAssets: Record<string, Sep24AssetInfo> = {};

    if (transferServerSep24) {
      const infoRes = await fetch(`${transferServerSep24.replace(/\/+$/, "")}/info`);
      if (infoRes.ok) {
        const infoJson = (await infoRes.json()) as {
          withdraw?: Record<string, Record<string, unknown>>;
          deposit?: Record<string, Record<string, unknown>>;
        };
        withdrawAssets = normalizeAssetMap(infoJson.withdraw);
        depositAssets = normalizeAssetMap(infoJson.deposit);
      }
    }

    return {
      domain: cleanDomain,
      transferServerSep24,
      webAuthEndpoint,
      withdrawAssets,
      depositAssets,
    };
  }
}

export class Sep10Client {
  public readonly webAuthEndpoint: string;

  constructor(webAuthEndpoint: string) {
    this.webAuthEndpoint = webAuthEndpoint.replace(/\/+$/, "");
  }

  public async fetchChallenge(account: string): Promise<Sep10ChallengeResponse> {
    const url = `${this.webAuthEndpoint}?account=${encodeURIComponent(account)}`;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`SEP-10 challenge failed: ${res.status}`);
    }
    return (await res.json()) as Sep10ChallengeResponse;
  }

  public async submitChallenge(signedTransactionXdr: string): Promise<string> {
    const res = await fetch(this.webAuthEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ transaction: signedTransactionXdr }),
    });
    if (!res.ok) {
      throw new Error(`SEP-10 token exchange failed: ${res.status}`);
    }
    const json = (await res.json()) as { token?: string; error?: string };
    if (!json.token) {
      throw new Error(json.error ?? "SEP-10 response missing JWT token");
    }
    return json.token;
  }
}

export class Sep24Client {
  public readonly transferServer: string;

  constructor(transferServer: string) {
    this.transferServer = transferServer.replace(/\/+$/, "");
  }

  public async startInteractiveWithdraw(params: {
    jwtToken: string;
    assetCode: string;
    account: string;
    amount?: string;
  }): Promise<Sep24WithdrawResponse> {
    const body = new URLSearchParams({
      asset_code: params.assetCode,
      account: params.account,
    });
    if (params.amount) {
      body.set("amount", params.amount);
    }

    const res = await fetch(
      `${this.transferServer}/transactions/withdraw/interactive`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${params.jwtToken}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: body.toString(),
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`SEP-24 interactive withdraw failed (${res.status}): ${errText}`);
    }

    return (await res.json()) as Sep24WithdrawResponse;
  }

  public async getTransactionStatus(
    jwtToken: string,
    id: string
  ): Promise<Sep24TransactionStatus> {
    const res = await fetch(
      `${this.transferServer}/transaction?id=${encodeURIComponent(id)}`,
      {
        headers: { Authorization: `Bearer ${jwtToken}` },
      }
    );
    if (!res.ok) {
      throw new Error(`SEP-24 transaction status failed: ${res.status}`);
    }
    const json = (await res.json()) as { transaction?: Sep24TransactionStatus };
    if (!json.transaction) {
      throw new Error("SEP-24 response missing transaction object");
    }
    return json.transaction;
  }
}

function normalizeAssetMap(
  raw?: Record<string, Record<string, unknown>>
): Record<string, Sep24AssetInfo> {
  if (!raw) return {};
  const result: Record<string, Sep24AssetInfo> = {};
  for (const [code, info] of Object.entries(raw)) {
    result[code] = {
      enabled: Boolean(info.enabled),
      minAmount: typeof info.min_amount === "number" ? info.min_amount : undefined,
      maxAmount: typeof info.max_amount === "number" ? info.max_amount : undefined,
      feeFixed: typeof info.fee_fixed === "number" ? info.fee_fixed : undefined,
      feePercent: typeof info.fee_percent === "number" ? info.fee_percent : undefined,
    };
  }
  return result;
}
