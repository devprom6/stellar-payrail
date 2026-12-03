import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Plus } from "lucide-react";
import {
  computeProtocolFee,
  computeVestedAmount,
  decodePayRailError,
  fromStroops,
  type ProtocolConfig,
} from "@payrail/sdk";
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
  CONTRACT_ID,
  STELLAR_NETWORK,
  createPayRailClient,
  loadOnChainAgreements,
  saveAgreementMeta,
  signAndSubmitSoroban,
} from "./lib/payrail";
import {
  connectFreighter,
  detectFreighter,
  SANDBOX_PERSONAS,
  type SandboxRole,
  type WalletState,
} from "./lib/wallet";

type ActiveTab = "overview" | "batch" | "corridors";

interface ToastState {
  kind: "success" | "error";
  message: string;
}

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
  const [protocolConfig, setProtocolConfig] = useState<ProtocolConfig | null>(
    null
  );
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<ActiveTab>("overview");
  const [modalOpen, setModalOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const client = useMemo(() => createPayRailClient(), []);
  const feeBps = protocolConfig?.feeBps ?? 50;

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

  const notify = useCallback(
    (message: string, kind: "success" | "error" = "success") => {
      setToast({ message, kind });
      setTimeout(() => {
        setToast((curr) => (curr?.message === message ? null : curr));
      }, 5000);
    },
    []
  );

  const refreshChainState = useCallback(
    async (address: string) => {
      if (!client) return;
      setSyncing(true);
      try {
        const [onChainItems, cfg] = await Promise.all([
          loadOnChainAgreements(client, address),
          client.getProtocolConfig().catch(() => null),
        ]);
        setItems(onChainItems);
        if (cfg) setProtocolConfig(cfg);
      } catch (err) {
        notify(decodePayRailError(err), "error");
      } finally {
        setSyncing(false);
      }
    },
    [client, notify]
  );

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
      await refreshChainState(address);
    } catch (err) {
      notify(
        err instanceof Error
          ? `${err.message} — staying in Interactive Sandbox`
          : "Freighter unavailable — staying in Interactive Sandbox",
        "error"
      );
    }
  };

  const handleSwitchToSandbox = () => {
    setWallet((prev) => ({
      ...prev,
      mode: "sandbox",
      address: SANDBOX_PERSONAS[prev.role].address,
    }));
    setItems(createInitialDemoAgreements(Math.floor(Date.now() / 1000)));
    notify("Switched to Interactive Sandbox Mode");
  };

  const runLiveTx = async (
    action: () => Promise<void>
  ): Promise<boolean> => {
    setBusy(true);
    try {
      await action();
      await refreshChainState(wallet.address);
      return true;
    } catch (err) {
      notify(decodePayRailError(err), "error");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAgreement = async (newItem: PayRailAgreementItem) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const { agreement, meta } = newItem;
        const tx =
          agreement.kind === "Stream"
            ? await client.buildCreateStreamTx({
                employer: wallet.address,
                recipient: agreement.recipient,
                token: agreement.token,
                totalAmount: agreement.totalAmount,
                startTime: agreement.startTime,
                cliffTime: agreement.cliffTime,
                endTime: agreement.endTime,
                cancellable: agreement.cancellable,
              })
            : await client.buildCreateMilestoneEscrowTx(
                wallet.address,
                agreement.recipient,
                agreement.arbiter ?? wallet.address,
                agreement.token,
                agreement.milestones.map((m) => ({
                  description: m.description,
                  amount: m.amount,
                }))
              );

        const res = await signAndSubmitSoroban<bigint | number>(
          client,
          tx,
          wallet.address
        );
        const createdId = res.returnValue ?? agreement.id;
        saveAgreementMeta(createdId.toString(), meta);
        notify(
          `Deployed Agreement #${createdId.toString()} on Soroban (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

    setItems((prev) => [newItem, ...prev]);
    notify(`Created Agreement #${newItem.agreement.id} (${newItem.agreement.kind})`);
  };

  const handleExecuteBatch = async (newItems: PayRailAgreementItem[]) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildBatchStreamsTx(
          wallet.address,
          newItems[0].agreement.token,
          newItems.map((item) => ({
            recipient: item.agreement.recipient,
            totalAmount: item.agreement.totalAmount,
            startTime: item.agreement.startTime,
            cliffTime: item.agreement.cliffTime,
            endTime: item.agreement.endTime,
            cancellable: item.agreement.cancellable,
          }))
        );
        const res = await signAndSubmitSoroban<(bigint | number)[]>(
          client,
          tx,
          wallet.address
        );
        const createdIds = Array.isArray(res.returnValue) ? res.returnValue : [];
        createdIds.forEach((id, idx) => {
          if (newItems[idx]) {
            saveAgreementMeta(id.toString(), newItems[idx].meta);
          }
        });
        setTab("overview");
        notify(
          `Created ${newItems.length} atomic payroll streams on Soroban (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

    setItems((prev) => [...newItems, ...prev]);
    setTab("overview");
    notify(`Created ${newItems.length} atomic payroll streams on Soroban`);
  };

  const handleClaimStream = async (id: bigint) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildClaimStreamTx(wallet.address, id);
        const res = await signAndSubmitSoroban<bigint>(
          client,
          tx,
          wallet.address
        );
        const net = res.returnValue ? fromStroops(BigInt(res.returnValue)) : "";
        notify(
          `Claimed ${net ? `${net} USDC ` : ""}from Stream #${id.toString()} (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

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
        const { net } = computeProtocolFee(claimable, feeBps);
        const nextClaimed = item.agreement.claimedAmount + claimable;
        const completed = nextClaimed >= item.agreement.totalAmount;
        notify(
          `Claimed ${Number(fromStroops(net)).toFixed(2)} net USDC from Stream #${id}`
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

  const handleCancelStream = async (id: bigint) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildCancelStreamTx(wallet.address, id);
        const res = await signAndSubmitSoroban(client, tx, wallet.address);
        notify(`Cancelled Stream #${id.toString()} (${res.hash.slice(0, 8)}...)`);
      });
      return;
    }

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

  const handleSubmitMilestone = async (id: bigint, index: number) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildSubmitMilestoneTx(
          wallet.address,
          id,
          index
        );
        const res = await signAndSubmitSoroban(client, tx, wallet.address);
        notify(
          `Submitted M${index + 1} on Agreement #${id.toString()} (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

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

  const handleApproveMilestone = async (id: bigint, index: number) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildApproveMilestoneTx(
          wallet.address,
          id,
          index
        );
        const res = await signAndSubmitSoroban(client, tx, wallet.address);
        notify(
          `Approved M${index + 1} on Agreement #${id.toString()} (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        let released = 0n;
        const milestones = item.agreement.milestones.map((m, i) => {
          if (i !== index) return m;
          released = m.amount;
          return { ...m, status: "Approved" as const };
        });
        const { net } = computeProtocolFee(released, feeBps);
        const allDone = milestones.every(
          (m) => m.status === "Approved" || m.status === "Resolved"
        );
        notify(
          `Approved M${index + 1} — released ${Number(fromStroops(net)).toLocaleString()} net USDC`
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

  const handleRaiseDispute = async (id: bigint, index: number) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildRaiseDisputeTx(wallet.address, id, index);
        const res = await signAndSubmitSoroban(client, tx, wallet.address);
        notify(
          `Raised dispute on #${id.toString()} M${index + 1} (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        const milestones = item.agreement.milestones.map((m, i) =>
          i === index
            ? { ...m, status: "Disputed" as const, disputedAt: nowSec }
            : m
        );
        notify(`Raised dispute on Agreement #${id} M${index + 1}`);
        return { ...item, agreement: { ...item.agreement, milestones } };
      })
    );
  };

  const handleResolveDispute = async (
    id: bigint,
    index: number,
    recipientBps: number
  ) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildResolveDisputeTx(
          wallet.address,
          id,
          index,
          recipientBps
        );
        const res = await signAndSubmitSoroban(client, tx, wallet.address);
        notify(
          `Resolved #${id.toString()} M${index + 1} (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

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

  const handleCancelExpiredDispute = async (id: bigint, index: number) => {
    if (wallet.mode === "freighter" && client) {
      await runLiveTx(async () => {
        const tx = await client.buildCancelExpiredDisputeTx(
          wallet.address,
          id,
          index
        );
        const res = await signAndSubmitSoroban(client, tx, wallet.address);
        notify(
          `Reclaimed expired dispute on #${id.toString()} M${index + 1} (${res.hash.slice(0, 8)}...)`
        );
      });
      return;
    }

    setItems((prev) =>
      prev.map((item) => {
        if (item.agreement.id !== id) return item;
        const milestones = item.agreement.milestones.map((m, i) =>
          i === index ? { ...m, status: "Resolved" as const } : m
        );
        const allDone = milestones.every(
          (m) => m.status === "Approved" || m.status === "Resolved"
        );
        notify(`Reclaimed expired dispute on Agreement #${id} M${index + 1}`);
        return {
          ...item,
          agreement: {
            ...item.agreement,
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
        syncing={syncing}
        onSyncChain={() => refreshChainState(wallet.address)}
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
              {wallet.mode === "freighter" ? (
                <>
                  Live Soroban Mode · Fee:{" "}
                  <span className="font-medium text-cyan-300">
                    {(feeBps / 100).toFixed(2)}%
                  </span>
                  {protocolConfig?.paused ? " · Contract Paused" : ""}
                </>
              ) : (
                <>
                  Active persona:{" "}
                  <span className="font-medium text-cyan-300">
                    {SANDBOX_PERSONAS[wallet.role].label}
                  </span>{" "}
                  — {SANDBOX_PERSONAS[wallet.role].description}
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={busy || Boolean(protocolConfig?.paused)}
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-500 px-4 py-2.5 text-xs font-bold text-slate-950 shadow-lg shadow-cyan-500/20 transition hover:bg-cyan-400 disabled:opacity-50"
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
            {items.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-10 text-center text-sm text-slate-400">
                {syncing
                  ? "Loading agreements from Soroban..."
                  : "No on-chain agreements found for this address yet. Click 'New Agreement' to deploy one."}
              </div>
            ) : (
              items.map((item) => (
                <AgreementCard
                  key={item.agreement.id.toString()}
                  item={item}
                  nowSec={nowSec}
                  walletMode={wallet.mode}
                  walletAddress={wallet.address}
                  activeRole={wallet.role}
                  feeBps={feeBps}
                  busy={busy}
                  onClaimStream={handleClaimStream}
                  onCancelStream={handleCancelStream}
                  onSubmitMilestone={handleSubmitMilestone}
                  onApproveMilestone={handleApproveMilestone}
                  onRaiseDispute={handleRaiseDispute}
                  onResolveDispute={handleResolveDispute}
                  onCancelExpiredDispute={handleCancelExpiredDispute}
                />
              ))
            )}
          </div>
        )}

        {tab === "batch" && (
          <BatchPayrollPanel
            walletMode={wallet.mode}
            employerAddress={wallet.address}
            nextIdStart={nextId}
            busy={busy}
            onExecuteBatch={handleExecuteBatch}
          />
        )}

        {tab === "corridors" && (
          <CorridorQuotePanel
            wallet={wallet}
            network={STELLAR_NETWORK}
            notify={notify}
          />
        )}
      </main>

      <CreateAgreementModal
        open={modalOpen}
        walletMode={wallet.mode}
        employerAddress={wallet.address}
        nextId={nextId}
        busy={busy}
        onClose={() => setModalOpen(false)}
        onCreate={handleCreateAgreement}
      />

      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-2 rounded-xl border bg-slate-900 px-4 py-3 text-xs font-medium shadow-2xl ${
            toast.kind === "error"
              ? "border-rose-500/50 text-rose-200"
              : "border-emerald-500/40 text-emerald-200"
          }`}
        >
          {toast.kind === "error" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
