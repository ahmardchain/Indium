"use client";

import { useState } from "react";
import { PublicKey } from "@solana/web3.js";
import { Frame, Heading, Notice } from "@/app/components/frame";
import { useWallet } from "@/app/components/wallet";
import {
  authenticate, baseConnection, errorMessage, explorer, money, readBase, readPublicReceipts, readRoom,
} from "@/lib/chain";
import { privateReady } from "@/lib/lifecycle";
import type { Proof } from "@/lib/proof";

export function ProofPanel({ proof, requestedSet }: { proof: Proof; requestedSet?: string }) {
  const captured = proof.status === "pending" ? null : proof;
  const set = requestedSet ?? captured?.set;
  const matchingRun = captured?.set === set ? captured : null;
  const { wallet, connect, error: walletError } = useWallet();
  const [publicRead, setPublicRead] = useState<"empty" | "visible">();
  const [privateRead, setPrivateRead] = useState<{ pot: bigint; count: number; match: boolean; wallet: string }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function compare(authenticated: boolean) {
    if (!set) return;
    setError("");
    setBusy(true);
    try {
      const address = new PublicKey(set);
      const base = baseConnection();
      const baseSet = await readBase(base, address);
      if (!baseSet) throw new Error("Set not found on Solana devnet");
      setPublicRead(await readPublicReceipts(base, address));
      if (wallet && authenticated) {
        setPrivateRead(undefined);
        if (!baseSet.delegated) throw new Error("Live private reads require an active set");
        if (!baseSet.state.host.equals(wallet.publicKey)) throw new Error("Connect this set’s host wallet");
        const { connection } = await authenticate(wallet);
        if (!await privateReady(connection, address)) throw new Error("The PER permissions are not active");
        const { state, tab } = await readRoom(connection, address);
        setPrivateRead({
          pot: state.pot, count: state.tipCount, wallet: wallet.publicKey.toBase58(),
          match: tab.receipts.reduce((total, receipt) => total + receipt.amount, 0n) === state.pot
            && tab.receipts.filter(({ kind }) => kind === "tip").length === state.tipCount,
        });
      }
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  const liveRead = privateRead?.wallet === wallet?.publicKey.toBase58() ? privateRead : undefined;
  const publicOutcome = publicRead ?? matchingRun?.publicReceipts.whileLive;
  const links = matchingRun && [
    ["Deposit", matchingRun.transactions.deposit], ["PER delegation", matchingRun.transactions.delegation],
    ["Private payout", matchingRun.transactions.payout],
    ...(matchingRun.status === "verified" ? [["Delivery", matchingRun.transactions.delivery]] : []),
  ];

  return <Frame id={set}>
    <Heading label="Devnet proof" title="Proof of privacy">Inspect the same show tab on public Solana and the authenticated Private Ephemeral Rollup.</Heading>
    <Notice error={error || walletError} status="" />
    <section className="proof-grid">
      <article className="panel">
        <div className="panel-top"><h2>Public devnet RPC</h2><span className="tag">Public</span></div>
        <p className="proof-result">{publicOutcome === "empty" ? "Empty receipts" : publicOutcome === "visible" ? "Receipts visible" : "Awaiting read"}</p>
        <p className="detail">{matchingRun ? "The receipt region was empty during the live set and after close." : "Check the tab’s receipt data through the public Solana RPC."}</p>
        {set && <button disabled={busy} onClick={() => compare(false)}>Read public RPC</button>}
      </article>
      <article className="panel">
        <div className="panel-top"><h2>Authenticated PER</h2><span className="tag accent-tag">Private</span></div>
        <p className="proof-result">{liveRead ? money(liveRead.pot) : matchingRun ? money(BigInt(matchingRun.privateRead.pot)) : "Awaiting read"}</p>
        <p className="detail">{liveRead ? liveRead.match ? "Receipt sum matches the host total." : "Receipt sum and host total differ." : matchingRun ? "Captured before close. The receipt sum matched the host total and an outsider was denied." : "Authenticate with the host wallet of an active set to compare its total."}</p>
        {set && !wallet && !matchingRun && <button disabled={busy} onClick={connect}>Connect host wallet</button>}
        {set && wallet && <button className="solid" disabled={busy} onClick={() => compare(true)}>Compare live reads</button>}
      </article>
    </section>

    <section className="proof-footer">
      <dl className="metrics">
        <div><dt>p50 PER tip commit</dt><dd>{matchingRun ? `${matchingRun.p50TipCommitMs} ms` : "—"}</dd></div>
        <div><dt>Confirmed tips</dt><dd>{liveRead?.count ?? matchingRun?.privateRead.tipCount ?? "—"}</dd></div>
      </dl>
      <div className="explorer-links">
        <h2>Solana Explorer</h2>
        {links ? links.map(([label, signature]) => <a key={label} href={explorer(signature)} target="_blank" rel="noreferrer">{label} ↗</a>)
          : <p className="detail">Transaction links appear after a verified demo.</p>}
        {matchingRun?.status === "queued" && <p className="detail">Payout submitted. Recipient delivery is pending.</p>}
      </div>
    </section>
  </Frame>;
}
