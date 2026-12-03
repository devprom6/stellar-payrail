import {
  RefreshCw,
  ShieldCheck,
  Wallet,
  Layers,
  Sparkles,
} from "lucide-react";
import type { SandboxRole, WalletState } from "../lib/wallet";
import { SANDBOX_PERSONAS, shortenAddress } from "../lib/wallet";

interface NavbarProps {
  wallet: WalletState;
  contractId: string;
  syncing?: boolean;
  onSyncChain?: () => void;
  onRoleChange: (role: SandboxRole) => void;
  onConnectFreighter: () => void;
  onSwitchToSandbox: () => void;
}

export function Navbar({
  wallet,
  contractId,
  syncing = false,
  onSyncChain,
  onRoleChange,
  onConnectFreighter,
  onSwitchToSandbox,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-600 shadow-lg shadow-cyan-500/20">
            <Layers className="h-5 w-5 text-slate-950" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg font-bold tracking-tight text-white">
                PayRail
              </span>
              <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[11px] font-medium text-cyan-300">
                Stellar Testnet
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Soroban Payroll & Cross-Border Escrow
              {contractId ? ` · ${shortenAddress(contractId)}` : " · Sandbox Ledger"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {wallet.mode === "sandbox" && (
            <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1">
              {(Object.keys(SANDBOX_PERSONAS) as SandboxRole[]).map((role) => {
                const active = wallet.role === role;
                return (
                  <button
                    key={role}
                    type="button"
                    onClick={() => onRoleChange(role)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition ${
                      active
                        ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                        : "text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {role}
                  </button>
                );
              })}
            </div>
          )}

          {wallet.mode === "freighter" ? (
            <div className="flex items-center gap-2">
              {onSyncChain && (
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onSyncChain}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
                  Sync
                </button>
              )}
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                {shortenAddress(wallet.address)}
              </span>
              <button
                type="button"
                onClick={onSwitchToSandbox}
                className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
              >
                Use Sandbox
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onConnectFreighter}
              className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 shadow-sm shadow-cyan-500/25 transition hover:bg-cyan-400"
            >
              <Wallet className="h-3.5 w-3.5" />
              {wallet.freighterAvailable ? "Connect Freighter" : "Freighter / Sandbox"}
            </button>
          )}

          <span className="hidden items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-medium text-indigo-300 lg:inline-flex">
            <Sparkles className="h-3 w-3" />
            {wallet.mode === "sandbox" ? "Interactive Sandbox" : "Live Wallet"}
          </span>
        </div>
      </div>
    </header>
  );
}
