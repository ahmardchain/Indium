import assert from "node:assert/strict";
import { readFile, rename, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Keypair, PublicKey } from "@solana/web3.js";
import nacl from "tweetnacl";
import {
  authenticate, baseConnection, COVER, createSet, DEPOSIT, deposit, errorMessage, explorer,
  OPEN, PROGRAM, readBase, readParsedTransaction, readPublicReceipts, readRoom, send, SETTLED, setAddress,
  spend, tabAddress, tokens, UNIT, until, walletFor,
} from "../lib/chain";
import { activate, commitClose } from "../lib/lifecycle";
import { preparePayoutQueue, settle, setupStealthPool, tokenBalance } from "../lib/payments";
import type { Proof, QueuedProof, VerifiedProof } from "../lib/proof";

const proofPath = resolve("docs/proof.json");
type Checkpoint = { set: string; transactions: Record<string, string> };

async function saveProof(proof: Proof) {
  await writeFile(`${proofPath}.tmp`, JSON.stringify(proof, null, 2) + "\n");
  await rename(`${proofPath}.tmp`, proofPath);
}

async function loadWallet(role: "HOST" | "VIEWER" | "RECIPIENT") {
  const path = process.env[`INDIUM_${role}_KEYPAIR`]
    ?? process.env[`GREENROOM_${role}_KEYPAIR`]
    ?? `.keys/${role.toLowerCase()}.json`;
  const secret = Uint8Array.from(JSON.parse(await readFile(path, "utf8")) as number[]);
  return signer(Keypair.fromSecretKey(secret));
}

function signer(key: Keypair) {
  return walletFor(key, async (message) => nacl.sign.detached(message, key.secretKey));
}

async function main() {
  const base = baseConnection();
  const [host, viewer, recipient] = await Promise.all([
    loadWallet("HOST"),
    loadWallet("VIEWER"),
    loadWallet("RECIPIENT"),
  ]);
  // Resume only before any spend. Signed deposits are never repeated on a retry.
  const checkpointPath = process.env.INDIUM_DEMO_RESUME ?? process.env.GREENROOM_DEMO_RESUME;
  const checkpoint = checkpointPath
    ? JSON.parse(await readFile(checkpointPath, "utf8")) as Checkpoint
    : undefined;
  const [program, hostSol, viewerSol, viewerBalance, recipientBefore] = await Promise.all([
    base.getAccountInfo(PROGRAM), base.getBalance(host.publicKey), base.getBalance(viewer.publicKey),
    tokenBalance(base, viewer.publicKey), tokenBalance(base, recipient.publicKey),
  ]);
  assert(program?.executable, `Indium's Solana devnet program ${PROGRAM} is unavailable`);
  assert(hostSol >= 20_000_000, `Fund the host with devnet SOL: ${host.publicKey}`);
  assert(viewerSol >= 100_000, `Fund the viewer with devnet SOL: ${viewer.publicKey}`);
  const viewerBefore = checkpoint ? viewerBalance + DEPOSIT : viewerBalance;
  assert(viewerBefore >= DEPOSIT, `Fund the viewer with at least 10 Circle devnet USDC: ${viewer.publicKey}`);
  assert(!recipient.publicKey.equals(host.publicKey) && !recipient.publicKey.equals(viewer.publicKey), "Use a separate stealth recipient");

  const nonce = BigInt(Date.now());
  const set = checkpoint ? new PublicKey(checkpoint.set) : setAddress(host.publicKey, nonce);
  const tab = tabAddress(set);
  const handle = `greenroom-${set.toBase58().slice(0, 18)}@magicblock.id`;
  console.log(`Set ${set}\nReceipt account ${tab}`);

  const transactions: Record<string, string> = {};
  const record = (step: string, signature: string) => {
    transactions[step] = signature;
    const layer = ["permissions", "stealthUpdate", "tipOne", "tipTwo", "cover", "queueCrank", "close"].includes(step);
    console.log(`${step} ${signature}${layer ? " (PER)" : ` ${explorer(signature)}`}`);
  };

  const [hostSession, viewerSession, outsiderSession] = await Promise.all([
    authenticate(host), authenticate(viewer), authenticate(signer(Keypair.generate())),
  ]);
  if (checkpoint) {
    const current = await readBase(base, set);
    assert(current?.delegated && current.funded && current.state.status === OPEN);
    assert(current.state.host.equals(host.publicKey) && current.state.viewer.equals(viewer.publicKey));
    const baseSteps = ["stealthSetup", "create", "deposit", "delegation"];
    const signatures = baseSteps.map((step) => checkpoint.transactions[step]);
    assert(signatures.every(Boolean) && checkpoint.transactions.stealthUpdate, "Incomplete delegation checkpoint");
    const confirmed = await base.getSignatureStatuses(signatures, { searchTransactionHistory: true });
    assert(confirmed.value.every((status) => status && !status.err), "Unconfirmed checkpoint signature");
    const room = await readRoom(hostSession.connection, set);
    assert.equal(room.tab.balance, DEPOSIT);
    assert.equal(room.tab.receipts.length, 0);
    for (const step of ["stealthSetup", "stealthUpdate", "create", "deposit", "delegation"]) {
      record(step, checkpoint.transactions[step]);
    }
  } else {
    await setupStealthPool(base, hostSession, host, handle, recipient.publicKey, record);
    await send(base, host, [createSet(host.publicKey, viewer.publicKey, nonce)], (sig) => record("create", sig));
    await send(base, viewer, [deposit(viewer.publicKey, set)], (sig) => record("deposit", sig));
  }
  assert.equal(await tokenBalance(base, viewer.publicKey), viewerBefore - DEPOSIT);
  await activate(base, hostSession, host, set, record);

  const latencies: number[] = [];
  for (const [step, amount] of [["tipOne", UNIT], ["tipTwo", 2n * UNIT]] as const) {
    const tip = await send(viewerSession.connection, viewer, [spend(viewer.publicKey, set, "tip", amount)], (sig) => record(step, sig));
    latencies.push(tip.latencyMs);
    console.log(`${step} submit to confirmed: ${tip.latencyMs} ms`);
  }
  await send(viewerSession.connection, viewer, [spend(viewer.publicKey, set, "arrival", COVER)], (sig) => record("cover", sig));

  const [whileLive, hostRead, viewerRead] = await Promise.all([
    readPublicReceipts(base, set),
    readRoom(hostSession.connection, set),
    readRoom(viewerSession.connection, set),
  ]);
  assert.equal(whileLive, "empty", "Public Solana RPC returned receipt data");
  assert.deepEqual(hostRead, viewerRead);
  assert.equal(hostRead.state.pot, 3n * UNIT + COVER);
  assert.equal(hostRead.state.tipCount, 2);
  assert.deepEqual(hostRead.tab.receipts, [
    { kind: "tip", amount: UNIT },
    { kind: "tip", amount: 2n * UNIT },
    { kind: "arrival", amount: COVER },
  ]);
  const privateRead = {
    pot: String(hostRead.state.pot), tipCount: hostRead.state.tipCount,
    receiptCount: hostRead.tab.receipts.length, matchesHost: true as const,
  };
  for (const address of [set, tab]) {
    try {
      assert.equal(await outsiderSession.connection.getAccountInfo(address), null, "A non-member accessed private state");
    } catch (error) {
      if (!/unauthorized|forbidden|access denied|permission denied|\b403\b/i.test(errorMessage(error))) throw error;
    }
  }
  console.log(`Public RPC (live) ${whileLive}\nOutsider TEE unauthorized\nAuthorized TEE ${JSON.stringify(privateRead)}`);

  const localUrl = process.env.INDIUM_LOCAL_URL ?? process.env.GREENROOM_LOCAL_URL;
  if (localUrl) {
    const url = new URL(localUrl);
    assert(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "The optional relay must be local");
    const endpoint = new URL(`/api/overlay/${set}`, url);
    const relay = await fetch(endpoint, {
      method: "POST", headers: { Authorization: `Bearer ${hostSession.token}` },
    });
    assert.equal(relay.status, 204);
    assert.deepEqual(await (await fetch(endpoint)).json(), { events: ["tip", "tip", "arrival"] });
  }

  await preparePayoutQueue(hostSession, host, (sig) => record("queueCrank", sig));
  const closed = await commitClose(base, hostSession, host, set, record);
  assert.equal(closed.pot, hostRead.state.pot);
  const afterClose = await readPublicReceipts(base, set);
  assert.equal(afterClose, "empty", "Public Solana RPC returned receipt data after close");
  console.log(`Public RPC (after close) ${afterClose}`);

  const refund = hostRead.tab.balance;
  await settle(base, host, set, closed, handle, (sig) => record("payout", sig));
  assert.equal((await readBase(base, set))?.state.status, SETTLED);
  assert.equal(await tokenBalance(base, viewer.publicKey), viewerBefore - DEPOSIT + refund);
  assert.equal(await tokenBalance(base, set), 0n);

  const p50TipCommitMs = Math.round((latencies[0] + latencies[1]) / 2);
  assert(transactions.undelegation, "No confirmed undelegation signature was captured");
  assert(transactions.deposit && transactions.delegation && transactions.payout);
  const submitted: QueuedProof = {
    status: "queued",
    verifiedAt: new Date().toISOString(),
    programId: PROGRAM.toBase58(),
    set: set.toBase58(),
    tab: tab.toBase58(),
    publicReceipts: { whileLive, afterClose },
    outsider: "unauthorized",
    privateRead,
    tipLatenciesMs: latencies,
    p50TipCommitMs,
    refund: String(refund),
    payout: null,
    transactions: { ...transactions, deposit: transactions.deposit, delegation: transactions.delegation,
      payout: transactions.payout },
  };
  await saveProof(submitted);
  console.log(`p50 PER tip commit ${p50TipCommitMs} ms\nConfirmed tips ${privateRead.tipCount}\nWrote queued settlement evidence to docs/proof.json`);

  // The documented self-paid base-to-base privacy fee is 10 bps.
  const payout = closed.pot - closed.pot / 1000n;
  const recipientAta = tokens(recipient.publicKey);
  const delivery = await until(async () => {
    if (await tokenBalance(base, recipient.publicKey) !== recipientBefore + payout) return undefined;
    const signatures = await base.getSignaturesForAddress(recipientAta, { limit: 12 });
    for (const item of signatures) {
      if (item.err) continue;
      const tx = await readParsedTransaction(base, item.signature);
      if (!tx?.meta || tx.meta.err) continue;
      const accountIndex = tx.transaction.message.accountKeys.findIndex((key) => key.pubkey === recipientAta.toBase58());
      const before = tx.meta.preTokenBalances?.find((item) => item.accountIndex === accountIndex);
      const after = tx.meta.postTokenBalances?.find((item) => item.accountIndex === accountIndex);
      if (after && BigInt(after.uiTokenAmount.amount) - BigInt(before?.uiTokenAmount.amount ?? "0") === payout) {
        return item.signature;
      }
    }
  }, 150_000, 1500);
  record("delivery", delivery);

  const proof: VerifiedProof = {
    ...submitted,
    status: "verified",
    verifiedAt: new Date().toISOString(),
    payout: String(payout),
    transactions: { ...submitted.transactions, delivery },
  };
  await saveProof(proof);
  console.log("Recipient delivery verified. Updated docs/proof.json.");
  console.log(`Local routes /set/${set}, /host/${set}, /overlay/${set}, /proof`);
}

main().catch((error) => {
  console.error(errorMessage(error));
  process.exitCode = 1;
});
