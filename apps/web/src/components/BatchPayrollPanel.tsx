import { useState } from "react";
import { Plus, Trash2, Upload, Zap } from "lucide-react";
import {
  CORRIDOR_PRESETS,
  isValidStellarAddress,
  toStroops,
} from "@payrail/sdk";
import type { PayRailAgreementItem } from "../lib/demo-data";
import { TOKEN_PRESETS } from "../lib/payrail";
import { SANDBOX_PERSONAS } from "../lib/wallet";

interface BatchRow {
  name: string;
  recipient: string;
  amount: string;
  days: string;
  corridorId: string;
}

interface BatchPayrollPanelProps {
  walletMode: "sandbox" | "freighter";
  employerAddress: string;
  nextIdStart: bigint;
  busy?: boolean;
  onExecuteBatch: (items: PayRailAgreementItem[]) => Promise<void> | void;
}

export function BatchPayrollPanel({
  walletMode,
  employerAddress,
  nextIdStart,
  busy = false,
  onExecuteBatch,
}: BatchPayrollPanelProps) {
  const [tokenContract, setTokenContract] = useState(
    TOKEN_PRESETS[0].contractId
  );
  const [rows, setRows] = useState<BatchRow[]>([
    {
      name: "Kofi Mensah (Accra, GH)",
      recipient: SANDBOX_PERSONAS.recipient.address,
      amount: "2400",
      days: "30",
      corridorId: "usdc-ngnc",
    },
    {
      name: "Sofia Silva (São Paulo, BR)",
      recipient: "GDCONTRACTOR2PAYRAILSTELLARTESTNETACCOUNT000000000003",
      amount: "3100",
      days: "30",
      corridorId: "usdc-brl",
    },
    {
      name: "Mateo Cruz (Manila, PH)",
      recipient: "GDCONTRACTOR3PAYRAILSTELLARTESTNETACCOUNT000000000004",
      amount: "1850",
      days: "30",
      corridorId: "usdc-php",
    },
  ]);
  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState(
    "Ana Lopez (Madrid, ES),GDCONTRACTOR4PAYRAILSTELLARTESTNETACCOUNT000000000005,2200,30"
  );
  const [error, setError] = useState<string | null>(null);

  const totalUsdc = rows.reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);

  const handleImportCsv = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const imported: BatchRow[] = [];
    for (const line of lines) {
      const [name, recipient, amount, days] = line.split(",").map((s) => s.trim());
      if (name && recipient && amount) {
        imported.push({
          name,
          recipient,
          amount,
          days: days || "30",
          corridorId: "usdc-eurc",
        });
      }
    }
    if (imported.length > 0) {
      setRows((prev) => [...prev, ...imported]);
      setCsvOpen(false);
    }
  };

  const handleRunBatch = async () => {
    setError(null);
    const validRows = rows.filter(
      (r) => parseFloat(r.amount) > 0 && r.recipient.trim()
    );
    if (validRows.length === 0) {
      setError("Add at least one recipient with a positive amount.");
      return;
    }

    if (walletMode === "freighter") {
      const invalidRow = validRows.find(
        (r) => !isValidStellarAddress(r.recipient)
      );
      if (invalidRow) {
        setError(
          `Invalid Stellar address for ${invalidRow.name}. Replace demo addresses with real G... Testnet addresses.`
        );
        return;
      }
    }

    const now = Math.floor(Date.now() / 1000);
    const items: PayRailAgreementItem[] = validRows.map((r, idx) => {
      const corridor =
        CORRIDOR_PRESETS.find((c) => c.id === r.corridorId) ??
        CORRIDOR_PRESETS[0];
      const durSec = Math.max(1, Number(r.days || "30")) * 86400;
      return {
        agreement: {
          id: nextIdStart + BigInt(idx),
          kind: "Stream",
          status: "Active",
          employer: employerAddress,
          recipient: r.recipient.trim(),
          arbiter: null,
          token: tokenContract,
          totalAmount: toStroops(r.amount),
          claimedAmount: 0n,
          startTime: now,
          cliffTime: now,
          endTime: now + durSec,
          cancellable: true,
          milestones: [],
          createdAt: now,
        },
        meta: {
          title: `Batch Payroll — ${r.name.split("(")[0].trim()}`,
          recipientName: r.name,
          corridor: `${corridor.sourceCode} → ${corridor.destinationCode}`,
          destinationCode: corridor.destinationCurrency,
          indicativeRate: corridor.indicativeRate,
        },
      };
    });

    await onExecuteBatch(items);
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">
            Atomic Batch Cross-Border Payroll
          </h2>
          <p className="text-xs text-slate-400">
            Fund multiple international contractor streams in a single Soroban{" "}
            <code className="text-cyan-300">create_batch_streams</code>{" "}
            transaction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={tokenContract}
            onChange={(e) => setTokenContract(e.target.value)}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
          >
            {TOKEN_PRESETS.map((t) => (
              <option key={t.contractId} value={t.contractId}>
                {t.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setCsvOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={() =>
              setRows((prev) => [
                ...prev,
                {
                  name: "New Contractor",
                  recipient:
                    walletMode === "freighter"
                      ? ""
                      : SANDBOX_PERSONAS.recipient.address,
                  amount: "1000",
                  days: "30",
                  corridorId: "usdc-eurc",
                },
              ])
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Recipient
          </button>
        </div>
      </div>

      {csvOpen && (
        <div className="space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-3">
          <label className="block text-xs text-slate-400">
            Paste CSV rows (Name, Stellar Address, USDC Amount, Duration Days)
          </label>
          <textarea
            rows={3}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-slate-900 p-2 font-mono text-xs text-slate-200"
          />
          <button
            type="button"
            onClick={handleImportCsv}
            className="rounded-lg bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400"
          >
            Append Rows
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="pb-2 font-medium">Contractor</th>
              <th className="pb-2 font-medium">Stellar Address</th>
              <th className="pb-2 font-medium">Corridor</th>
              <th className="pb-2 font-medium">Amount</th>
              <th className="pb-2 font-medium">Days</th>
              <th className="pb-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((row, idx) => (
              <tr key={idx}>
                <td className="py-2 pr-2">
                  <input
                    value={row.name}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx].name = e.target.value;
                      setRows(next);
                    }}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </td>
                <td className="py-2 pr-2">
                  <input
                    placeholder="G..."
                    value={row.recipient}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx].recipient = e.target.value;
                      setRows(next);
                    }}
                    className="w-full rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-[11px] text-slate-300"
                  />
                </td>
                <td className="py-2 pr-2">
                  <select
                    value={row.corridorId}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx].corridorId = e.target.value;
                      setRows(next);
                    }}
                    className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-200"
                  >
                    {CORRIDOR_PRESETS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.destinationCode}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="py-2 pr-2">
                  <input
                    type="number"
                    min="1"
                    value={row.amount}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx].amount = e.target.value;
                      setRows(next);
                    }}
                    className="w-24 rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
                  />
                </td>
                <td className="py-2 pr-2">
                  <input
                    type="number"
                    min="1"
                    value={row.days}
                    onChange={(e) => {
                      const next = [...rows];
                      next[idx].days = e.target.value;
                      setRows(next);
                    }}
                    className="w-16 rounded-md border border-slate-700 bg-slate-950 px-2 py-1.5 text-slate-100"
                  />
                </td>
                <td className="py-2 text-right">
                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4">
        <div className="text-sm text-slate-300">
          Batch Total:{" "}
          <span className="font-bold text-white">
            {totalUsdc.toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
            USDC
          </span>{" "}
          <span className="text-xs text-slate-500">
            ({rows.length} streams · 1 atomic SAC transfer)
          </span>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleRunBatch}
          className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:opacity-95 disabled:opacity-50"
        >
          <Zap className="h-4 w-4" />
          {busy ? "Signing & Submitting..." : "Execute Batch Payroll"}
        </button>
      </div>
    </section>
  );
}
