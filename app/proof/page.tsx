import proof from "@/docs/proof.json";
import type { Proof } from "@/lib/proof";
import { ProofPanel } from "./proof-panel";

export default async function Page({ searchParams }: { searchParams: Promise<{ set?: string }> }) {
  const { set } = await searchParams;
  return <ProofPanel key={set ?? "recorded"} proof={proof as Proof} requestedSet={set} />;
}
