import { afterEach, describe, expect, it, vi } from "vitest";
import { Sep10Client, Sep24Client } from "../sep.js";

describe("Sep10Client & Sep24Client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches and submits a SEP-10 challenge", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ transaction: "AAAA_CHALLENGE_XDR" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ token: "jwt.token.value" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const sep10 = new Sep10Client("https://anchor.example.com/auth/");
    const challenge = await sep10.fetchChallenge("GABC");
    expect(challenge.transaction).toBe("AAAA_CHALLENGE_XDR");

    const jwt = await sep10.submitChallenge("AAAA_SIGNED_XDR");
    expect(jwt).toBe("jwt.token.value");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("starts interactive SEP-24 withdrawal and polls transaction status", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          type: "interactive_customer_info_needed",
          url: "https://anchor.example.com/sep24/ui?tx=123",
          id: "tx-123",
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          transaction: {
            id: "tx-123",
            kind: "withdrawal",
            status: "pending_user_transfer_start",
          },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const sep24 = new Sep24Client("https://anchor.example.com/sep24/");
    const start = await sep24.startInteractiveWithdraw({
      jwtToken: "jwt.token.value",
      assetCode: "USDC",
      account: "GABC",
      amount: "100",
    });
    expect(start.id).toBe("tx-123");
    expect(start.url).toContain("https://anchor.example.com/sep24/ui");

    const status = await sep24.getTransactionStatus("jwt.token.value", "tx-123");
    expect(status.status).toBe("pending_user_transfer_start");
  });
});
