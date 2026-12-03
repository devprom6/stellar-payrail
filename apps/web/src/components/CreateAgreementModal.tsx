import { useState } from "react";
import { Plus, Trash2, X } from "lucide-react";
import {
  CORRIDOR_PRESETS,
  isValidStellarAddress,
  toStroops,
} from "@payrail/sdk";
import type { PayRailAgreementItem } from "../lib/demo-data";
import { TOKEN_PRESETS } from "../lib/payrail";
import { SANDBOX_PERSONAS } from "../lib/wallet";

interface CreateAgreementModalProps {
  open: boolean;
  walletMode: "sandbox" | "freighter";
  employerAddress: string;
  nextId: bigint;
  busy?: boolean;
  onClose: () => void;
  onCreate: (item: PayRailAgreementItem) => Promise<void> | void;
}

export function CreateAgreementModal({
  open,
  walletMode,
  employerAddress,
  nextId,
  busy = false,
  onClose,
  onCreate,
}: CreateAgreementModalProps) {
  const [kind, setKind] = useState<"Stream" | "Milestone">("Stream");
  const [title, setTitle] = useState("Q1 Cross-Border Engineering Retainer");
  const [recipientName, setRecipientName] = useState("Amara Nwosu (Abuja, NG)");
  const [recipientAddr, setRecipientAddr] = useState(
    walletMode === "freighter" ? "" : SANDBOX_PERSONAS.recipient.address
  );
  const [arbiterAddr, setArbiterAddr] = useState(
    walletMode === "freighter" ? "" : SANDBOX_PERSONAS.arbiter.address
  );
  const [tokenContract, setTokenContract] = useState(
    TOKEN_PRESETS[0].contractId
  );
  const [corridorId, setCorridorId] = useState(CORRIDOR_PRESETS[1].id);
  const [streamAmount, setStreamAmount] = useState("3000");
  const [durationDays, setDurationDays] = useState("30");
  const [cliffDays, setCliffDays] = useState("3");
  const [cancellable, setCancellable] = useState(true);
  const [milestones, setMilestones] = useState([
    { description: "Phase 1 Specification", amount: "1500" },
    { description: "Production Delivery", amount: "2500" },
  ]);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const corridor =
    CORRIDOR_PRESETS.find((c) => c.id === corridorId) ?? CORRIDOR_PRESETS[0];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedRec = recipientAddr.trim();
    const trimmedArb = arbiterAddr.trim();
    const trimmedToken = tokenContract.trim();

    if (walletMode === "freighter") {
      if (!isValidStellarAddress(trimmedRec)) {
        setError("Enter a valid Stellar recipient address (G... or C...).");
        return;
      }
      if (!isValidStellarAddress(trimmedToken)) {
        setError("Enter a valid Stellar Asset Contract (C...) address.");
        return;
      }
      if (kind === "Milestone" && !isValidStellarAddress(trimmedArb)) {
        setError("Enter a valid Stellar arbiter address (G... or C...).");
        return;
      }
    }

    const now = Math.floor(Date.now() / 1000);

    if (kind === "Stream") {
      const amountNum = Number(streamAmount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        setError("Stream amount must be greater than zero.");
        return;
      }
      const total = toStroops(streamAmount);
      const durSec = Math.max(1, Number(durationDays || "30")) * 86400;
      const cliffSec = Math.max(0, Number(cliffDays || "0")) * 86400;
      await onCreate({
        agreement: {
          id: nextId,
          kind: "Stream",
          status: "Active",
          employer: employerAddress,
          recipient: trimmedRec || SANDBOX_PERSONAS.recipient.address,
          arbiter: null,
          token: trimmedToken,
          totalAmount: total,
          claimedAmount: 0n,
          startTime: now,
          cliffTime: now + Math.min(cliffSec, durSec),
          endTime: now + durSec,
          cancellable,
          milestones: [],
          createdAt: now,
        },
        meta: {
          title,
          recipientName,
          corridor: `${corridor.sourceCode} → ${corridor.destinationCode}`,
          destinationCode: corridor.destinationCurrency,
          indicativeRate: corridor.indicativeRate,
        },
      });
    } else {
      const parsedMs = milestones
        .filter((m) => m.description.trim() && Number(m.amount) > 0)
        .map((m) => ({
          description: m.description.trim(),
          amount: toStroops(m.amount),
          status: "Pending" as const,
          disputedAt: 0,
        }));
      if (parsedMs.length === 0) {
        setError("Add at least one milestone with a positive amount.");
        return;
      }
      const total = parsedMs.reduce((acc, m) => acc + m.amount, 0n);

      await onCreate({
        agreement: {
          id: nextId,
          kind: "Milestone",
          status: "Active",
          employer: employerAddress,
          recipient: trimmedRec || SANDBOX_PERSONAS.recipient.address,
          arbiter: trimmedArb || SANDBOX_PERSONAS.arbiter.address,
          token: trimmedToken,
          totalAmount: total,
          claimedAmount: 0n,
          startTime: 0,
          cliffTime: 0,
          endTime: 0,
          cancellable: false,
          milestones: parsedMs,
          createdAt: now,
        },
        meta: {
          title,
          recipientName,
          corridor: `${corridor.sourceCode} → ${corridor.destinationCode}`,
          destinationCode: corridor.destinationCurrency,
          indicativeRate: corridor.indicativeRate,
        },
      });
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">
            Create Soroban Agreement
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-800 bg-slate-950 p-1">
            {(["Stream", "Milestone"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setKind(t)}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  kind === t
                    ? "bg-cyan-500 text-slate-950"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {t === "Stream" ? "Streaming Payroll" : "Milestone Escrow"}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300">
              Agreement Title
            </label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Recipient Name & Location
              </label>
              <input
                required
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Settlement Corridor
              </label>
              <select
                value={corridorId}
                onChange={(e) => setCorridorId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-500 focus:outline-none"
              >
                {CORRIDOR_PRESETS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Recipient Stellar Address
              </label>
              <input
                required
                placeholder="G..."
                value={recipientAddr}
                onChange={(e) => setRecipientAddr(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Escrow Token (SAC)
              </label>
              <select
                value={
                  TOKEN_PRESETS.some((p) => p.contractId === tokenContract)
                    ? tokenContract
                    : "custom"
                }
                onChange={(e) => {
                  if (e.target.value !== "custom") {
                    setTokenContract(e.target.value);
                  }
                }}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
              >
                {TOKEN_PRESETS.map((t) => (
                  <option key={t.contractId} value={t.contractId}>
                    {t.label}
                  </option>
                ))}
                <option value="custom">Custom SAC Address</option>
              </select>
            </div>
          </div>

          {!TOKEN_PRESETS.some((p) => p.contractId === tokenContract) && (
            <div>
              <label className="block text-xs font-medium text-slate-300">
                Custom Token SAC Contract ID
              </label>
              <input
                required
                placeholder="C..."
                value={tokenContract}
                onChange={(e) => setTokenContract(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-cyan-500 focus:outline-none"
              />
            </div>
          )}

          {kind === "Stream" ? (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-xs text-slate-400">
                    Total Amount
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={streamAmount}
                    onChange={(e) => setStreamAmount(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">
                    Duration (days)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={durationDays}
                    onChange={(e) => setDurationDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">
                    Cliff (days)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={cliffDays}
                    onChange={(e) => setCliffDays(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm text-white"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={cancellable}
                  onChange={(e) => setCancellable(e.target.checked)}
                  className="accent-cyan-400"
                />
                Allow employer to cancel & refund unvested balance
              </label>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div>
                <label className="block text-xs text-slate-400">
                  Arbiter Stellar Address
                </label>
                <input
                  required
                  placeholder="G..."
                  value={arbiterAddr}
                  onChange={(e) => setArbiterAddr(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">
                    Milestones
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setMilestones((prev) => [
                        ...prev,
                        { description: "New Milestone", amount: "1000" },
                      ])
                    }
                    className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300"
                  >
                    <Plus className="h-3.5 w-3.5" /> Add
                  </button>
                </div>
                {milestones.map((m, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      value={m.description}
                      onChange={(e) => {
                        const copy = [...milestones];
                        copy[idx].description = e.target.value;
                        setMilestones(copy);
                      }}
                      placeholder="Milestone description"
                      className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      min="1"
                      value={m.amount}
                      onChange={(e) => {
                        const copy = [...milestones];
                        copy[idx].amount = e.target.value;
                        setMilestones(copy);
                      }}
                      className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                    />
                    {milestones.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setMilestones((prev) =>
                            prev.filter((_, i) => i !== idx)
                          )
                        }
                        className="text-slate-500 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              {busy ? "Signing & Submitting..." : "Fund & Deploy on Soroban"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
