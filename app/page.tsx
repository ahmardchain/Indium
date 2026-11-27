import type { Metadata } from "next";
import Link from "next/link";
import capturedProof from "@/docs/proof.json";
import type { Proof } from "@/lib/proof";
import styles from "./landing.module.css";

const title = "Indium · Private show tabs on Solana";
const description = "Private show tabs for live creators on Solana. Viewers tip and pay cover inside a MagicBlock Private Ephemeral Rollup, so individual amounts never touch public chain.";
const GITHUB_URL = "https://github.com/ahmardchain/Indium";
const DEMO_VIDEO_URL: string | null = null; // TODO: Add the published demo video URL.

export const metadata: Metadata = {
  title,
  description,
  openGraph: {
    title,
    description,
    url: "https://indium-opal.vercel.app",
    siteName: "Indium",
    type: "website",
  },
};

const steps = [
  {
    title: "Fund the tab",
    description: "The viewer makes one $10 USDC deposit into the show vault.",
  },
  {
    title: "Pay during the show",
    description: "Cover and $1, $2, or $5 tips update the tab inside the PER (TEE). The host signs a TEE challenge to read receipts. The public overlay sees only event labels.",
  },
  {
    title: "Settle at close",
    description: "The host closes the set. Indium clears the journal, returns unused funds, and settles the aggregate pot through MagicBlock Private Payments to a stealth handle.",
  },
];

const technology = [
  ["Private Ephemeral Rollups", "https://docs.magicblock.gg/pages/private-ephemeral-rollups-pers/introduction/authorization"],
  ["Ephemeral Rollups delegation", "https://docs.magicblock.gg/pages/ephemeral-rollups-ers/introduction/ephemeral-rollup"],
  ["Private Payments", "https://docs.magicblock.gg/pages/ephemeral-spl-token/private-payments"],
  ["Solana devnet", "https://docs.magicblock.gg/pages/ephemeral-rollups-ers/api-reference/rpc/introduction"],
  ["Circle devnet USDC", "https://docs.magicblock.gg/pages/ephemeral-spl-token/api-reference/deposit"],
];

const usdcFormat = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });

function DevnetProof({ proof }: { proof: Proof }) {
  const snapshot = proof.status === "pending" ? null : proof;
  const metrics = [
    ["Public RPC receipts", snapshot?.publicReceipts.whileLive ?? "—"],
    ["Authenticated PER total", snapshot ? `${usdcFormat.format(Number(snapshot.privateRead.pot) / 1_000_000)} USDC` : "—"],
    ["p50 tip commit", snapshot ? `${snapshot.p50TipCommitMs} ms` : "—"],
    ["Confirmed tips", snapshot?.privateRead.tipCount ?? "—"],
  ];
  const transactions = snapshot ? [
    ["Deposit", snapshot.transactions.deposit],
    ["PER delegation", snapshot.transactions.delegation],
    ["Private payout", snapshot.transactions.payout],
    ...(snapshot.status === "verified" ? [["Delivery", snapshot.transactions.delivery]] : []),
  ] : [];

  return (
    <section className={styles.section} aria-labelledby="devnet-proof">
      <div className={styles.sectionHeader}>
        <h2 id="devnet-proof">Live devnet proof</h2>
        <Link href="/proof">Full proof</Link>
      </div>
      <div className={styles.proofPanel}>
        <dl className={styles.metrics}>
          {metrics.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        {snapshot && (
          <ul className={styles.proofLinks} aria-label="Solana Explorer">
            {transactions.map(([label, signature]) => (
              <li key={label}>
                <a href={`https://explorer.solana.com/tx/${signature}?cluster=devnet`}>{label}</a>
              </li>
            ))}
            <li>
              <a href={`https://explorer.solana.com/address/${snapshot.programId}?cluster=devnet`}>Program address</a>
            </li>
          </ul>
        )}
      </div>
    </section>
  );
}

export default function Home() {
  return (
    <div className={styles.landing}>
      <header className={styles.header}>
        <div className={`${styles.container} ${styles.headerInner}`}>
          <Link className={styles.wordmark} href="/">Indium</Link>
          <nav className={styles.navigation} aria-label="Main navigation">
            <a href="#how-it-works">How it works</a>
            <Link href="/proof">Proof</Link>
            <a href={GITHUB_URL}>GitHub</a>
          </nav>
        </div>
      </header>

      <main className={styles.container}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <h1 id="hero-title"><span>Private Payments hide who.</span> <span>Indium hides how much.</span></h1>
          <p>{description}</p>
          <div className={styles.actions}>
            <Link className={`${styles.button} ${styles.primary}`} href="/proof">See the proof</Link>
            <Link className={styles.button} href="/host/new">Start a set</Link>
            {DEMO_VIDEO_URL ? (
              <a className={styles.button} href={DEMO_VIDEO_URL}>Watch demo</a>
            ) : (
              <button className={styles.button} type="button" disabled title="Demo video coming soon">Watch demo</button>
            )}
          </div>
        </section>

        <section className={`${styles.section} ${styles.problem}`} aria-labelledby="problem">
          <h2 id="problem">The problem</h2>
          <p>On public chains, every tip is visible. Fans, rivals, and platforms can see exactly who paid what. MagicBlock Private Payments hide the recipient. The amount still leaks.</p>
        </section>

        <section className={styles.section} id="how-it-works" aria-labelledby="workflow">
          <div className={styles.sectionHeader}>
            <h2 id="workflow">How it works</h2>
          </div>
          <ol className={styles.steps}>
            {steps.map((step, index) => (
              <li key={step.title}>
                <span className={styles.stepNumber} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <h3>{step.title}</h3>
                <p>{step.description}</p>
              </li>
            ))}
          </ol>
        </section>

        <DevnetProof proof={capturedProof as Proof} />

        <section className={`${styles.section} ${styles.technology}`} aria-labelledby="built-with">
          <h2 id="built-with">Built with</h2>
          <ul>
            {technology.map(([label, href]) => <li key={label}><a href={href}>{label}</a></li>)}
          </ul>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.container} ${styles.footerInner}`}>
          <p>Built for MagicBlock Blitz v10 · Entertainment Finance</p>
          <div>
            <a href={GITHUB_URL}>GitHub</a>
            <a href="https://x.com/Ahmardchain">by @Ahmardchain</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
