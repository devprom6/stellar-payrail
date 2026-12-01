import { useEffect, useState } from "react";
import { Plus, CheckCircle2 } from "lucide-react";
import { computeVestedAmount, fromStroops } from "@payrail/sdk";
import { Navbar } from "./components/Navbar";
import { StatsOverview } from "./components/StatsOverview";
import { AgreementCard } from "./components/AgreementCard";
import { CreateAgreementModal } from "./components/CreateAgreementModal";
import { BatchPayrollPanel } from "./components/BatchPayrollPanel";
import { CorridorQuotePanel } from "./components/CorridorQuotePanel";
import {
  createInitialDemoAgreements,
  type PayRailAgreementItem,
} from "./lib/demo-data";
import {
  connectFreighter,
  detectFreighter,
  SANDBOX_PERSONAS,
  type SandboxRole,
  type WalletState,
} from "./lib/wallet";

const CONTRACT_ID = import.meta.env.VITE_PAYRAIL_CONTRACT_ID ?? "";

type ActiveTab = "overview" | "batch" | "corridors";

export default function App() {
  const [wallet, setWallet] = useState<WalletState>({
    mode: "sandbox",
    role: "employer",
    address: SANDBOX_PERSONAS.employer.address,
    freighterAvailable: false,
  });
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));
  const [items, setItems] = useState<PayRailAgreementItem[]>(() =>
    createInitialDemoAgreements(Math.floor(Date.now() / 1000))
  );
  const [tab, setTab] = useState<ActiveTab>("overview");
  const [modalOpen, setModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    detectFreighter().then((available) => {
      setWallet((prev) => ({ ...prev, freighterAvailable: available }));
    });
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 4000);
  };

  const handleRoleChange = (role: SandboxRole) => {
    setWallet((prev) => ({
      ...prev,
      mode: "sandbox",
      role,
      address: SANDBOX_PERSONAS[role].address,
    }));
    notify(`Switched Sandbox persona to ${SANDBOX_PERSONAS[role].label}`);
  };

  const handleConnectFreighter = async () => {
    try {
      const address = await connectFreighter();
      setWallet((prev) => ({
        ...prev,
        mode: "freighter",
        address,
        freighterAvailable: true,
      }));
      notify("Connected Freighter wallet on Stellar Testnet");
    } catch (err) {
      notify(
        err instanceof Error
          ? `${err.message} — staying in Interactive Sandbox`
          : "Freighter unavailable — staying in Interactive Sandbox"
      );
    }
  };

  const handleSwitchToSandbox = () => {
    setWallet((prev) => ({
      ...prev,
      mode: "sandbox",
      address: SANDBOX_PERSONAS[prev.role].address,
    }));
    notify("Switched to Interactive Sandbox Mode");
  };

  const handleClaimStream = (id: bigint) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        const vested = computeVestedAmount(
          item.agreement.totalAmount,
          item.agreement.startTime,
          item.agreement.cliffTime,
          item.agreement.endTime,
          nowSec
        );
        const claimable = vested - item.agreement.claimedAmount;
        if (claimable <= 0n) return item;
        const nextClaimed = item.agreement.claimedAmount + claimable;
        const completed = nextClaimed >= item.agreement.totalAmount;
        notify(
          `Claimed ${Number(fromStroops(claimable)).toFixed(2)} USDC from Stream #${id}`
        );
        return {
          ...item,
          agreement: {
            ...item.agreement,
            claimedAmount: nextClaimed,
            status: completed ? "Completed" : "Active",
          },
        };
      })
    );
  };

  const handleCancelStream = (id: bigint) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        const vested = computeVestedAmount(
          item.agreement.totalAmount,
          item.agreement.startTime,
          item.agreement.cliffTime,
          item.agreement.endTime,
          nowSec
        );
        const unvested = item.agreement.totalAmount - vested;
        notify(
          `Cancelled Stream #${id} — refunded ${Number(fromStroops(unvested)).toFixed(2)} unvested USDC`
        );
        return {
          ...item,
          agreement: {
            ...item.agreement,
            claimedAmount: vested,
            status: "Cancelled",
          },
        };
      })
    );
  };

  const handleSubmitMilestone = (id: bigint, index: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        const milestones = item.agreement.milestones.map((m, i) =>
          i === index ? { ...m, status: "Submitted" as const } : m
        );
        notify(`Submitted Milestone M${index + 1} on Agreement #${id}`);
        return { ...item, agreement: { ...item.agreement, milestones } };
      })
    );
  };

  const handleApproveMilestone = (id: bigint, index: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        let released = 0n;
        const milestones = item.agreement.milestones.map((m, i) => {
          if (i !== index) return m;
          released = m.amount;
          return { ...m, status: "Approved" as const };
        });
        const allDone = milestones.every(
          (m) => m.status === "Approved" || m.status === "Resolved"
        );
        notify(
          `Approved M${index + 1} — released ${Number(fromStroops(released)).toLocaleString()} USDC`
        );
        return {
          ...item,
          agreement: {
            ...item.agreement,
            claimedAmount: item.agreement.claimedAmount + released,
            status: allDone ? "Completed" : "Active",
            milestones,
          },
        };
      })
    );
  };

  const handleRaiseDispute = (id: bigint, index: number) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        const milestones = item.agreement.milestones.map((m, i) =>
          i === index ? { ...m, status: "Disputed" as const } : m
        );
        notify(`Raised dispute on Agreement #${id} M${index + 1}`);
        return { ...item, agreement: { ...item.agreement, milestones } };
      })
    );
  };

  const handleResolveDispute = (
    id: bigint,
    index: number,
    recipientBps: number
  ) => {
    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        let recShare = 0n;
        const milestones = item.agreement.milestones.map((m, i) => {
          if (i !== index) return m;
          recShare = (m.amount * BigInt(recipientBps)) / 10_000n;
          return { ...m, status: "Resolved" as const };
        });
        const allDone = milestones.every(
          (m) => m.status === "Approved" || m.status === "Resolved"
        );
        notify(
          `Arbiter resolved #${id} M${index + 1}: ${recipientBps / 100}% to recipient`
        );
        return {
          ...item,
          agreement: {
            ...item.agreement,
            claimedAmount: item.agreement.claimedAmount + recShare,
            status: allDone ? "Completed" : "Active",
            milestones,
          },
        };
      })
    );
  };

  const nextId =
    items.reduce((max, i) => (i.agreement.id > max ? i.agreement.id : max), 0n) +
    1n;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar
        wallet={wallet}
        contractId={CONTRACT_ID}
        onRoleChange={handleRoleChange}
        onConnectFreighter={handleConnectFreighter}
        onSwitchToSandbox={handleSwitchToSandbox}
      />

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-7 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              Cross-Border Payroll & Escrow Console
            </h1>
            <p className="mt-0.5 text-sm text-slate-400">
              Active persona:{" "}
              <span className="font-medium text-cyan-300">
                {SANDBOX_PERSONAS[wallet.role].label}
              </span>{" "}
              — {SANDBOX_PERSONAS[wallet.role].description}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400"
          >
            <Plus className="h-4 w-4" />
            New Agreement
          </button>
        </div>

        <StatsOverview items={items} />

        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {(
            [
              ["overview", "Overview & Agreements"],
              ["batch", "Batch Payroll"],
              ["corridors", "FX Corridors & Off-Ramps"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                tab === key
                  ? "bg-slate-800 text-cyan-300 ring-1 ring-cyan-500/30"
                  : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "overview" && (
          <div className="grid gap-4">
            {items.map((item) => (
              <AgreementCard
                key={item.agreement.id.toString()}
                item={item}
                nowSec={nowSec}
                activeRole={wallet.role}
                onClaimStream={handleClaimStream}
                onCancelStream={handleCancelStream}
                onSubmitMilestone={handleSubmitMilestone}
                onApproveMilestone={handleApproveMilestone}
                onRaiseDispute={handleRaiseDispute}
                onResolveDispute={handleResolveDispute}
              />
            ))}
          </div>
        )}

        {tab === "batch" && (
          <BatchPayrollPanel
            employerAddress={wallet.address}
            nextIdStart={nextId}
            onExecuteBatch={(newItems) => {
              setItems((prev) => [...newItems, ...prev]);
              setTab("overview");
              notify(`Created ${newItems.length} atomic payroll streams on Soroban`);
            }}
          />
        )}

        {tab === "corridors" && <CorridorQuotePanel />}
      </main>

      <CreateAgreementModal
        open={modalOpen}
        employerAddress={wallet.address}
        nextId={nextId}
        onClose={() => setModalOpen(false)}
        onCreate={(newItem) => {
          setItems((prev) => [newItem, ...prev]);
          notify(`Created Agreement #${newItem.agreement.id} (${newItem.agreement.kind})`);
        }}
      />

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-slate-900 px-4 py-3 text-xs font-medium text-emerald-200 shadow-2xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
