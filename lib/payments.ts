import {
  EPHEMERAL_SPL_TOKEN_PROGRAM_ID, deriveTransferQueue, ensureTransferQueueCrankIx, magicFeeVaultPdaFromValidator,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import { createAssociatedTokenAccountIdempotentInstruction, getAccount, TokenAccountNotFoundError } from "@solana/spl-token";
import {
  ComputeBudgetProgram, type Connection, PublicKey, Transaction,
  TransactionMessage, VersionedTransaction,
} from "@solana/web3.js";
import {
  type Session, type SetState, type Wallet, release, send, sendSigned, tokens, until, USDC, VALIDATOR,
} from "./chain";

const API = "https://payments.magicblock.app/v1";
const CLUSTER = "devnet-private";

type Built = {
  version: "legacy" | "v0";
  transactionBase64: string;
  sendTo: "base" | "ephemeral";
  validator?: string;
};
type StealthPool = Built & { setupTransaction: Built; stealthPool: string };

async function request<T>(path: string, body?: object, session?: Session): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
    },
    body: body ? JSON.stringify({ ...body, cluster: CLUSTER }) : undefined,
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(`MagicBlock Payments: ${data.error?.message ?? response.status}`);
  }
  return data as T;
}

function assertRoute(result: Built, target: Built["sendTo"]) {
  if (result.sendTo !== target || result.validator !== VALIDATOR.toBase58()) {
    throw new Error("MagicBlock Payments returned an unexpected validator or send target");
  }
}

function assertHandle(handle: string) {
  let address = false;
  try {
    new PublicKey(handle);
    address = true;
  } catch {
    // A handle is passed through as its exact UTF-8 bytes.
  }
  if (!handle || handle !== handle.trim() || address || new TextEncoder().encode(handle).length > 255) {
    throw new Error("Enter the host’s initialized MagicBlock stealth handle");
  }
}

async function stealthPoolExists(handle: string) {
  const result = await request<{ exists: boolean }>(
    `/spl/stealth-pool?handle=${encodeURIComponent(handle)}&cluster=${CLUSTER}`,
  );
  return result.exists;
}

export async function verifyStealthHandle(handle: string) {
  assertHandle(handle);
  if (!await stealthPoolExists(handle)) throw new Error("This stealth handle has no initialized devnet pool");
}

export async function setupStealthPool(
  base: Connection, session: Session, host: Wallet, handle: string, recipient: PublicKey,
  progress: (name: string, signature: string) => void,
) {
  assertHandle(handle);
  if (await stealthPoolExists(handle)) return;

  const result = await request<StealthPool>("/spl/stealth-pool", {
    payer: host.publicKey.toBase58(),
    authority: host.publicKey.toBase58(),
    handle,
    destinations: [recipient.toBase58()],
    validator: VALIDATOR.toBase58(),
  }, session);
  assertRoute(result.setupTransaction, "base");
  assertRoute(result, "ephemeral");
  const setup = Transaction.from(Buffer.from(result.setupTransaction.transactionBase64, "base64"));
  await send(base, host, setup.instructions, (sig) => progress("stealthSetup", sig));
  const update = Transaction.from(Buffer.from(result.transactionBase64, "base64"));
  const pool = update.instructions.flatMap((ix) => ix.keys).find((key) => key.pubkey.toBase58() === result.stealthPool);
  if (!pool) throw new Error("Stealth pool transaction did not include the expected account");
  await until(async () => {
    const info = await session.connection.getAccountInfo(pool.pubkey);
    if (info?.owner.equals(EPHEMERAL_SPL_TOKEN_PROGRAM_ID)) return true;
  });
  await send(session.connection, host, update.instructions, (sig) => progress("stealthUpdate", sig));
}

export async function preparePayoutQueue(session: Session, host: Wallet, onSent?: (signature: string) => void) {
  const [queue] = deriveTransferQueue(USDC, VALIDATOR);
  const crank = ensureTransferQueueCrankIx(host.publicKey, queue, magicFeeVaultPdaFromValidator(VALIDATOR));
  return send(session.connection, host, [crank], onSent);
}

export async function settle(
  base: Connection, host: Wallet, set: PublicKey, state: SetState, handle: string,
  onSent?: (signature: string) => void,
) {
  const createAta = (owner: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(
    host.publicKey, tokens(owner), owner, USDC,
  );
  const refundAta = createAta(state.viewer);
  const releaseIx = release(set, state);
  if (state.pot === 0n) {
    return send(base, host, [createAta(host.publicKey), refundAta, releaseIx], onSent);
  }

  assertHandle(handle);
  const result = await request<Built>("/spl/transfer", {
    from: host.publicKey.toBase58(),
    to: handle,
    mint: USDC.toBase58(),
    amount: Number(state.pot),
    validator: VALIDATOR.toBase58(),
    visibility: "private",
    fromBalance: "base",
    toBalance: "base",
    exactOut: false,
    gasless: false,
    initAtasIfMissing: true,
    minDelayMs: "1000",
    maxDelayMs: "4000",
    split: 1,
  });
  assertRoute(result, "base");

  const raw = Buffer.from(result.transactionBase64, "base64");
  const versioned = result.version === "v0" ? VersionedTransaction.deserialize(raw) : null;
  const tables = versioned ? await Promise.all(versioned.message.addressTableLookups.map(async (lookup) => {
    const { value } = await base.getAddressLookupTable(lookup.accountKey);
    if (!value) throw new Error("MagicBlock payout address lookup table is unavailable");
    return value;
  })) : [];
  const message = versioned
    ? TransactionMessage.decompile(versioned.message, { addressLookupTableAccounts: tables })
    : Transaction.from(raw);
  const payer = "payerKey" in message ? message.payerKey : message.feePayer;
  if (!payer?.equals(host.publicKey)) {
    throw new Error("MagicBlock payout did not use the expected self-paying wallet");
  }

  const privateIx = message.instructions.findIndex((ix) => ix.programId.equals(EPHEMERAL_SPL_TOKEN_PROGRAM_ID)
    && ix.data[0] === 25 && ix.data.length >= 13 && ix.data.readBigUInt64LE(5) === state.pot
    && ix.keys[5]?.pubkey.equals(host.publicKey) && ix.keys[16]?.pubkey.equals(tokens(host.publicKey)));
  if (privateIx < 0) throw new Error("MagicBlock did not return the expected private payout instruction");

  // All instructions returned by the hosted builder run in the same transaction.
  // Anchor requires release immediately before the private shuttle.
  const instructions = [
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1_000_000 }),
    createAta(host.publicKey),
    refundAta,
    ...message.instructions.slice(0, privateIx).filter((ix) => !ix.programId.equals(ComputeBudgetProgram.programId)),
    releaseIx,
    ...message.instructions.slice(privateIx),
  ];
  const lifetime = await base.getLatestBlockhash();
  const tx = new VersionedTransaction(new TransactionMessage({
    payerKey: host.publicKey, recentBlockhash: lifetime.blockhash, instructions,
  }).compileToV0Message(tables));
  if (tx.serialize().length > 1232) throw new Error("The atomic payout exceeds the Solana transaction size limit");
  return sendSigned(base, host, tx, lifetime, onSent);
}

export async function tokenBalance(connection: Connection, owner: PublicKey) {
  try {
    return (await getAccount(connection, tokens(owner), "confirmed")).amount;
  } catch (error) {
    if (error instanceof TokenAccountNotFoundError) return 0n;
    throw error;
  }
}
