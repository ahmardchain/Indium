import {
  DELEGATION_PROGRAM_ID,
  EPHEMERAL_VAULT_ID,
  getAuthToken,
  MAGIC_CONTEXT_ID,
  MAGIC_PROGRAM_ID,
  PERMISSION_PROGRAM_ID,
  delegateBufferPdaFromDelegatedAccountAndOwnerProgram,
  delegationMetadataPdaFromDelegatedAccount,
  delegationRecordPdaFromDelegatedAccount,
  permissionPdaFromAccount,
} from "@magicblock-labs/ephemeral-rollups-sdk";
import { ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import {
  type AccountInfo, type AccountMeta, type BlockhashWithExpiryBlockHeight, Connection, type ConnectionConfig,
  PublicKey, type Signer, SYSVAR_INSTRUCTIONS_PUBKEY, SystemProgram, Transaction,
  TransactionInstruction, type VersionedTransaction,
} from "@solana/web3.js";

export const PROGRAM = new PublicKey("38i7ZC4XLM8CWaaRfyyBjqRojmwQEwodGDQRcJmrCW7W");
export const VALIDATOR = new PublicKey("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo");
export const USDC = new PublicKey("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
export const BASE_RPC = process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC ?? "https://api.devnet.solana.com";
export const TEE_RPC = "https://devnet-tee.magicblock.app";
export const UNIT = 1_000_000n;
export const DEPOSIT = 10n * UNIT;
export const COVER = 3n * UNIT;
export const OPEN = 0;
export const CLOSED = 1;
export const SETTLED = 2;

export type Wallet = {
  publicKey: PublicKey;
  signMessage(message: Uint8Array): Promise<Uint8Array>;
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
};

export type SetState = {
  host: PublicKey; viewer: PublicKey; nonce: bigint; status: number; tipCount: number; pot: bigint;
};
export type ReceiptKind = "tip" | "arrival";
export type Receipt = { kind: ReceiptKind; amount: bigint };
export type TabState = { set: PublicKey; balance: bigint; covered: boolean; receipts: Receipt[] };
export type Session = { token: string; connection: Connection; expiresAt: number };

const tags = {
  create: "c66a7bbf2ef7015c",
  deposit: "f223c68952e1f2b6",
  delegate: "8b10e667fea614a5",
  lock: "ef2dea86038b7697",
  tip: "4da423152479d533",
  cover: "8327d58710c209d5",
  close: "f38a7d70b371839c",
  release: "fdf90fce1c7fc1f1",
};

const rpcFetch: NonNullable<ConnectionConfig["fetch"]> = async (input, init) => {
  const delays = [1000, 2500, 5000, 10_000, 15_000];
  for (const delay of delays) {
    const response = await fetch(input, init);
    if (![429, 502, 503, 504].includes(response.status)) return response;
    await response.body?.cancel();
    const retryAfter = Number(response.headers.get("retry-after")) * 1000;
    await sleep(Math.max(delay, Math.min(retryAfter || 0, 30_000)));
  }
  return fetch(input, init);
};

function rpcConnection(endpoint: string) {
  return new Connection(endpoint, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: rpcFetch });
}

export function baseConnection() {
  return rpcConnection(BASE_RPC);
}

export function teeConnection(token: string) {
  return rpcConnection(`${TEE_RPC}?token=${encodeURIComponent(token)}`);
}

export async function authenticate(wallet: Wallet): Promise<Session> {
  const { token, expiresAt } = await getAuthToken(TEE_RPC, wallet.publicKey, (message) => wallet.signMessage(message));
  return { token, expiresAt, connection: teeConnection(token) };
}

export function setAddress(host: PublicKey, nonce: bigint) {
  return PublicKey.findProgramAddressSync([Buffer.from("set"), host.toBuffer(), u64(nonce)], PROGRAM)[0];
}

export function tabAddress(set: PublicKey) {
  return PublicKey.findProgramAddressSync([Buffer.from("tab"), set.toBuffer()], PROGRAM)[0];
}

export function tokens(owner: PublicKey) {
  return getAssociatedTokenAddressSync(USDC, owner, true);
}

function u64(value: bigint) {
  const data = Buffer.alloc(8);
  data.writeBigUInt64LE(value);
  return data;
}

function account(pubkey: PublicKey, isWritable = false, isSigner = false): AccountMeta {
  return { pubkey, isWritable, isSigner };
}

function ix(name: keyof typeof tags, keys: AccountMeta[], ...args: Buffer[]) {
  return new TransactionInstruction({ programId: PROGRAM, keys, data: Buffer.concat([Buffer.from(tags[name], "hex"), ...args]) });
}

export function createSet(host: PublicKey, viewer: PublicKey, nonce: bigint) {
  const set = setAddress(host, nonce);
  return ix("create", [
    account(host, true, true), account(set, true), account(tabAddress(set), true),
    account(USDC), account(tokens(set), true), account(TOKEN_PROGRAM_ID),
    account(ASSOCIATED_TOKEN_PROGRAM_ID), account(SystemProgram.programId),
  ], u64(nonce), viewer.toBuffer());
}

export function deposit(viewer: PublicKey, set: PublicKey) {
  return ix("deposit", [
    account(viewer, false, true), account(set), account(tabAddress(set), true), account(USDC),
    account(tokens(viewer), true), account(tokens(set), true), account(TOKEN_PROGRAM_ID),
  ], u64(DEPOSIT));
}

export function delegateSet(set: PublicKey, state: SetState) {
  const delegationAccounts = [set, tabAddress(set)].flatMap((address) => [
    account(delegateBufferPdaFromDelegatedAccountAndOwnerProgram(address, PROGRAM), true),
    account(delegationRecordPdaFromDelegatedAccount(address), true),
    account(delegationMetadataPdaFromDelegatedAccount(address), true),
    account(address, true),
  ]);
  return ix("delegate", [
    account(state.host, true, true), ...delegationAccounts,
    account(PROGRAM), account(DELEGATION_PROGRAM_ID), account(SystemProgram.programId),
  ], u64(state.nonce));
}

function rollupAccounts(authority: PublicKey, set: PublicKey, updatePermission = false) {
  const tab = tabAddress(set);
  return [
    account(authority, true, true), account(set, true), account(tab, true),
    account(permissionPdaFromAccount(set), updatePermission),
    account(permissionPdaFromAccount(tab), updatePermission),
  ];
}

export function lockPrivacy(host: PublicKey, set: PublicKey) {
  return ix("lock", [
    ...rollupAccounts(host, set, true), account(EPHEMERAL_VAULT_ID, true),
    account(MAGIC_PROGRAM_ID), account(PERMISSION_PROGRAM_ID),
  ]);
}

export function spend(viewer: PublicKey, set: PublicKey, kind: ReceiptKind, amount: bigint) {
  return ix(kind === "tip" ? "tip" : "cover", rollupAccounts(viewer, set), u64(amount));
}

export function closeSet(host: PublicKey, set: PublicKey) {
  return ix("close", [
    ...rollupAccounts(host, set), account(MAGIC_PROGRAM_ID), account(MAGIC_CONTEXT_ID, true),
  ]);
}

export function release(set: PublicKey, state: SetState) {
  return ix("release", [
    account(state.host, false, true), account(set, true), account(tabAddress(set), true),
    account(state.viewer), account(USDC), account(tokens(set), true), account(tokens(state.host), true),
    account(tokens(state.viewer), true), account(TOKEN_PROGRAM_ID), account(SYSVAR_INSTRUCTIONS_PUBKEY),
  ]);
}

function checked(info: AccountInfo<Buffer> | null, discriminator: string, size: number) {
  if (!info || info.data.length !== size || info.data.subarray(0, 8).toString("hex") !== discriminator) {
    throw new Error("Greenroom account data is unavailable");
  }
  return info.data;
}

export function decodeSet(info: AccountInfo<Buffer> | null): SetState {
  const data = checked(info, "f555645c8a6870a5", 90);
  return {
    host: new PublicKey(data.subarray(8, 40)), viewer: new PublicKey(data.subarray(40, 72)),
    nonce: data.readBigUInt64LE(72), status: data[80], tipCount: data[81], pot: data.readBigUInt64LE(82),
  };
}

export function decodeTab(info: AccountInfo<Buffer> | null): TabState {
  const data = checked(info, "c2f22835d6a909ac", 140);
  const receiptCount = data[48];
  if (receiptCount > 10) throw new Error("Invalid tab receipt count");
  const receipts = Array.from({ length: receiptCount }, (_, index): Receipt => {
    const cursor = 50 + index * 9;
    const kind = data[cursor];
    if (kind !== 1 && kind !== 2) throw new Error("Invalid tab receipt");
    return { kind: kind === 1 ? "tip" : "arrival", amount: data.readBigUInt64LE(cursor + 1) };
  });
  return { set: new PublicKey(data.subarray(8, 40)), balance: data.readBigUInt64LE(40), covered: data[49] === 1, receipts };
}

export async function readBase(connection: Connection, set: PublicKey) {
  const [setInfo, tabInfo] = await connection.getMultipleAccountsInfo([set, tabAddress(set)]);
  if (!setInfo) return null;
  const delegated = setInfo.owner.equals(DELEGATION_PROGRAM_ID);
  if (!delegated && !setInfo.owner.equals(PROGRAM)) throw new Error("This address is not a Greenroom set");
  const state = decodeSet(setInfo);
  if (!setAddress(state.host, state.nonce).equals(set)) throw new Error("Invalid set address");
  return { state, delegated, funded: Boolean(tabInfo && decodeTab(tabInfo).balance > 0n) };
}

export async function readRoom(connection: Connection, set: PublicKey) {
  const [setInfo, tabInfo] = await connection.getMultipleAccountsInfo([set, tabAddress(set)]);
  if (!setInfo?.owner.equals(PROGRAM) || !tabInfo?.owner.equals(PROGRAM)) {
    throw new Error("Private set is unavailable. Check the wallet and activate the PER.");
  }
  return { state: decodeSet(setInfo), tab: decodeTab(tabInfo) };
}

export async function readPublicReceipts(connection: Connection, set: PublicKey) {
  // The first byte is the receipt count, followed by cover flag and ten amount slots.
  const result = await connection.getAccountInfo(tabAddress(set), {
    dataSlice: { offset: 48, length: 92 },
    commitment: "confirmed",
  });
  return result === null || result.data.every((byte) => byte === 0) ? "empty" : "visible";
}

type TokenBalanceSnapshot = { accountIndex: number; uiTokenAmount: { amount: string } };
type ParsedTransaction = {
  meta: {
    err: unknown;
    preTokenBalances?: TokenBalanceSnapshot[];
    postTokenBalances?: TokenBalanceSnapshot[];
  } | null;
  transaction: {
    message: {
      accountKeys: { pubkey: string }[];
      instructions: { programId: string }[];
    };
  };
};

export async function readParsedTransaction(connection: Connection, signature: string) {
  // web3.js 1.x accepts a version parameter but its result validator rejects v1.
  // Devnet can return v1 for a MagicBlock settlement, so read Solana JSON directly.
  const response = await rpcFetch(connection.rpcEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "getTransaction",
      params: [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 1 }],
    }),
    cache: "no-store",
  });
  if (!response.ok) throw new Error(`Solana transaction lookup returned HTTP ${response.status}`);
  const body = await response.json() as { error?: { message: string }; result: ParsedTransaction | null };
  if (body.error) throw new Error(body.error.message);
  return body.result;
}

export function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export async function until<T>(read: () => Promise<T | undefined>, duration = 60_000, pause = 500) {
  const deadline = Date.now() + duration;
  do {
    const result = await read();
    if (result !== undefined) return result;
    await sleep(pause);
  } while (Date.now() < deadline);
  throw new Error("Timed out waiting for confirmation");
}

export async function awaitSignature(
  connection: Connection, signature: string, lifetime: BlockhashWithExpiryBlockHeight,
) {
  await until(async () => {
    const { value: [status] } = await connection.getSignatureStatuses([signature]);
    if (status?.err) throw new Error(`Transaction ${signature} failed: ${JSON.stringify(status.err)}`);
    if (status?.confirmationStatus === "confirmed" || status?.confirmationStatus === "finalized") return true;
    if (await connection.getBlockHeight() > lifetime.lastValidBlockHeight) {
      throw new Error(`Transaction ${signature} expired`);
    }
  }, 75_000, 250);
}

export async function sendSigned(
  connection: Connection, wallet: Wallet, tx: Transaction | VersionedTransaction,
  lifetime: BlockhashWithExpiryBlockHeight, onSent?: (signature: string) => void,
) {
  const signed = await wallet.signTransaction(tx);
  const start = performance.now();
  const signature = await connection.sendRawTransaction(signed.serialize(), { preflightCommitment: "confirmed" });
  onSent?.(signature);
  await awaitSignature(connection, signature, lifetime);
  return { signature, latencyMs: Math.round(performance.now() - start) };
}

export async function send(
  connection: Connection, wallet: Wallet, instructions: TransactionInstruction[],
  onSent?: (signature: string) => void,
) {
  const lifetime = await connection.getLatestBlockhash();
  const tx = new Transaction({ feePayer: wallet.publicKey, ...lifetime }).add(...instructions);
  return sendSigned(connection, wallet, tx, lifetime, onSent);
}

export function walletFor(signer: Signer, signMessage: Wallet["signMessage"]): Wallet {
  return {
    publicKey: signer.publicKey, signMessage,
    async signTransaction<T extends Transaction | VersionedTransaction>(tx: T) {
      if (tx instanceof Transaction) tx.partialSign(signer);
      else tx.sign([signer]);
      return tx;
    },
  };
}

export function money(units: bigint) {
  return `$${(Number(units) / Number(UNIT)).toFixed(2)}`;
}

export function explorer(signature: string) {
  return `https://explorer.solana.com/tx/${signature}?cluster=devnet`;
}

// Keep endpoint credentials out of UI and proof logs.
export function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  return message.replace(/([?&]token=)[^\s"'&]+/gi, "$1[redacted]");
}
