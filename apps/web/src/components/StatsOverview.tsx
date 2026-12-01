import { DollarSign, Activity, CheckCircle2, Globe2 } from "lucide-react";
import { CORRIDOR_PRESETS, fromStroops } from "@payrail/sdk";
import type { PayRailAgreementItem } from "../lib/demo-data";

interface StatsOverviewProps {
  items: PayRailAgreementItem[];
}

export function StatsOverview({ items }: StatsOverviewProps) {
  let tvlEscrowed = 0n;
  let activeStreams = 0;
  let pendingMilestones = 0;

  for (const { agreement } of items) {
    if (agreement.status === "Active") {
      const remaining = agreement.totalAmount - agreement.claimedAmount;
      if (remaining > 0n) tvlEscrowed += remaining;
      if (agreement.kind === "Stream") activeStreams += 1;
    }
    for (const m of agreement.milestones) {
      if (m.status === "Pending" || m.status === "Submitted" || m.status === "Disputed") {
        pendingMilestones += 1;
      }
    }
  }

  const cards = [
    {
      label: "TVL in Soroban Escrow",
      value: `$${Number(fromStroops(tvlEscrowed)).toLocaleString(undefined, {
        maximumFractionDigits: 2,
      })}`,
      sub: "USDC locked across active contracts",
      icon: DollarSign,
      accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
    },
    {
      label: "Active Payroll Streams",
      value: String(activeStreams),
      sub: "Real-time per-second linear vesting",
      icon: Activity,
      accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
    },
    {
      label: "Open Milestones",
      value: String(pendingMilestones),
      sub: "Pending, submitted, or in arbitration",
      icon: CheckCircle2,
      accent: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
    },
    {
      label: "Stellar FX Corridors",
      value: String(CORRIDOR_PRESETS.length),
      sub: "Path Payments + SEP-24 off-ramps",
      icon: Globe2,
      accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
    },
  ];

  return (
    <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {cards.map((card) => {
        const Icon = card.icon;
        return (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-800/90 bg-slate-900/60 p-5 transition hover:border-slate-700"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                {card.label}
              </span>
              <span className={`rounded-lg border p-2 ${card.accent}`}>
                <Icon className="h-4 w-4" />
              </span>
            </div>
            <div className="mt-3 text-2xl font-bold tracking-tight text-white">
              {card.value}
            </div>
            <p className="mt-1 text-xs text-slate-500">{card.sub}</p>
          </div>
        );
      })}
    </section>
  );
}
