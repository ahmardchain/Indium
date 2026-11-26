type CapturedProof = {
  verifiedAt: string;
  programId: string;
  set: string;
  tab: string;
  publicReceipts: { whileLive: "empty"; afterClose: "empty" };
  outsider: "unauthorized";
  privateRead: { pot: string; tipCount: number; receiptCount: number; matchesHost: true };
  tipLatenciesMs: number[];
  p50TipCommitMs: number;
  refund: string;
  transactions: Record<string, string> & { deposit: string; delegation: string; payout: string };
};

export type QueuedProof = CapturedProof & { status: "queued"; payout: null };
export type VerifiedProof = CapturedProof & {
  status: "verified";
  payout: string;
  transactions: CapturedProof["transactions"] & { delivery: string };
};
export type Proof = { status: "pending" } | QueuedProof | VerifiedProof;
