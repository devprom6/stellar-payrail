import { useEffect, useState } from "react";
import { Navbar } from "./components/Navbar";
import {
  connectFreighter,
  detectFreighter,
  SANDBOX_PERSONAS,
  type SandboxRole,
  type WalletState,
} from "./lib/wallet";

const CONTRACT_ID = import.meta.env.VITE_PAYRAIL_CONTRACT_ID ?? "";

export default function App() {
  const [wallet, setWallet] = useState<WalletState>({
    mode: "sandbox",
    role: "employer",
    address: SANDBOX_PERSONAS.employer.address,
    freighterAvailable: false,
  });

  useEffect(() => {
    detectFreighter().then((available) => {
      setWallet((prev) => ({ ...prev, freighterAvailable: available }));
    });
  }, []);

  const handleRoleChange = (role: SandboxRole) => {
    setWallet((prev) => ({
      ...prev,
      mode: "sandbox",
      role,
      address: SANDBOX_PERSONAS[role].address,
    }));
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
    } catch {
      // Remain in Sandbox mode if Freighter is unavailable
    }
  };

  const handleSwitchToSandbox = () => {
    setWallet((prev) => ({
      ...prev,
      mode: "sandbox",
      address: SANDBOX_PERSONAS[prev.role].address,
    }));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <Navbar
        wallet={wallet}
        contractId={CONTRACT_ID}
        onRoleChange={handleRoleChange}
        onConnectFreighter={handleConnectFreighter}
        onSwitchToSandbox={handleSwitchToSandbox}
      />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
          <h1 className="text-xl font-semibold text-white">
            PayRail Dashboard Ready
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Active persona: {SANDBOX_PERSONAS[wallet.role].label}
          </p>
        </div>
      </main>
    </div>
  );
}
