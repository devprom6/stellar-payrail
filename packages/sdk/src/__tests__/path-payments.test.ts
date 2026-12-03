import { describe, expect, it } from "vitest";
import { Asset, Operation } from "@stellar/stellar-sdk";
import {
  CORRIDOR_PRESETS,
  PathPaymentEngine,
  fromHorizonAsset,
  toStellarAsset,
} from "../path-payments.js";
import { parseStellarToml } from "../sep.js";

describe("PathPaymentEngine & SEP-1 helpers", () => {
  const issuer = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN";

  it("converts between AssetDescriptor and Stellar Asset", () => {
    expect(toStellarAsset({ code: "XLM" }).isNative()).toBe(true);
    const usdc = toStellarAsset({ code: "USDC", issuer });
    expect(usdc).toBeInstanceOf(Asset);
    expect(usdc.getCode()).toBe("USDC");
    expect(usdc.getIssuer()).toBe(issuer);

    expect(fromHorizonAsset({ asset_type: "native" })).toEqual({ code: "XLM" });
    expect(
      fromHorizonAsset({
        asset_type: "credit_alphanum4",
        asset_code: "USDC",
        asset_issuer: issuer,
      })
    ).toEqual({ code: "USDC", issuer });
  });

  it("builds PathPaymentStrictSend operation with slippage protection", () => {
    const engine = new PathPaymentEngine("testnet");
    const op = engine.buildPathPaymentStrictSendOp({
      sourceAsset: { code: "USDC", issuer },
      sendAmount: "100.0000000",
      destination: issuer,
      destinationAsset: { code: "XLM" },
      expectedDestAmount: "235.0000000",
      slippageBps: 100, // 1%
    });
    const parsed = Operation.fromXDRObject(op);
    expect(parsed.type).toBe("pathPaymentStrictSend");
    expect(CORRIDOR_PRESETS.length).toBeGreaterThanOrEqual(5);

    const xlmCorridor = CORRIDOR_PRESETS.find((c) => c.id === "usdc-xlm");
    expect(xlmCorridor?.testnetAsset?.code).toBe("XLM");
  });

  it("parses SEP-1 stellar.toml endpoints", () => {
    const sample = `
      VERSION="2.0.0"
      WEB_AUTH_ENDPOINT="https://anchor.example.com/auth"
      TRANSFER_SERVER_SEP0024="https://anchor.example.com/sep24"
    `;
    const parsed = parseStellarToml(sample);
    expect(parsed.webAuthEndpoint).toBe("https://anchor.example.com/auth");
    expect(parsed.transferServerSep24).toBe("https://anchor.example.com/sep24");
  });
});
