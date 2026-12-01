import { useState } from "react";
import { ArrowRightLeft, Building2, RefreshCw } from "lucide-react";
import { CORRIDOR_PRESETS, PathPaymentEngine } from "@payrail/sdk";

const TESTNET_USDC_ISSUER =
  "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

export function CorridorQuotePanel() {
  const [corridorId, setCorridorId] = useState(CORRIDOR_PRESETS[0].id);
  const [sendAmount, setSendAmount] = useState("1000");
  const [loadingQuote, setLoadingQuote] = useState(false);
  const [liveNote, setLiveNote] = useState<string | null>(null);
  const [liveRate, setLiveRate] = useState<number | null>(null);

  const selected =
    CORRIDOR_PRESETS.find((c) => c.id === corridorId) ?? CORRIDOR_PRESETS[0];

  const effectiveRate = liveRate ?? selected.indicativeRate;
  const numericSend = parseFloat(sendAmount) || 0;
  const estimatedDest = numericSend * effectiveRate;

  const handleFetchHorizonQuote = async () => {
    setLoadingQuote(true);
    setLiveNote(null);
    try {
      const engine = new PathPaymentEngine("testnet");
      const quotes = await engine.findStrictSendPaths(
        { code: "USDC", issuer: TESTNET_USDC_ISSUER },
        numericSend.toFixed(7),
        selected.destinationCode === "XLM"
          ? { code: "XLM" }
          : { code: selected.destinationCode, issuer: TESTNET_USDC_ISSUER }
      );
      if (quotes.length > 0 && quotes[0].effectiveRate > 0) {
        setLiveRate(quotes[0].effectiveRate);
        setLiveNote("Live quote fetched from Stellar Horizon Testnet orderbook.");
      } else {
        setLiveRate(null);
        setLiveNote(
          "No active Testnet liquidity pair for this asset; displaying indicative anchor corridor rate."
        );
      }
    } catch {
      setLiveRate(null);
      setLiveNote(
        "Horizon Testnet unreachable or pair unseeded; displaying indicative anchor corridor rate."
      );
    } finally {
      setLoadingQuote(false);
    }
  };

  return (
    <section className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Stellar Path Payment FX Estimator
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
              onChange={(e) => setSendAmount(e.target.value)}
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
                setLiveRate(null);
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

        <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-slate-400">Estimated Recipient Payout</span>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              {selected.settlementTime} finality
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold text-white">
            {estimatedDest.toLocaleString(undefined, { maximumFractionDigits: 2 })}{" "}
            <span className="text-cyan-400">{selected.destinationCode}</span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Rate: 1 USDC = {effectiveRate.toLocaleString()} {selected.destinationCurrency} ·
            Region: {selected.region}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            disabled={loadingQuote}
            onClick={handleFetchHorizonQuote}
            className="inline-flex items-center gap-2 rounded-xl border border-cyan-500/40 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingQuote ? "animate-spin" : ""}`} />
            Query Horizon Testnet Path
          </button>
          {liveNote && <span className="text-xs text-slate-400">{liveNote}</span>}
        </div>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-6 lg:col-span-2">
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-indigo-400" />
          <h3 className="text-base font-semibold text-white">
            SEP-24 Anchor Off-Ramps
          </h3>
        </div>
        <p className="text-xs text-slate-400">
          Contractors withdraw claimed stablecoins directly to local bank accounts
          via Stellar Ecosystem Proposals (SEP-1 / SEP-10 / SEP-24).
        </p>

        <div className="space-y-2.5 pt-1">
          {CORRIDOR_PRESETS.slice(0, 5).map((c) => (
            <div
              key={c.id}
              className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-3.5 py-2.5"
            >
              <div>
                <div className="text-xs font-semibold text-slate-200">
                  {c.region}
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {c.anchorDomain}
                </div>
              </div>
              <span className="rounded-md bg-slate-800 px-2 py-1 text-[11px] font-medium text-cyan-300">
                {c.destinationCode}
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
