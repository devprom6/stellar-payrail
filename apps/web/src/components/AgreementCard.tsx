import { useState } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  Clock,
  Gavel,
  RotateCcw,
  Send,
  XCircle,
} from "lucide-react";
import {
  computeProtocolFee,
  computeVestedAmount,
  fromStroops,
} from "@payrail/sdk";
import type { PayRailAgreementItem } from "../lib/demo-data";
import type { SandboxRole } from "../lib/wallet";
import { shortenAddress } from "../lib/wallet";

const DISPUTE_TIMEOUT_SECS = 14 * 86_400;

interface AgreementCardProps {
  item: PayRailAgreementItem;
  nowSec: number;
  walletMode: "sandbox" | "freighter";
  walletAddress: string;
  activeRole: SandboxRole;
  feeBps: number;
  busy?: boolean;
  onClaimStream: (id: bigint) => void;
  onCancelStream: (id: bigint) => void;
  onSubmitMilestone: (id: bigint, index: number) => void;
  onApproveMilestone: (id: bigint, index: number) => void;
  onRaiseDispute: (id: bigint, index: number) => void;
  onResolveDispute: (id: bigint, index: number, recipientBps: number) => void;
  onCancelExpiredDispute: (id: bigint, index: number) => void;
}

const STATUS_STYLES: Record<string, string> = {
  Active: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  Completed: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  Cancelled: "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

const MILESTONE_BADGE: Record<string, string> = {
  Pending: "bg-slate-800 text-slate-300",
  Submitted: "bg-amber-500/15 text-amber-300 border border-amber-500/30",
  Approved: "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30",
  Disputed: "bg-rose-500/15 text-rose-300 border border-rose-500/30",
  Resolved: "bg-cyan-500/15 text-cyan-300 border border-cyan-500/30",
};

export function AgreementCard({
  item,
  nowSec,
  walletMode,
  walletAddress,
  activeRole,
  feeBps,
  busy = false,
  onClaimStream,
  onCancelStream,
  onSubmitMilestone,
  onApproveMilestone,
  onRaiseDispute,
  onResolveDispute,
  onCancelExpiredDispute,
}: AgreementCardProps) {
  const { agreement, meta } = item;
  const [splitPct, setSplitPct] = useState<number>(70);

  const isEmployer =
    walletMode === "freighter"
      ? walletAddress === agreement.employer
      : activeRole === "employer";
  const isRecipient =
    walletMode === "freighter"
      ? walletAddress === agreement.recipient
      : activeRole === "recipient";
  const isArbiter =
    walletMode === "freighter"
      ? Boolean(agreement.arbiter && walletAddress === agreement.arbiter)
      : activeRole === "arbiter";

  const totalNum = Number(fromStroops(agreement.totalAmount));
  const claimedNum = Number(fromStroops(agreement.claimedAmount));

  const vested =
    agreement.kind === "Stream"
      ? computeVestedAmount(
          agreement.totalAmount,
          agreement.startTime,
          agreement.cliffTime,
          agreement.endTime,
          nowSec
        )
      : agreement.claimedAmount;

  const claimable =
    agreement.kind === "Stream" && agreement.status === "Active"
      ? vested > agreement.claimedAmount
        ? vested - agreement.claimedAmount
        : 0n
      : 0n;

  const { net: netClaimable } = computeProtocolFee(claimable, feeBps);

  const progressPct =
    agreement.totalAmount > 0n
      ? Math.min(100, Number((vested * 10000n) / agreement.totalAmount) / 100)
      : 0;

  return (
    <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 transition hover:border-slate-700">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
              #{agreement.id.toString()} · {agreement.kind}
            </span>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                STATUS_STYLES[agreement.status]
              }`}
            >
              {agreement.status}
            </span>
            <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-medium text-indigo-300">
              {meta.corridor}
            </span>
          </div>
          <h3 className="mt-2 text-base font-semibold text-white">
            {meta.title}
          </h3>
          <p className="text-xs text-slate-400">
            Recipient: <span className="text-slate-200">{meta.recipientName}</span>{" "}
            <span className="font-mono text-slate-500">
              ({shortenAddress(agreement.recipient)})
            </span>
          </p>
        </div>

        <div className="text-right">
          <div className="text-lg font-bold text-white">
            {totalNum.toLocaleString()} USDC
          </div>
          <div className="text-xs text-slate-400">
            ≈{" "}
            {(totalNum * meta.indicativeRate).toLocaleString(undefined, {
              maximumFractionDigits: 2,
            })}{" "}
            {meta.destinationCode}
          </div>
        </div>
      </div>

      {agreement.kind === "Stream" ? (
        <div className="mt-4 space-y-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-4">
          <div className="flex items-center justify-between text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <Clock className="h-3.5 w-3.5 text-cyan-400" />
              Streamed Progress ({progressPct.toFixed(2)}%)
            </span>
            <span className="font-mono text-slate-300">
              Claimed {claimedNum.toFixed(2)} / {totalNum.toFixed(2)} USDC
            </span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                Net Claimable (after {(feeBps / 100).toFixed(2)}% fee)
              </div>
              <div className="font-mono text-base font-semibold text-emerald-400">
                {Number(fromStroops(netClaimable)).toFixed(4)} USDC
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {agreement.status === "Active" && isRecipient && (
                <button
                  type="button"
                  disabled={busy || claimable <= 0n}
                  onClick={() => onClaimStream(agreement.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ArrowDownToLine className="h-3.5 w-3.5" />
                  Claim Stream
                </button>
              )}
              {agreement.status === "Active" &&
                agreement.cancellable &&
                isEmployer && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancelStream(agreement.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-40"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Cancel & Refund Unvested
                  </button>
                )}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5">
          {agreement.milestones.map((m, idx) => {
            const mAmount = Number(fromStroops(m.amount));
            const { net: mNet } = computeProtocolFee(m.amount, feeBps);
            const disputeExpired =
              m.status === "Disputed" &&
              m.disputedAt > 0 &&
              nowSec >= m.disputedAt + DISPUTE_TIMEOUT_SECS;

            return (
              <div
                key={`${agreement.id}-${idx}`}
                className="flex flex-col gap-3 rounded-xl border border-slate-800/80 bg-slate-950/60 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      M{idx + 1}: {m.description}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                        MILESTONE_BADGE[m.status]
                      }`}
                    >
                      {m.status}
                    </span>
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-400">
                    {mAmount.toLocaleString()} USDC{" "}
                    <span className="text-slate-500">
                      (net {Number(fromStroops(mNet)).toLocaleString()} USDC)
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {m.status === "Pending" && isRecipient && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onSubmitMilestone(agreement.id, idx)}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
                    >
                      <Send className="h-3 w-3" />
                      Submit Deliverable
                    </button>
                  )}

                  {(m.status === "Pending" || m.status === "Submitted") &&
                    isEmployer && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onApproveMilestone(agreement.id, idx)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                      >
                        <Check className="h-3 w-3" />
                        Approve & Release
                      </button>
                    )}

                  {(m.status === "Pending" || m.status === "Submitted") &&
                    (isEmployer || isRecipient) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onRaiseDispute(agreement.id, idx)}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
                      >
                        <AlertTriangle className="h-3 w-3" />
                        Dispute
                      </button>
                    )}

                  {m.status === "Disputed" && isArbiter && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5">
                      <span className="text-[11px] text-indigo-200">
                        Recipient {splitPct}%:
                      </span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        value={splitPct}
                        onChange={(e) => setSplitPct(Number(e.target.value))}
                        className="w-20 accent-cyan-400"
                      />
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          onResolveDispute(agreement.id, idx, splitPct * 100)
                        }
                        className="inline-flex items-center gap-1 rounded-md bg-indigo-500 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-400 disabled:opacity-40"
                      >
                        <Gavel className="h-3 w-3" />
                        Resolve
                      </button>
                    </div>
                  )}

                  {disputeExpired && isEmployer && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onCancelExpiredDispute(agreement.id, idx)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-40"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reclaim Expired Dispute
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}
