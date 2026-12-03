import { describe, expect, it } from "vitest";
import {
  PayRailClient,
  computeProtocolFee,
  computeVestedAmount,
  decodePayRailError,
  fromStroops,
  isValidStellarAddress,
  parseAgreement,
  parseAgreementKind,
  parseAgreementStatus,
  parseMilestoneStatus,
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

  it("computes protocol fee and validates Stellar StrKey addresses", () => {
    const { fee, net } = computeProtocolFee(10_000_000_000n, 50);
    expect(fee).toBe(50_000_000n);
    expect(net).toBe(9_950_000_000n);

    expect(
      isValidStellarAddress(
        "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
      )
    ).toBe(true);
    expect(
      isValidStellarAddress(
        "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM"
      )
    ).toBe(true);
    expect(
      isValidStellarAddress(
        "GBEMPLOYER7PAYRAILSTELLARTESTNETACCOUNT000000000000001"
      )
    ).toBe(false);
  });

  it("decodes Soroban enum discriminants and agreement structs", () => {
    expect(parseAgreementKind(0)).toBe("Stream");
    expect(parseAgreementKind(1)).toBe("Milestone");
    expect(parseAgreementKind(["Milestone"])).toBe("Milestone");

    expect(parseAgreementStatus(0)).toBe("Active");
    expect(parseAgreementStatus(1)).toBe("Completed");
    expect(parseAgreementStatus(2)).toBe("Cancelled");

    expect(parseMilestoneStatus(0)).toBe("Pending");
    expect(parseMilestoneStatus(1)).toBe("Submitted");
    expect(parseMilestoneStatus(2)).toBe("Approved");
    expect(parseMilestoneStatus(3)).toBe("Disputed");
    expect(parseMilestoneStatus(4)).toBe("Resolved");

    const parsed = parseAgreement({
      id: 7n,
      kind: 1,
      status: 0,
      employer: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      recipient: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      arbiter: "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
      token: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
      total_amount: 5_000_000_000n,
      claimed_amount: 0n,
      start_time: 0n,
      cliff_time: 0n,
      end_time: 0n,
      cancellable: false,
      milestones: [
        {
          description: "Phase 1",
          amount: 5_000_000_000n,
          status: 3,
          disputed_at: 1_700_000_000n,
        },
      ],
      created_at: 1_699_000_000n,
    });

    expect(parsed.id).toBe(7n);
    expect(parsed.kind).toBe("Milestone");
    expect(parsed.status).toBe("Active");
    expect(parsed.milestones[0].status).toBe("Disputed");
    expect(parsed.milestones[0].disputedAt).toBe(1_700_000_000);
  });

  it("decodes PayRail contract error codes into readable messages", () => {
    const msg = decodePayRailError(new Error("HostError: Error(Contract, #17)"));
    expect(msg).toContain("PayRail Error #17");
    expect(msg).toContain("paused");
  });

  it("initializes PayRailClient with testnet defaults", () => {
    const client = new PayRailClient({
      contractId: "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM",
    });
    expect(client.network).toBe("testnet");
    expect(client.rpcUrl).toBe("https://soroban-testnet.stellar.org");
  });
});
