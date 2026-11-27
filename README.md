# Indium

**Private Payments hide who. Amounts still leak. Indium hides how much.**

Built for MagicBlock Blitz v10 · Entertainment Finance · Solana devnet. Indium uses MagicBlock **Private Ephemeral Rollups (PERs)**, **Ephemeral Rollups** account delegation, and **Private Payments** for settlement. Individual tips and cover charges stay inside the TEE. [MagicBlock PER authorization](https://docs.magicblock.gg/pages/private-ephemeral-rollups-pers/introduction/authorization) · [MagicBlock Private Payments](https://docs.magicblock.gg/pages/ephemeral-spl-token/private-payments)

[Live site](https://indium-opal.vercel.app)

**Demo video** · Coming soon. <!-- TODO: Add the published demo video URL. -->

## Devnet proof

<!-- proof:start -->
**475 ms p50** from 2 confirmed PER tips (458 ms and 492 ms). Public Solana returned empty receipt data during the set and after close. The authenticated PER returned **6 USDC** and denied a third wallet.

The viewer received **4 USDC** back and the stealth recipient received **5.994 USDC** after the privacy fee.

[Deposit](https://explorer.solana.com/tx/8CAwdK52LtacLXMfMYqBmq6UteXhNrSgp9VrgqiwDHbmuyi4dwUJbW5k6XAdqZqAP1e3wbqXCJuNESLkjqezjq5?cluster=devnet) · [PER delegation](https://explorer.solana.com/tx/JZnQ5g8QP6qEdBD4fwCk5WiJkZfcqbawGroSaDF21wnQkpT1nFPdDvRBAvzh4n3AC9iUGU4cnsASJ4BWaq69g6X?cluster=devnet) · [Private payout](https://explorer.solana.com/tx/2iopVcdEWkUpvNXYPj3vjPkdE8PwKZJLb9s5G8PqyG5aw52d94hUxKyLhhLWHdRMKj2rkSvjXTEQzikxG9diLjjQ?cluster=devnet) · [Delivery](https://explorer.solana.com/tx/5UriTRb33LiVJivoEQY2KRu8QLMtud8rSJKWWruPDx7MEeVFyRJiMeEwNkChx91b493cPmmuNC27MfxunnQV9tWj?cluster=devnet) · [Full proof](docs/proof.json)
<!-- proof:end -->

Program ID `38i7ZC4XLM8CWaaRfyyBjqRojmwQEwodGDQRcJmrCW7W` · [Solana Explorer](https://explorer.solana.com/address/38i7ZC4XLM8CWaaRfyyBjqRojmwQEwodGDQRcJmrCW7W?cluster=devnet)

## How it works

1. The host opens a set for one viewer, who funds the show vault with one public $10 Circle devnet USDC deposit. The host delegates the set and the tab to the devnet TEE and installs private permissions for the two wallets.
2. The viewer pays $3 cover and picks $1, $2, or $5 tips. Each spend updates the tab and the running total inside the PER. The host reads the receipts after signing a TEE challenge. The overlay receives event labels.
3. The host closes the set. Indium clears the journal before committing and undelegating. The settlement transaction refunds the balance and queues the aggregate pot through MagicBlock Private Payments to a stealth handle.

See [Ephemeral Rollups delegation](https://docs.magicblock.gg/pages/ephemeral-rollups-ers/introduction/ephemeral-rollup), the [Solana devnet RPC](https://docs.magicblock.gg/pages/ephemeral-rollups-ers/api-reference/rpc/introduction), and the [Circle devnet USDC mint](https://docs.magicblock.gg/pages/ephemeral-spl-token/api-reference/deposit).

## Set up and run locally

Requires Node.js 22+, npm, two devnet-funded wallets, Circle devnet USDC, and Phantom for the browser flow. The host needs an initialized MagicBlock stealth handle for a payout through the dashboard.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000/host/new](http://localhost:3000/host/new). Create a set for the viewer’s wallet and share the generated `/set/[id]` link. After the deposit, click **Open private tab** on the host dashboard and let the viewer unlock their tab. Open `/overlay/[id]` as a browser source and `/proof?set=[id]` for live reads. Use **Close and pay out** on the host dashboard to settle. For a finished run, `/proof` shows the captured authenticated read from before close and offers a fresh public RPC read.

## Replay the devnet demo

Create or import separate host, viewer, and stealth recipient keypairs in `.keys/` or point `INDIUM_HOST_KEYPAIR`, `INDIUM_VIEWER_KEYPAIR`, and `INDIUM_RECIPIENT_KEYPAIR` at existing files. Fund the host and viewer with devnet SOL and the viewer with at least 10 Circle devnet USDC. The replay initializes a unique stealth handle for the recipient and waits for actual recipient credit. `INDIUM_LOCAL_URL=http://127.0.0.1:3000` also checks the local overlay feed.

```sh
mkdir -p .keys
solana-keygen new -o .keys/host.json
solana-keygen new -o .keys/viewer.json
solana-keygen new -o .keys/recipient.json
npm run demo
npm run check
npm run build
```

Indium uses the deployed `greenroom` program and its existing devnet accounts. The program uses Anchor 0.32 and MagicBlock’s Rust SDK. Build the SBF binary with `cargo build-sbf --tools-version v1.58 --sbf-out-dir target/deploy`. A new deployment under a different program keypair requires updating the IDs in `Anchor.toml`, `programs/greenroom/src/lib.rs`, and `lib/chain.ts`. Run the demo against the deployed ID.

If a replay pauses after confirmed delegation and before the first spend, run it with the same three keypairs and set `INDIUM_DEMO_RESUME` to a local JSON file containing the printed `set` and a `transactions` map with `stealthSetup`, `stealthUpdate`, `create`, `deposit`, and `delegation`.

The matching `GREENROOM_` variables still work as fallbacks when the `INDIUM_` variables are unset.

## Limitations

- One viewer and one $10 deposit per set. The host activates and closes the tab. The demo uses two tips and one cover payment.
- The $10 deposit, aggregate settlement, and refund are visible on Solana. Their amounts and event timing can permit inference in a small set. Anyone can count events that the overlay displays. The overlay relay runs in the local app process and caches event labels in memory while the set is open.
- The proof archive records the authorized aggregate from before close. Individual receipts are cleared on close. The app relies on MagicBlock’s TEE access control and uses self-paid settlement with the documented 0.1% privacy fee.
- The recorded run resumed after RPC rate limiting interrupted it at confirmed delegation.
