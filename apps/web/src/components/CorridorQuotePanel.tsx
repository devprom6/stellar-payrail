import { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  Building2,
  ExternalLink,
  RefreshCw,
  Search,
  Send,
} from "lucide-react";
import {
  AnchorDiscovery,
  CORRIDOR_PRESETS,
  MAINNET_USDC_ASSET,
  PathPaymentEngine,
  Sep10Client,
  Sep24Client,
  TESTNET_USDC_ASSET,
  isValidStellarAddress,
  type NetworkPreset,
  type PathQuote,
  type Sep24AnchorInfo,
  type Sep24TransactionStatus,
} from "@payrail/sdk";
import { Networks } from "@stellar/stellar-sdk";
import { signWithFreighter, type WalletState } from "../lib/wallet";

interface CorridorQuotePanelProps {
  wallet: WalletState;
  network: NetworkPreset;
  notify: (message: string, kind?: "success" | "error") => void;
}

const ANCHOR_DOMAINS = [
  { label: "Stellar Testnet Anchor (SEP-10/24)", domain: "testanchor.stellar.org" },
  ...CORRIDOR_PRESETS.slice(0, 5).map((c) => ({
    label: `${c.region} (${c.destinationCode})`,
    domain: c.anchorDomain,
  })),
];

export function CorridorQuotePanel({
  wallet,
  network,
  notify,
}: CorridorQuotePanelProps) {
  const [corridorId, setCorridorId] = useState(CORRIDOR_PRESETS[5].id);
  const [sendAmount, setSendAmount] = useState("100");
  const [slippageBps, setSlippageBps] = useState(100);
  const [destination, setDestination] = useState(wallet.address);
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [executingSwap, setExecutingSwap] = useState(false);
  const [liveQuote, setLiveQuote] = useState<PathQuote | null>(null);
  const [liveNote, setLiveNote] = useState<string | null>(null);

  const [anchorDomain, setAnchorDomain] = useState("testanchor.stellar.org");
  const [inspectingAnchor, setInspectingAnchor] = useState(false);
  const [anchorInfo, setAnchorInfo] = useState<Sep24AnchorInfo | null>(null);
  const [withdrawAsset, setWithdrawAsset] = useState("USDC");
  const [withdrawLoading, setWithdrawLoading] = useState(false);
  const [sep24Session, setSep24Session] = useState<{
    id: string;
    url: string;
    jwt: string;
    transferServer: string;
    status?: Sep24TransactionStatus;
  } | null>(null);

  useEffect(() => {
    setDestination(wallet.address);
  }, [wallet.address]);

  const selected =
    CORRIDOR_PRESETS.find((c) => c.id === corridorId) ?? CORRIDOR_PRESETS[0];

  const sourceAsset =
    network === "mainnet" ? MAINNET_USDC_ASSET : TESTNET_USDC_ASSET;
  const destAsset =
    network === "mainnet" ? selected.mainnetAsset : selected.testnetAsset;

  const effectiveRate = liveQuote?.effectiveRate ?? selected.indicativeRate;
  const numericSend = parseFloat(sendAmount) || 0;
  const estimatedDest = liveQuote
    ? parseFloat(liveQuote.destinationAmount)
    : numericSend * effectiveRate;

  const handleFetchHorizonQuote = async () => {
    if (!destAsset) {
      setLiveQuote(null);
      setLiveNote(
        `Mainnet-only corridor (${selected.destinationCode}); displaying indicative anchor rate on ${network}.`
      );
      return;
    }

    setLoadingQuote(true);
    setLiveNote(null);
    try {
      const engine = new PathPaymentEngine(network);
      const quotes = await engine.findStrictSendPaths(
        sourceAsset,
        numericSend.toFixed(7),
        destAsset
      );
      if (quotes.length > 0 && quotes[0].effectiveRate > 0) {
        setLiveQuote(quotes[0]);
        setLiveNote(`Live quote fetched from Stellar Horizon (${network}) orderbook.`);
      } else {
        setLiveQuote(null);
        setLiveNote(
          "No active Horizon liquidity path for this amount; displaying indicative rate."
        );
      }
    } catch {
      setLiveQuote(null);
      setLiveNote(
        "Horizon unreachable or pair unseeded; displaying indicative anchor corridor rate."
      );
    } finally {
      setLoadingQuote(false);
    }
  };

  const handleExecutePathPayment = async () => {
    if (wallet.mode === "sandbox") {
      notify(
        `Simulated Path Payment: ${numericSend.toFixed(2)} USDC → ${estimatedDest.toFixed(2)} ${selected.destinationCode}`
      );
      return;
    }

    if (!liveQuote || !destAsset) {
      notify("Fetch a live Horizon quote on an active corridor first.", "error");
      return;
    }

    if (!isValidStellarAddress(destination)) {
      notify("Enter a valid Stellar G... destination address.", "error");
      return;
    }

    setExecutingSwap(true);
    try {
      const passphrase =
        network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
      const engine = new PathPaymentEngine(network, passphrase);
      const tx = await engine.buildPathPaymentTx({
        sourceAccount: wallet.address,
        sourceAsset,
        sendAmount: liveQuote.sourceAmount,
        destination: destination.trim(),
        destinationAsset: destAsset,
        expectedDestAmount: liveQuote.destinationAmount,
        slippageBps,
        path: liveQuote.path,
        includeTrustlineIfMissing: true,
      });

      const signed = await signWithFreighter(
        tx.toXDR(),
        wallet.address,
        passphrase
      );
      const res = await engine.submitTransaction(signed);
      notify(
        `Path Payment settled on Stellar (${res.hash.slice(0, 8)}...)`
      );
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Path payment execution failed",
        "error"
      );
    } finally {
      setExecutingSwap(false);
    }
  };

  const handleInspectAnchor = async (domainToInspect = anchorDomain) => {
    setInspectingAnchor(true);
    try {
      const discovery = new AnchorDiscovery();
      const info = await discovery.discoverAnchor(domainToInspect);
      setAnchorInfo(info);
      const enabledWithdraw = Object.entries(info.withdrawAssets)
        .filter(([, meta]) => meta.enabled)
        .map(([code]) => code);
      if (enabledWithdraw.length > 0 && !enabledWithdraw.includes(withdrawAsset)) {
        setWithdrawAsset(enabledWithdraw[0]);
      }
      notify(`Discovered SEP-1/24 endpoints for ${info.domain}`);
    } catch (err) {
      setAnchorInfo(null);
      notify(
        err instanceof Error ? err.message : "Anchor discovery failed",
        "error"
      );
    } finally {
      setInspectingAnchor(false);
    }
  };

  const handleStartSep24Withdraw = async () => {
    if (!anchorInfo?.webAuthEndpoint || !anchorInfo.transferServerSep24) {
      notify("Inspect an anchor with SEP-10 and SEP-24 endpoints first.", "error");
      return;
    }
    if (wallet.mode === "sandbox") {
      notify(
        `Connect Freighter to authenticate via SEP-10 and launch ${anchorInfo.domain} SEP-24 withdrawal.`,
        "error"
      );
      return;
    }

    setWithdrawLoading(true);
    try {
      const passphrase =
        network === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;
      const sep10 = new Sep10Client(anchorInfo.webAuthEndpoint);
      const challenge = await sep10.fetchChallenge(wallet.address);
      const signedChallenge = await signWithFreighter(
        challenge.transaction,
        wallet.address,
        challenge.network_passphrase ?? passphrase
      );
      const jwt = await sep10.submitChallenge(signedChallenge);

      const sep24 = new Sep24Client(anchorInfo.transferServerSep24);
      const withdraw = await sep24.startInteractiveWithdraw({
        jwtToken: jwt,
        assetCode: withdrawAsset,
        account: wallet.address,
        amount: sendAmount,
      });

      setSep24Session({
        id: withdraw.id,
        url: withdraw.url,
        jwt,
        transferServer: anchorInfo.transferServerSep24,
      });
      notify(`SEP-24 interactive withdrawal started (tx ${withdraw.id.slice(0, 8)}...)`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "SEP-24 withdrawal failed",
        "error"
      );
    } finally {
      setWithdrawLoading(false);
    }
  };

  const handlePollSep24Status = async () => {
    if (!sep24Session) return;
    try {
      const sep24 = new Sep24Client(sep24Session.transferServer);
      const status = await sep24.getTransactionStatus(
        sep24Session.jwt,
        sep24Session.id
      );
      setSep24Session((prev) => (prev ? { ...prev, status } : null));
      notify(`SEP-24 status: ${status.status}`);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : "Failed to fetch SEP-24 status",
        "error"
      );
    }
  };

  return (
    <section className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Stellar Path Payment FX & Swap
            </h2>
            <p className="text-xs text-slate-400">
              Atomic multi-hop settlement using Stellar SDEX + Anchors (~5s finality)
            </p>
          </div>
          <ArrowRightLeft className="h-5 w-5 text-cyan-400" />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Send Amount (USDC)
            </label>
            <input
              type="number"
              min="1"
              value={sendAmount}
              onChange={(e) => {
                setSendAmount(e.target.value);
                setLiveQuote(null);
              }}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-base font-semibold text-white focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Destination Corridor
            </label>
            <select
              value={corridorId}
              onChange={(e) => {
                setCorridorId(e.target.value);
                setLiveQuote(null);
                setLiveNote(null);
              }}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white focus:border-cyan-500 focus:outline-none"
            >
              {CORRIDOR_PRESETS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="block text-xs font-medium text-slate-300">
              Destination Stellar Address
            </label>
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300">
              Max Slippage
            </label>
            <select
              value={slippageBps}
              onChange={(e) => setSlippageBps(Number(e.target.value))}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-cyan-500 focus:outline-none"
            >
              <option value={50}>0.50%</option>
              <option value={100}>1.00%</option>
              <option value={200}>2.00%</option>
            </select>
          </div>
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-400">
              Estimated Recipient Payout
            </span>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              {destAsset
                ? `${selected.settlementTime} finality · Live Pair`
                : "Mainnet Pair · Indicative"}
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {estimatedDest.toLocaleString(undefined, { maximumFractionDigits: 4 })}{" "}
            <span className="text-cyan-400">{selected.destinationCode}</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Rate: 1 USDC = {effectiveRate.toLocaleString(undefined, { maximumFractionDigits: 4 })}{" "}
            {selected.destinationCurrency} · Region: {selected.region}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loadingQuote}
              onClick={handleFetchHorizonQuote}
              className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingQuote ? "animate-spin" : ""}`} />
              Query Horizon Path
            </button>
            <button
              type="button"
              disabled={
                executingSwap ||
                (wallet.mode === "freighter" && (!liveQuote || !destAsset))
              }
              onClick={handleExecutePathPayment}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              {executingSwap ? "Signing..." : "Execute Path Payment"}
            </button>
          </div>
          {liveNote && <span className="text-xs text-slate-400">{liveNote}</span>}
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-2">
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-indigo-400" />
          <h3 className="text-base font-semibold text-white">
            SEP-1 / SEP-10 / SEP-24 Off-Ramps
          </h3>
        </div>
        <p className="text-xs text-slate-400">
          Discover anchor endpoints, authenticate via SEP-10 WebAuth, and launch
          interactive fiat withdrawals.
        </p>

        <div className="flex gap-2">
          <select
            value={anchorDomain}
            onChange={(e) => {
              setAnchorDomain(e.target.value);
              setAnchorInfo(null);
              setSep24Session(null);
            }}
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-200 focus:border-cyan-500 focus:outline-none"
          >
            {ANCHOR_DOMAINS.map((a) => (
              <option key={a.domain} value={a.domain}>
                {a.label} — {a.domain}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={inspectingAnchor}
            onClick={() => handleInspectAnchor()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-500/20 disabled:opacity-50"
          >
            <Search className="h-3.5 w-3.5" />
            {inspectingAnchor ? "..." : "Inspect"}
          </button>
        </div>

        {anchorInfo && (
          <div className="space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 text-xs">
            <div className="font-semibold text-white">{anchorInfo.domain}</div>
            <div className="truncate font-mono text-[11px] text-slate-400">
              SEP-10: {anchorInfo.webAuthEndpoint ?? "Not advertised"}
            </div>
            <div className="truncate font-mono text-[11px] text-slate-400">
              SEP-24: {anchorInfo.transferServerSep24 ?? "Not advertised"}
            </div>

            {Object.keys(anchorInfo.withdrawAssets).length > 0 && (
              <div className="flex items-center gap-2 pt-1">
                <select
                  value={withdrawAsset}
                  onChange={(e) => setWithdrawAsset(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                >
                  {Object.entries(anchorInfo.withdrawAssets)
                    .filter(([, meta]) => meta.enabled)
                    .map(([code]) => (
                      <option key={code} value={code}>
                        {code}
                      </option>
                    ))}
                </select>
                <button
                  type="button"
                  disabled={withdrawLoading}
                  onClick={handleStartSep24Withdraw}
                  className="flex-1 rounded-lg bg-indigo-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  {withdrawLoading ? "Authenticating..." : "Start SEP-24 Withdrawal"}
                </button>
              </div>
            )}
          </div>
        )}

        {sep24Session && (
          <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs">
            <div className="font-semibold text-emerald-300">
              Interactive Withdrawal Ready
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={sep24Session.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-emerald-400"
              >
                Open Anchor KYC / Bank UI
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={handlePollSep24Status}
                className="rounded-lg border border-emerald-400/40 px-2.5 py-1.5 text-emerald-200 hover:bg-emerald-500/20"
              >
                Check Status
              </button>
            </div>
            {sep24Session.status && (
              <div className="font-mono text-[11px] text-emerald-200">
                Status: {sep24Session.status.status}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
