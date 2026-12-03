import type { Agreement } from "@payrail/sdk";
import { toStroops } from "@payrail/sdk";
import { SANDBOX_PERSONAS } from "./wallet";

export interface DemoAgreementMeta {
  title: string;
  recipientName: string;
  corridor: string;
  destinationCode: string;
  indicativeRate: number;
}

export interface PayRailAgreementItem {
  agreement: Agreement;
  meta: DemoAgreementMeta;
}

export const DEMO_USDC_CONTRACT =
  "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";

export function createInitialDemoAgreements(nowSec: number): PayRailAgreementItem[] {
  const emp = SANDBOX_PERSONAS.employer.address;
  const rec = SANDBOX_PERSONAS.recipient.address;
  const arb = SANDBOX_PERSONAS.arbiter.address;

  return [
    {
      agreement: {
        id: 1n,
        kind: "Stream",
        status: "Active",
        employer: emp,
        recipient: rec,
        arbiter: null,
        token: DEMO_USDC_CONTRACT,
        totalAmount: toStroops("4800"),
        claimedAmount: toStroops("1200"),
        startTime: nowSec - 14 * 86400,
        cliffTime: nowSec - 12 * 86400,
        endTime: nowSec + 16 * 86400,
        cancellable: true,
        milestones: [],
        createdAt: nowSec - 14 * 86400,
      },
      meta: {
        title: "Senior Protocol Engineer — Monthly Retainer",
        recipientName: "Chidi Okafor (Lagos, NG)",
        corridor: "USDC → NGNC",
        destinationCode: "NGN",
        indicativeRate: 1585.0,
      },
    },
    {
      agreement: {
        id: 2n,
        kind: "Milestone",
        status: "Active",
        employer: emp,
        recipient: rec,
        arbiter: arb,
        token: DEMO_USDC_CONTRACT,
        totalAmount: toStroops("6500"),
        claimedAmount: toStroops("2000"),
        startTime: 0,
        cliffTime: 0,
        endTime: 0,
        cancellable: false,
        milestones: [
          {
            description: "Design System & Freighter Wallet UX",
            amount: toStroops("2000"),
            status: "Approved",
            disputedAt: 0,
          },
          {
            description: "SEP-24 Anchor Off-Ramp Integration",
            amount: toStroops("2500"),
            status: "Submitted",
            disputedAt: 0,
          },
          {
            description: "Mainnet QA & Load Testing",
            amount: toStroops("2000"),
            status: "Pending",
            disputedAt: 0,
          },
        ],
        createdAt: nowSec - 10 * 86400,
      },
      meta: {
        title: "Cross-Border Anchor & Mobile UX",
        recipientName: "Lucía Fernández (Buenos Aires, AR)",
        corridor: "USDC → ARS",
        destinationCode: "ARS",
        indicativeRate: 1015.0,
      },
    },
    {
      agreement: {
        id: 3n,
        kind: "Milestone",
        status: "Active",
        employer: emp,
        recipient: rec,
        arbiter: arb,
        token: DEMO_USDC_CONTRACT,
        totalAmount: toStroops("5000"),
        claimedAmount: 0n,
        startTime: 0,
        cliffTime: 0,
        endTime: 0,
        cancellable: false,
        milestones: [
          {
            description: "Soroban Invariant & Fuzzing Audit",
            amount: toStroops("5000"),
            status: "Disputed",
            disputedAt: nowSec - 5 * 86400,
          },
        ],
        createdAt: nowSec - 5 * 86400,
      },
      meta: {
        title: "Smart Contract Security Review",
        recipientName: "Lukas Weber (Berlin, DE)",
        corridor: "USDC → EURC",
        destinationCode: "EUR",
        indicativeRate: 0.924,
      },
    },
  ];
}
