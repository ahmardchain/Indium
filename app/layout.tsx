import type { Metadata } from "next";
import "./styles.css";

export const metadata: Metadata = {
  title: "Greenroom — Private show tabs",
  description: "A private tab for live-show tips and cover on Solana devnet.",
};

export default function Layout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
