import type { Sep24AnchorInfo, Sep24AssetInfo } from "./types.js";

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
      throw new Error(`Failed to fetch stellar.toml from ${cleanDomain}: ${tomlRes.status}`);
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
