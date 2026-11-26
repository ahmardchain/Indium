"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import {
  authenticate, baseConnection, CLOSED, COVER, createSet, deposit, errorMessage,
  money, OPEN, readBase, readRoom, SETTLED, type Session, setAddress, spend,
  UNIT, type Wallet, send,
} from "@/lib/chain";
import { activate, commitClose, privateReady } from "@/lib/lifecycle";
import { preparePayoutQueue, settle, verifyStealthHandle } from "@/lib/payments";
import { Frame, Heading, Notice } from "./frame";
import { useWallet } from "./wallet";

type Room = Awaited<ReturnType<typeof readRoom>>;
type Base = Awaited<ReturnType<typeof readBase>>;
type Role = "host" | "viewer";

function useRoom(id: string, wallet: Wallet | undefined, role: Role) {
  const address = useMemo(() => {
    try { return new PublicKey(id); } catch { return null; }
  }, [id]);
  const base = useMemo(baseConnection, []);
  const [publicRoom, setPublicRoom] = useState<Base>();
  const [session, setSession] = useState<{ wallet: Wallet; value: Session }>();
  const [privateRoom, setPrivateRoom] = useState<{ wallet: Wallet; value: Room }>();
  const [error, setError] = useState("");
  const [pollError, setPollError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const member = !!wallet && !!publicRoom && publicRoom.state[role].equals(wallet.publicKey);
  const auth = member && session?.wallet === wallet ? session?.value : undefined;
  const room = member && privateRoom?.wallet === wallet ? privateRoom?.value : undefined;

  async function refreshPrivate(activeSession: Session) {
    if (!address || !wallet) return;
    if (Date.now() >= activeSession.expiresAt) throw new Error("The TEE session expired. Unlock again.");
    const state = await readRoom(activeSession.connection, address);
    setPrivateRoom({ wallet, value: state });
    return state;
  }

  useEffect(() => {
    if (!address) return;
    let active = true;
    let loading = false;
    async function poll() {
      if (loading || !address) return;
      loading = true;
      try {
        const current = await readBase(base, address);
        if (active) setPublicRoom(current);
        if (active && current?.delegated && wallet && auth && !busy) {
          if (Date.now() >= auth.expiresAt) {
            setSession(undefined);
            setPrivateRoom(undefined);
          } else if (await privateReady(auth.connection, address)) {
            const state = await readRoom(auth.connection, address);
            if (active) setPrivateRoom({ wallet, value: state });
          }
        }
        if (active) setPollError("");
      } catch (failure) {
        if (active) setPollError(errorMessage(failure));
      } finally {
        loading = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 2500);
    return () => { active = false; clearInterval(timer); };
  }, [address, auth, base, busy, wallet]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setStatus("");
    try { await action(); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  async function unlock() {
    if (!wallet || !address) return;
    const value = await authenticate(wallet);
    setSession({ wallet, value });
    if (publicRoom?.delegated && await privateReady(value.connection, address)) await refreshPrivate(value);
    return value;
  }

  async function relay(activeSession: Session) {
    // The local relay independently reads the authenticated journal and discards amounts.
    if (!address) return;
    const response = await fetch(`/api/overlay/${address.toBase58()}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${activeSession.token}` },
    });
    if (!response.ok) throw new Error("The overlay could not refresh");
  }

  useEffect(() => {
    if (role !== "host" || !room?.tab.receipts.length || !auth || !publicRoom?.delegated || !address) return;
    void fetch(`/api/overlay/${address.toBase58()}`, {
      method: "POST", headers: { Authorization: `Bearer ${auth.token}` },
    }).catch(() => undefined);
  }, [address, auth, publicRoom?.delegated, role, room?.tab.receipts.length]);

  return { address, base, publicRoom, member, auth, room, error: error || pollError, status, busy, run, unlock, relay, refreshPrivate, setStatus };
}

export function Viewer({ id }: { id: string }) {
  const { wallet, connect, error: walletError } = useWallet();
  const tab = useRoom(id, wallet, "viewer");
  const live = tab.publicRoom?.delegated && tab.room?.state.status === OPEN;
  const closed = tab.publicRoom?.state.status !== OPEN || tab.room?.state.status === CLOSED;
  const balance = tab.room?.tab.balance;

  async function buy(kind: "tip" | "arrival", amount: bigint) {
    if (!wallet || !tab.address || !tab.auth) return;
    const result = await send(tab.auth.connection, wallet, [spend(wallet.publicKey, tab.address, kind, amount)]);
    tab.setStatus(kind === "tip" ? `Tip confirmed in ${result.latencyMs} ms` : "Cover paid");
    await tab.refreshPrivate(tab.auth);
    await tab.relay(tab.auth).catch(() => tab.setStatus("Payment confirmed. Overlay refresh is pending."));
  }

  return <Frame id={tab.address ? id : undefined}>
    <Heading label="Viewer tab" title="Show tab">Open a $10 USDC tab, pay cover, and tip during the set.</Heading>
    <Notice error={tab.error || walletError} status={tab.status} />
    <section className="work-grid">
      <div className="panel primary-panel">
        <div className="panel-top"><h2>Your balance</h2><span className="tag">USDC</span></div>
        <strong className="amount">{closed && tab.publicRoom ? "Closed" : balance !== undefined ? money(balance) : "—"}</strong>
        <p className="detail">{!tab.address ? "Invalid set address." : tab.publicRoom === null ? "Set not found." : tab.publicRoom?.delegated ? "Balance is available after TEE authentication." : "One $10 deposit opens your tab."}</p>
        {!wallet && <button className="solid" onClick={connect}>Connect wallet</button>}
        {wallet && tab.publicRoom && !tab.member && <p className="detail">Connect the viewer wallet assigned to this set.</p>}
        {tab.member && !tab.publicRoom?.funded && !closed && <button className="solid" disabled={tab.busy} onClick={() => tab.run(async () => {
          if (!wallet || !tab.address) return;
          await send(tab.base, wallet, [deposit(wallet.publicKey, tab.address)]);
          tab.setStatus("Deposit confirmed. The host can now open the private tab.");
        })}>Deposit $10</button>}
        {tab.member && tab.publicRoom?.funded && !tab.publicRoom.delegated && !closed && <p className="detail">Waiting for the host to open the private tab.</p>}
        {tab.member && tab.publicRoom?.delegated && !live && !closed && <button className="solid" disabled={tab.busy} onClick={() => tab.run(async () => { await tab.unlock(); })}>Unlock private tab</button>}
      </div>
      <div className="panel">
        <h2>Tip the host</h2>
        <div className="tip-options">
          {[1, 2, 5].map((amount) => <button key={amount} disabled={!live || tab.busy || (balance ?? 0n) < BigInt(amount) * UNIT}
            onClick={() => tab.run(() => buy("tip", BigInt(amount) * UNIT))}>Tip ${amount}</button>)}
        </div>
        <div className="panel-divider" />
        <h2>Cover charge</h2>
        <button disabled={!live || tab.busy || (balance ?? 0n) < COVER || tab.room?.tab.covered}
          onClick={() => tab.run(() => buy("arrival", COVER))}>{tab.room?.tab.covered ? "Cover paid" : "Pay cover · $3"}</button>
      </div>
    </section>
  </Frame>;
}

function NewSet({ wallet, connect, walletError }: { wallet?: Wallet; connect(): void; walletError: string }) {
  const [viewer, setViewer] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [id, setId] = useState("");

  async function create(event: React.FormEvent) {
    event.preventDefault();
    if (!wallet) return;
    setBusy(true);
    setError("");
    try {
      const recipient = new PublicKey(viewer.trim());
      if (!PublicKey.isOnCurve(recipient.toBytes())) throw new Error("Enter an on-curve viewer wallet address");
      const nonce = BigInt(Date.now());
      const set = setAddress(wallet.publicKey, nonce);
      await send(baseConnection(), wallet, [createSet(wallet.publicKey, recipient, nonce)]);
      setId(set.toBase58());
      setStatus("Set created. Share the viewer link so your patron can deposit.");
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  return <Frame id={id || undefined}>
    <Heading label="Host" title="Open a set">Assign the wallet that will use this show tab.</Heading>
    <Notice error={error || walletError} status={status} />
    <section className="panel form-panel">
      {!wallet ? <button className="solid" onClick={connect}>Connect host wallet</button> : id ?
        <div className="link-row"><Link href={`/set/${id}`}>Open viewer tab</Link><Link href={`/host/${id}`}>Open host dashboard</Link></div> :
        <form onSubmit={create}>
          <label htmlFor="viewer">Viewer wallet address</label>
          <input id="viewer" placeholder="Solana public key" value={viewer} onChange={(event) => setViewer(event.target.value)} required />
          <button className="solid" disabled={busy}>Create set</button>
        </form>}
    </section>
  </Frame>;
}

export function Host({ id }: { id: string }) {
  const { wallet, connect, error: walletError } = useWallet();
  const room = useRoom(id, wallet, "host");
  const [handle, setHandle] = useState("");
  if (id === "new") return <NewSet wallet={wallet} walletError={walletError} connect={() => { void connect(); }} />;
  const status = room.publicRoom?.state.status;
  const live = room.publicRoom?.delegated && room.room?.state.status === OPEN;
  const receipts = room.room?.tab.receipts ?? [];

  return <Frame id={room.address ? id : undefined}>
    <Heading label="Host dashboard" title="Set earnings">Unlock the Private Ephemeral Rollup with the set’s host wallet.</Heading>
    <Notice error={room.error || walletError} status={room.status} />
    <section className="work-grid">
      <div className="panel primary-panel">
        <div className="panel-top"><h2>Running total</h2><span className="tag">{status === SETTLED ? "Settled" : live ? "Live · PER" : "Private"}</span></div>
        <strong className="amount">{room.room ? money(room.room.state.pot) : "—"}</strong>
        <p className="detail">{room.room ? `${room.room.state.tipCount} confirmed tips` : "Visible to the authenticated host and viewer."}</p>
        {!wallet && <button className="solid" onClick={connect}>Connect host wallet</button>}
        {wallet && room.publicRoom && !room.member && <p className="detail">This wallet is not the host for this set.</p>}
        {room.publicRoom === null && <p className="detail">Set not found.</p>}
        {room.member && !room.publicRoom?.funded && status === OPEN && <p className="detail">Waiting for the viewer’s $10 deposit.</p>}
        {room.member && room.publicRoom?.funded && status === OPEN && !live && <button className="solid" disabled={room.busy} onClick={() => room.run(async () => {
          if (!wallet || !room.address) return;
          const auth = room.auth ?? await room.unlock();
          if (!auth) return;
          await activate(room.base, auth, wallet, room.address, (step) => room.setStatus(step === "delegation" ? "Delegation submitted" : "Installing private permissions"));
          await room.refreshPrivate(auth);
          room.setStatus("The private tab is live.");
        })}>{room.publicRoom.delegated ? "Unlock or resume PER" : "Open private tab"}</button>}
      </div>
      <div className="panel">
        <h2>Private receipt list</h2>
        {receipts.length ? <ol className="receipts">{receipts.map((receipt, index) => <li key={index}>
          <span>{receipt.kind === "tip" ? "Tip" : "Cover"}</span><strong>{money(receipt.amount)}</strong>
        </li>)}</ol> : <p className="detail">{live ? "Receipts will appear here as patrons pay." : "Authenticate to see the live receipt list."}</p>}
        {room.address && <Link className="text-link" href={`/overlay/${id}`} target="_blank">Open stream overlay ↗</Link>}
      </div>
    </section>
    {room.member && (live || status === CLOSED) && <section className="panel form-panel">
      <h2>Close and pay out</h2>
      <form onSubmit={(event) => {
        event.preventDefault();
        void room.run(async () => {
          if (!wallet || !room.address || !room.publicRoom) return;
          const auth = room.auth ?? await room.unlock();
          if (!auth) return;
          const closingPot = room.room?.state.pot ?? room.publicRoom.state.pot;
          if (closingPot > 0n) {
            await verifyStealthHandle(handle.trim());
            await preparePayoutQueue(auth, wallet);
          }
          const closed = await commitClose(room.base, auth, wallet, room.address, () => room.setStatus("Closing the private set"));
          const payout = await settle(room.base, wallet, room.address, closed, handle.trim());
          room.setStatus(closed.pot > 0n
            ? `Private payout queued and refund confirmed. Transaction ${payout.signature}`
            : `Refund confirmed. Transaction ${payout.signature}`);
        });
      }}>
        <label htmlFor="handle">Host’s MagicBlock stealth handle</label>
        <input id="handle" placeholder="host@magicblock.id" value={handle} onChange={(event) => setHandle(event.target.value)} />
        <button className="solid" disabled={room.busy}>{status === CLOSED ? "Resume payout" : "Close and pay out"}</button>
      </form>
    </section>}
  </Frame>;
}
