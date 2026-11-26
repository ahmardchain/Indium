import Link from "next/link";
import type { ReactNode } from "react";

export function Frame({ children, id }: { children: ReactNode; id?: string }) {
  return <>
    <header className="site-header">
      <Link href="/proof" className="wordmark"><span className="mark" aria-hidden="true" />Greenroom</Link>
      <nav aria-label="Greenroom">
        {id && <Link href={`/set/${id}`}>Viewer tab</Link>}
        {id && <Link href={`/host/${id}`}>Host</Link>}
        {id && <Link href={`/overlay/${id}`}>Overlay</Link>}
        <Link href={id ? `/proof?set=${id}` : "/proof"}>Proof</Link>
        <Link href="/host/new">Create a set</Link>
      </nav>
      <span className="network">Solana devnet</span>
    </header>
    <main className="shell">{children}</main>
  </>;
}

export function Heading({ label, title, children }: { label: string; title: string; children?: ReactNode }) {
  return <section className="hero">
    <p className="eyebrow">{label}</p>
    <h1>{title}</h1>
    {children && <p className="intro">{children}</p>}
  </section>;
}

export function Notice({ error, status }: { error: string; status: string }) {
  if (error) return <p className="notice error" role="alert">{error}</p>;
  if (status) return <p className="notice" role="status">{status}</p>;
  return null;
}
