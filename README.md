# Indium

**Private Payments hide who. Amounts still leak. Indium hides how much.**

Private show tabs for live creators on Solana. Viewers tip and pay cover inside a MagicBlock Private Ephemeral Rollup, so individual amounts never reach the public chain.

[Live site](https://indium-opal.vercel.app) · [Proof](https://indium-opal.vercel.app/proof) · **Demo video** · Coming soon. · [Program on Explorer](https://explorer.solana.com/address/38i7ZC4XLM8CWaaRfyyBjqRojmwQEwodGDQRcJmrCW7W?cluster=devnet)

Built for MagicBlock Blitz v10 · Entertainment Finance

## Headline finding

The same show tab, compared. Private Payments facts are from [MagicBlock's docs](https://docs.magicblock.gg/pages/ephemeral-spl-token/private-payments): they hide the recipient, not the amount. Indium figures are from the recorded run in [`docs/proof.json`](docs/proof.json).

| | MagicBlock Private Payments alone | Indium |
| --- | --- | --- |
| Recipient visible? | No | No. The pot settles through Private Payments to a stealth handle. |
| Individual amounts visible on public RPC? | Yes. The amount still appears on-chain. | No. Public RPC receipts were empty during the set and after close. |
| What the public chain shows | The transfer amount. The recipient is hidden. | The $10 deposit, the $4 refund, and one aggregate payout. Individual tip and cover amounts do not appear. |
| Authenticated host read | There is no private ledger. The amount is already public. | 6 USDC, matching the host. A third wallet was denied. |

**Public RPC returned empty receipts. The authenticated PER returned 6 USDC, matching the host. An outsider was denied.**

| Landing | Proof |
| --- | --- |
| <img src="docs/screens/landing.png" width="640" alt="Indium landing page: Private Payments hide who. Indium hides how much."> | <img src="docs/screens/proof.png" width="640" alt="Indium proof page: public RPC empty receipts, authenticated PER total 6 USDC."> |

Captured from the live site at 1280×800, unedited.

## For judges (2 minutes, no wallet needed)

1. Open the [proof page](https://indium-opal.vercel.app/proof). Click **Read public RPC**. The public panel stays empty. The authenticated panel already shows the captured 6 USDC total from before close.
   This proves that individual tip and cover amounts are not on public Solana, while the host's authorized read matches the dashboard.
2. Open the four Explorer links from that page, or from [Devnet proof](#devnet-proof) below:
   - [Deposit](https://explorer.solana.com/tx/8CAwdK52LtacLXMfMYqBmq6UteXhNrSgp9VrgqiwDHbmuyi4dwUJbW5k6XAdqZqAP1e3wbqXCJuNESLkjqezjq5?cluster=devnet): the $10 USDC deposit is public.
   - [PER delegation](https://explorer.solana.com/tx/JZnQ5g8QP6qEdBD4fwCk5WiJkZfcqbawGroSaDF21wnQkpT1nFPdDvRBAvzh4n3AC9iUGU4cnsASJ4BWaq69g6X?cluster=devnet): the set and tab were delegated to the TEE.
   - [Private payout](https://explorer.solana.com/tx/2iopVcdEWkUpvNXYPj3vjPkdE8PwKZJLb9s5G8PqyG5aw52d94hUxKyLhhLWHdRMKj2rkSvjXTEQzikxG9diLjjQ?cluster=devnet): one aggregate settlement, not a tip or cover line.
   - [Delivery](https://explorer.solana.com/tx/5UriTRb33LiVJivoEQY2KRu8QLMtud8rSJKWWruPDx7MEeVFyRJiMeEwNkChx91b493cPmmuNC27MfxunnQV9tWj?cluster=devnet): the 5.994 USDC credit after the privacy fee.
   There are no public per-tip transactions. This proves that what leaves the vault is a deposit, a refund, and one pot.
3. Optional, if you have Phantom and Circle devnet USDC: start a set at [/host/new](https://indium-opal.vercel.app/host/new), deposit, tip, and close. This proves the live product matches the recorded run.

## Built on MagicBlock

Every row was checked against the repo. Unused MagicBlock products are not listed.

| Feature | Where in the code | Why |
| --- | --- | --- |
| PER authorization and TEE challenge signing | `lib/chain.ts` (`getAuthToken`, `authenticate`); used from `app/proof/proof-panel.tsx` and `app/components/show.tsx` | The host and viewer sign a TEE challenge. The resulting token is the only way to read the private tab. |
| Private permissions (`is_private`, member ACLs) | `programs/greenroom/src/lib.rs` (`lock_privacy`); `lib/lifecycle.ts` (`lockPrivacy`, `privateReady`) | Only the host and viewer are members. An outsider cannot read the journal. |
| Ephemeral Rollups delegation | `programs/greenroom/src/lib.rs` (`delegate_set`, `#[delegate]`); `lib/chain.ts` (`delegateSet`); `lib/lifecycle.ts` (`activate`) | After the deposit, the set and tab move into the TEE. |
| Commit and undelegation | `programs/greenroom/src/lib.rs` (`close_set`, `#[commit]`, `commit_and_undelegate`); `lib/lifecycle.ts` (`commitClose`, `GetCommitmentSignature`) | Close clears the receipt journal, commits the totals, and returns the accounts to Solana. |
| Private Payments stealth handle and settlement | `lib/payments.ts` (`setupStealthPool`, `settle`, `visibility: "private"`); `programs/greenroom/src/lib.rs` (`release`) | The aggregate pot is paid to a stealth handle. `release` requires that private shuttle in the same transaction. |
| Private Payments transfer-queue crank | `lib/payments.ts` (`preparePayoutQueue`) | The payout queue is prepared on the TEE before settlement. |
| Devnet TEE endpoint | `lib/chain.ts` (`TEE_RPC`, `VALIDATOR`) | Private reads and PER instructions go to `https://devnet-tee.magicblock.app`. |
| Rust SDK and Anchor macros | `programs/greenroom/src/lib.rs` (`#[ephemeral]`, `#[delegate]`, `#[commit]`); `programs/greenroom/Cargo.toml` (`ephemeral-rollups-sdk` 0.16.2); `package.json` (`@magicblock-labs/ephemeral-rollups-sdk` 0.14.3) | The program and the client use MagicBlock's official SDKs. |

See also [PER authorization](https://docs.magicblock.gg/pages/private-ephemeral-rollups-pers/introduction/authorization), [Ephemeral Rollups delegation](https://docs.magicblock.gg/pages/ephemeral-rollups-ers/introduction/ephemeral-rollup), [Private Payments](https://docs.magicblock.gg/pages/ephemeral-spl-token/private-payments), the [Solana devnet RPC](https://docs.magicblock.gg/pages/ephemeral-rollups-ers/api-reference/rpc/introduction), and [Circle devnet USDC](https://docs.magicblock.gg/pages/ephemeral-spl-token/api-reference/deposit).

## Devnet proof

The figures below are taken from [`docs/proof.json`](docs/proof.json). They are not estimates.

| Check | Result |
| --- | --- |
| Public RPC receipts, live and after close | Empty |
| Authenticated PER total | 6 USDC, matches the host (3 receipts, 2 tips) |
| Outsider read | Unauthorized |
| p50 tip commit | 475 ms (2 confirmed tips: 458 ms, 492 ms) |
| Viewer refund | 4 USDC |
| Recipient credit after the privacy fee | 5.994 USDC |

Explorer: [Deposit](https://explorer.solana.com/tx/8CAwdK52LtacLXMfMYqBmq6UteXhNrSgp9VrgqiwDHbmuyi4dwUJbW5k6XAdqZqAP1e3wbqXCJuNESLkjqezjq5?cluster=devnet) · [PER delegation](https://explorer.solana.com/tx/JZnQ5g8QP6qEdBD4fwCk5WiJkZfcqbawGroSaDF21wnQkpT1nFPdDvRBAvzh4n3AC9iUGU4cnsASJ4BWaq69g6X?cluster=devnet) · [Private payout](https://explorer.solana.com/tx/2iopVcdEWkUpvNXYPj3vjPkdE8PwKZJLb9s5G8PqyG5aw52d94hUxKyLhhLWHdRMKj2rkSvjXTEQzikxG9diLjjQ?cluster=devnet) · [Delivery](https://explorer.solana.com/tx/5UriTRb33LiVJivoEQY2KRu8QLMtud8rSJKWWruPDx7MEeVFyRJiMeEwNkChx91b493cPmmuNC27MfxunnQV9tWj?cluster=devnet)

Program ID `38i7ZC4XLM8CWaaRfyyBjqRojmwQEwodGDQRcJmrCW7W`. Set `H1ki7NzgdJbSM8unx8w2vtCSJYDiwhCLvdn1juchm94s`.

## Why it matters

Live creators take tips and cover charges in public. On a transparent chain, fans, rivals, and platforms can see exactly who paid what. MagicBlock Private Payments hide the recipient, but the amount still appears on-chain. Indium keeps those individual amounts inside the PER and publishes only the deposit, the refund, and one aggregate payout.

## How it works

1. The host opens a set for one viewer. The viewer funds the show vault with a single $10 Circle devnet USDC deposit on Solana. The host then delegates the set and the tab to the devnet TEE and installs private permissions for the two wallets.
2. The viewer pays $3 cover and chooses $1, $2, or $5 tips. Each spend updates the tab and the running pot inside the PER. The host reads receipts after signing a TEE challenge. The public overlay receives event labels only, never amounts.
3. The host closes the set. Indium clears the receipt journal before committing and undelegation. The settlement transaction refunds the unused balance and queues the aggregate pot through MagicBlock Private Payments to a stealth handle.

```mermaid
sequenceDiagram
    participant Viewer
    participant Host
    participant Solana
    participant PER as PER / TEE
    participant Payments as Private Payments

    Viewer->>Solana: Deposit 10 USDC
    Host->>Solana: Delegate set and tab
    Host->>PER: Install private permissions
    Viewer->>PER: Pay cover and tips
    Host->>PER: Sign a TEE challenge and read receipts
    Note over Solana: Public RPC returns empty receipts
    Host->>PER: Close, clear the journal, undelegate
    Host->>Solana: Refund unused balance
    Host->>Payments: Send the aggregate pot to a stealth handle
    Payments->>Solana: Credit the recipient after the privacy fee
```

## Routes

| Route | What it is |
| --- | --- |
| [`/`](https://indium-opal.vercel.app) | Landing page and recorded proof summary |
| [`/host/new`](https://indium-opal.vercel.app/host/new) | Create a set, then the host dashboard at `/host/[id]` |
| `/set/[id]` | Viewer tab: deposit, cover, and tips |
| `/overlay/[id]` | Public stream overlay (event labels only) |
| [`/proof`](https://indium-opal.vercel.app/proof) | Recorded proof, plus live public and authenticated reads via `?set=[id]` |

## Run locally

Requires Node.js 22+, npm, two devnet-funded wallets, Circle devnet USDC, and Phantom for the browser flow. The host needs an initialized MagicBlock stealth handle to pay out from the dashboard.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000/host/new](http://localhost:3000/host/new). Create a set for the viewer's wallet and share the `/set/[id]` link. After the deposit, click **Open private tab** on the host dashboard and let the viewer unlock their tab. Open `/overlay/[id]` as a browser source and `/proof?set=[id]` for live reads. Use **Close and pay out** on the host dashboard to settle.

## Replay the devnet demo

Create or import separate host, viewer, and stealth recipient keypairs in `.keys/`, or point `INDIUM_HOST_KEYPAIR`, `INDIUM_VIEWER_KEYPAIR`, and `INDIUM_RECIPIENT_KEYPAIR` at existing files. Fund the host and viewer with devnet SOL and the viewer with at least 10 Circle devnet USDC. The replay initializes a unique stealth handle for the recipient and waits for actual recipient credit. `INDIUM_LOCAL_URL=http://127.0.0.1:3000` also checks the local overlay feed. The matching `GREENROOM_` variables still work as fallbacks when the `INDIUM_` variables are unset. The deployed on-chain program is named `greenroom`.

```sh
mkdir -p .keys
solana-keygen new -o .keys/host.json
solana-keygen new -o .keys/viewer.json
solana-keygen new -o .keys/recipient.json
npm run demo
npm run check
npm run build
```

The program uses Anchor 0.32 and MagicBlock's Rust SDK. Build the SBF binary with `cargo build-sbf --tools-version v1.58 --sbf-out-dir target/deploy`. A new deployment under a different program keypair requires updating the IDs in `Anchor.toml`, `programs/greenroom/src/lib.rs`, and `lib/chain.ts`. Run the demo against the deployed ID.

If a replay pauses after confirmed delegation and before the first spend, run it with the same three keypairs and set `INDIUM_DEMO_RESUME` to a local JSON file containing the printed `set` and a `transactions` map with `stealthSetup`, `stealthUpdate`, `create`, `deposit`, and `delegation`.

## Project structure

```
app/                         Landing, host, set, overlay, proof, overlay API
lib/chain.ts                 Solana and PER client
lib/lifecycle.ts             Delegation, privacy lock, and close
lib/payments.ts              Stealth handle and Private Payments settlement
lib/proof.ts                 Proof types
programs/greenroom/src/lib.rs  On-chain program (deployed as greenroom)
scripts/demo.ts              npm run demo
scripts/dev.mjs              npm run dev
docs/proof.json              Recorded devnet proof
docs/screens/                Landing and proof screenshots
.env.example                 INDIUM_ environment variables
```

## Limitations

- One viewer and one $10 deposit per set. The host activates and closes the tab. The recorded run used two tips and one cover payment, so the 475 ms p50 is from a sample of two.
- The $10 deposit, aggregate settlement, and refund are visible on Solana. Their amounts and event timing can permit inference in a small set. Anyone can count events that the overlay displays. The overlay relay runs in the local app process and caches event labels in memory while the set is open.
- The proof archive records the authorized aggregate from before close. Individual receipts are cleared on close. The app relies on MagicBlock's TEE access control and uses self-paid settlement with the documented 0.1% privacy fee.
- The recorded run resumed after RPC rate limiting interrupted it at confirmed delegation.

Released under the MIT License. Copyright (c) 2026 Ahmad Aminu.
