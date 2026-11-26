"use client";

import { useEffect, useState } from "react";
import type { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { errorMessage, type Wallet } from "@/lib/chain";

type Injection = {
  connect(): Promise<{ publicKey: PublicKey }>;
  signMessage(data: Uint8Array): Promise<{ signature: Uint8Array }>;
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
  on(event: "accountChanged" | "disconnect", callback: () => void): void;
  removeListener(event: "accountChanged" | "disconnect", callback: () => void): void;
};

function provider() {
  const injected = window as Window & { phantom?: { solana?: Injection }; solana?: Injection };
  return injected.phantom?.solana ?? injected.solana;
}

export function useWallet() {
  const [wallet, setWallet] = useState<Wallet>();
  const [error, setError] = useState("");

  useEffect(() => {
    const target = provider();
    const clear = () => setWallet(undefined);
    target?.on("accountChanged", clear);
    target?.on("disconnect", clear);
    return () => {
      target?.removeListener("accountChanged", clear);
      target?.removeListener("disconnect", clear);
    };
  }, []);

  async function connect() {
    setError("");
    try {
      const target = provider();
      if (!target) throw new Error("Open Greenroom in a browser with the Phantom wallet extension");
      const { publicKey } = await target.connect();
      setWallet({
        publicKey,
        signMessage: async (bytes) => (await target.signMessage(bytes)).signature,
        signTransaction: (tx) => target.signTransaction(tx),
      });
    } catch (failure) {
      setError(errorMessage(failure));
    }
  }

  return { wallet, connect, error };
}
