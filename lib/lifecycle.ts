import { DELEGATION_PROGRAM_ID, GetCommitmentSignature, PERMISSION_PROGRAM_ID, permissionPdaFromAccount } from "@magicblock-labs/ephemeral-rollups-sdk";
import type { Connection, PublicKey } from "@solana/web3.js";
import {
  CLOSED, type Session, type Wallet, closeSet, delegateSet, lockPrivacy, readBase, readParsedTransaction,
  readRoom, send, tabAddress, until,
} from "./chain";

export type RecordSignature = (step: string, signature: string) => void;

export async function privateReady(connection: Connection, set: PublicKey) {
  const accounts = await connection.getMultipleAccountsInfo([
    permissionPdaFromAccount(set), permissionPdaFromAccount(tabAddress(set)),
  ]);
  // The permission program's official EphemeralPermission layout has is_private at byte 34.
  return accounts.every((info) => info?.owner.equals(PERMISSION_PROGRAM_ID) && info.data[34] === 1);
}

export async function activate(
  base: Connection, session: Session, host: Wallet, set: PublicKey, record: RecordSignature,
) {
  const current = await readBase(base, set);
  if (!current?.funded) throw new Error("The viewer must deposit before activating the private set");
  if (!current.delegated) {
    await send(base, host, [delegateSet(set, current.state)], (sig) => record("delegation", sig));
  }
  await until(async () => {
    try {
      await readRoom(session.connection, set);
      return true;
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Private set is unavailable")) return undefined;
      throw error;
    }
  });
  if (!await privateReady(session.connection, set)) {
    await send(session.connection, host, [lockPrivacy(host.publicKey, set)], (sig) => record("permissions", sig));
  }
  if (!await privateReady(session.connection, set)) throw new Error("The private ACLs were not installed");
}

export async function commitClose(
  base: Connection, session: Session, host: Wallet, set: PublicKey, record: RecordSignature,
) {
  const current = await readBase(base, set);
  if (!current) throw new Error("Set not found");
  if (!current.delegated) {
    if (current.state.status !== CLOSED) throw new Error("The set must be active or awaiting payout");
    return current.state;
  }
  const { signature } = await send(session.connection, host, [closeSet(host.publicKey, set)], (sig) => record("close", sig));
  // The SDK resolves the commitment receipt. The restored Solana state is also
  // checked independently before any release.
  const commitment = GetCommitmentSignature(signature, session.connection).catch(() => null);
  const closed = await until(async () => {
    const latest = await readBase(base, set);
    if (latest && !latest.delegated && latest.state.status === CLOSED) return latest.state;
  }, 120_000, 1000);
  const confirmed = await Promise.race([commitment, new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))]);
  if (confirmed) record("undelegation", confirmed);
  else {
    // In a fresh close the only new base-layer mutation to the set is the
    // ownership/state restoration. Match the committed transaction to it.
    const signatures = await base.getSignaturesForAddress(set, { limit: 10 });
    for (const item of signatures) {
      if (item.err) continue;
      const tx = await readParsedTransaction(base, item.signature);
      const programs = tx?.transaction.message.instructions.map((ix) => ix.programId) ?? [];
      if (programs.includes(DELEGATION_PROGRAM_ID.toBase58())) {
        record("undelegation", item.signature);
        break;
      }
    }
  }
  return closed;
}
