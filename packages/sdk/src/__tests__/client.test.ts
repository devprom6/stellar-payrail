import { describe, expect, it } from "vitest";
import {
  PayRailClient,
  computeVestedAmount,
  fromStroops,
  toStroops,
} from "../client.js";

describe("PayRailClient & stroops math", () => {
  it("converts decimal amounts to and from 7-decimal stroops", () => {
    expect(toStroops("1000")).toBe(10_000_000_000n);
    expect(toStroops("12.3456789")).toBe(123_456_789n);
    expect(toStroops(0.5)).toBe(5_000_000n);

    expect(fromStroops(10_000_000_000n)).toBe("1000");
    expect(fromStroops(123_456_789n)).toBe("12.3456789");
    expect(fromStroops(5_000_000n)).toBe("0.5");
  });

  it("computes linear vested amount with cliff accurately", () => {
    const total = toStroops("1000");
    const start = 1000;
    const cliff = 1200;
    const end = 2000;

    expect(computeVestedAmount(total, start, cliff, end, 1100)).toBe(0n);
    expect(computeVestedAmount(total, start, cliff, end, 1500)).toBe(
      toStroops("500")
    );
    expect(computeVestedAmount(total, start, cliff, end, 2500)).toBe(total);
  });

  it("initializes PayRailClient with testnet defaults", () => {
    const client = new PayRailClient({
      contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
    });
    expect(client.network).toBe("testnet");
    expect(client.rpcUrl).toBe("https://soroban-testnet.stellar.org");
  });
});
