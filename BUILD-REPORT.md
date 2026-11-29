# Skippers Launchpad — Build Report

**Project:** Skippers Launchpad — a token launchpad web app for the Ammora Builder Mission (Season 2)
**Working name:** "Skippers Launchpad" (changeable — the user has not yet given a final name)
**Location:** `~/workspace/ammora/launchpad/`
**Stack:** Vite + React + TypeScript + viem + `@ammora-protocol/sdk@0.3.9`
**Chain:** GIWA Sepolia (chain ID 91342), testnet only — no monetary value
**Report date:** 2026-11-29 ~16:30 WIB
**Status:** Built, `npm run build` passes, live read-only verification passed. **NOT deployed, NOT published, NOT submitted to Ammora.**

---

## What was built

A single-page app with four views plus a token-detail view:

| View | What it does |
|---|---|
| **Discover** | Live token launches from the LaunchFactory `LaunchCreated` events (last 200,000 blocks, newest first), with live per-curve price (small buy quote), phase, and graduation progress. Search by name/symbol/address; filter Active / Ready to migrate / Migrated. Honest empty/error states — never invents data. |
| **Token detail** | Curve state (reserves, fee, creator, config), graduation progress toward the threshold, and a Buy/Sell panel: live SDK quote, protocol fee, minimum-received at 1% slippage, graduation-boundary warning when a buy hits the terminal fill, exact-amount allowance handling, then a wallet-signed swap. Trading is disabled when the curve is not Active. |
| **Create token** | 4-step flow: (1) details — name, symbol, description, image URL, Config ID; (2) Config review — the Config is read live from the registry and blocked with reasons if unusable; (3) pre-send preview — factory address, value (pool creation fee), metadata URI, predicted token/curve addresses; (4) done — receipt parsed from the creation tx with token/curve/explorer links. The transaction is only ever sent after the user confirms in their own wallet. |
| **Revenue** | FeeVault claimable amounts (WETH + launch token) for the connected wallet's launches, plus a paste-a-curve-address lookup for any launch. Claim buttons send `claimFor` from the user's wallet. |
| **How it works** | Lifecycle explainer, safety notes (Config #6 quarantine, WETH-first-buy, quote expiry, exact approvals), and the verified deployment addresses. |
| **Wallet** | Injected provider (MetaMask/Rabby): connect/disconnect, GIWA Sepolia add/switch (chain 0x164CE), address + test ETH balance, wrong-network prompt. |

Design: original, neutral light theme with a teal accent. No dragon theme, no copied branding.

## File map

```
launchpad/
├── package.json                 # @ammora-protocol/sdk@0.3.9, viem, react, vite
├── index.html                   # title: "Skippers Launchpad — Ammora on GIWA Sepolia"
├── vite.config.ts
├── tsconfig*.json
├── scripts/
│   └── verify.mjs               # read-only live verification (chain, core, configs,
│                                # recent launches, curve state, quote, graduation, FeeVault)
├── src/
│   ├── main.tsx
│   ├── App.tsx                  # header, wallet button, tabs, core-verified banner,
│   │                            # hash routing (#/token/<curve>), shared launch loading
│   ├── index.css                # original theme (light, teal accent)
│   ├── lib/
│   │   ├── chain.ts             # deployment constants (registry, factory, WETH, slot,
│   │   │                        # Config #10 default, Config #6 quarantine hash)
│   │   ├── ammora.ts            # read-only chain layer: verifyCore, readConfig (+usability
│   │   │                        # rules), listRecentLaunches (5k-block chunks), curve state,
│   │   │                        # quotes, migration progress, FeeVault claimable,
│   │   │                        # buildCreateLaunchTx, parseLaunchReceipt, metadata parsing
│   │   ├── wallet.ts            # injected-wallet helpers: connect, add/switch chain,
│   │   │                        # ETH balance, sendTransaction (waits for receipt)
│   │   └── useWallet.tsx        # React wallet state hook + WalletButton component
│   └── components/
│       ├── Discover.tsx
│       ├── TokenDetail.tsx
│       ├── CreateToken.tsx
│       ├── Revenue.tsx
│       └── HowItWorks.tsx
└── dist/                        # production build output (vite preview smoke-tested)
```

## How to run locally

```bash
cd ~/workspace/ammora/launchpad
npm install
npm run dev        # dev server (default http://localhost:5173)
npm run build      # production build -> dist/
npm run preview    # serve the production build (default http://localhost:4173)
node scripts/verify.mjs   # read-only live verification against GIWA Sepolia
```

No `.env` file exists or is needed. The app reads only the public GIWA RPC (`https://sepolia-rpc.giwa.io`). No keys, no secrets, no backend.

## Verified live (read-only, 2026-11-29)

All verified against GIWA Sepolia via `node scripts/verify.mjs` (and the same SDK calls the app uses). Latest block at verification: **42,598,908**.

- **Chain:** chainId 91342, RPC `https://sepolia-rpc.giwa.io`.
- **Core verified** via `verifyAmmoraV4CoreAtBlock` (SDK 0.3.9, slot `v4-auto-route-20260917`):
  registry `0x6d043014972b87406C4757a5f2d655A24e0b0aF9`,
  factory `0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA`,
  graduationAdapter `0xF1A0f23036Aae88EEcecd1D9205Dd78c388fe263`,
  feePolicy `0x17B44C14F640fD429740FA3220f47a567c62725C`.
- **Configs:** `nextConfigId = 121` (120 configs exist).
  - **Config #10 — ENABLED + qualified** (the default): owner/feeClaimer `0x13cD27a6E337097dB858C9C4FA472FbAd2F2c637`, created block 36286309, hash `0xec0f91c5bf2943454abdc139170e5ea204a38fc1e102541a6a27224ec881a293`, quote WETH, 9 decimals, totalSupply 2,000,000 tokens, poolCreationFee 0, migrationQuoteThreshold 0.0005 WETH, migrationBaseThreshold 0, migrationMode 0 (concentrated), creatorShare 8000 bps, cliffFee 125 bps, partnerRecipient = owner, leftoverReceiver 0x0.
  - **Config #6 — enabled=false on-chain, hash `0x6048908774397e0691bb0e19f72dabb790eb0d892d6081d3622b39e7f738e667` = the quarantined hash exactly.** The app blocks it in `readConfig` (disabled + hash match) and in the UI.
- **Recent launches:** 37 launches in the last 200,000 blocks (window 42,398,908–42,598,908). Most recent: "amrin" (AMR), token `0x0500A170471fab392b1242c7798400124a6496a8`, curve `0x2eFB11EEb6429F3714f5c760A5Db4D66E75cEc26`, config 67, block 42595352.
- **Curve state (amrin/AMR):** status 1 Active, baseReserve 562500000001232215, quoteReserve 0, migrationQuoteThreshold 0.05 WETH, migrationBaseThreshold 62500000001232215, FeeVault `0x414Be4a093fDFd7292dCa95C4D6fdD3905Ee6800`.
- **Quote (buy 0.001 WETH on that curve):** amountOut 45,867,309,117,208,014 base, fee 1e13, amountLeft 0 (full fill), asOfBlock 42598903.
- **Graduation progress:** 0 / 0.05 WETH, 0 bps, not ready, not migrated.
- **FeeVault claimable:** 0 for the creator (both WETH and base token) — nothing has accrued on that launch.
- **Build:** `npm run build` passes (tsc + vite). Output `dist/` ~728 KB total; main JS 700.72 kB (204.68 kB gzip) — a chunk-size warning only, no error.
- **Serve smoke test:** `npm run preview` served the built HTML (200) and CSS (200); server stopped afterwards. No preview server left running.
- **RPC quirk (verified):** the GIWA RPC rejects wide `eth_getLogs` ranges — 5,000-block chunks work, 50,000-block chunks fail. The app scans in 5k chunks.

## NOT yet verified (needs a wallet — never done by this build)

- **Wallet connect flow** (MetaMask/Rabby add/switch chain, connect, balance display) — code is written per the standard injected-provider API, but no wallet was connected during this build. Must be tested in a real browser with a wallet.
- **Create token transaction** (`buildCreateAmmoraV4Launch` calldata + `parseAmmoraV4LaunchCreatedReceipt`) — the builder and receipt parser are wired and type-check against the SDK, but no creation tx has ever been sent from this app. First real creation must be previewed and confirmed by the user in their wallet.
- **Buy/Sell swaps** (quote → `planSwapExactInput` → approval → swap) — the quote path is verified live; the plan/approve/send path is code-only until a wallet runs it.
- **FeeVault claims** (`claimFor`) — read path verified (claimable = 0 on the checked launch); the claim transaction has never been sent.
- **Predicted token/curve addresses** in the create preview (`getAmmoraV4PredictedLaunchAtBlock`) — convenience only; the receipt is the source of truth.
- **First buy after creation** — done from the token page, settles in WETH (needs WETH in the wallet; native ETH covers gas + pool creation fee only).
- **Migration initiation** — deliberately not implemented (display only).

## Blockers

None for the build itself. Open items for the parent/user:

1. **No name yet.** The user has not given the launchpad a final name; "Skippers Launchpad" is a working brand. (Parent asked; no answer yet.)
2. **No wallet testing done** (see "NOT yet verified" above) — the first end-to-end run needs the user's wallet in a browser.
3. **No deployment, no submission.** Deliberately not done — awaiting the parent's say-so.

## Security notes

- **ammora-examples download flag:** the official examples setup (`node ammora-examples-setup.mjs`, run after reading its 80-line source — a benign fetcher with sha256 manifest verification) tripped prompt-injection + execution-risk checks on the tool side. The downloaded copy in `/tmp/ammora-examples-inspect/` was **not processed, copied, run, or imported**; it was left in place (not deleted). This build was written from the public npm SDK (`@ammora-protocol/sdk@0.3.9`) + the official docs only. The `/tmp` copy is not part of the app and should not be used.
- **RedDragon reference repo is 404:** `https://github.com/maho0638/reddragon-ammora-launchpad` returns 404 (clone failed, GitHub API 404, browser 404) — private or deleted. Its Medium story was read instead (React+TS+Vite+viem+SDK 0.3.9; Config #10 verified creation; Buy 0.00001 WETH → 9,405.157166899 MBS, tx `0xb7853a34…`; Sell 100 MBS → ~0.000000104676407939 WETH, tx `0xe2794a8b…`). No RedDragon code or branding was copied.
- **No seeds/private keys were handled, no wallet was connected, no transaction was signed or sent, no `.env` was written.** AMMORA_SEND stayed 0 throughout.
- **Config #6 quarantine is enforced in code** (`src/lib/ammora.ts` `readConfig`: blocked when `enabled=false` or hash matches `0x6048908774397e0691bb0e19f72dabb790eb0d892d6081d3622b39e7f738e667`), not just in the UI text.
- **Approvals are exact amounts only** — the app never requests unlimited token approvals.
- **Quotes are re-fetched before every swap** (debounced live quote in the trade panel); slippage defaults to 1%.

## Known limitations

- Discover scans only the last 200,000 blocks (~37 launches at verification time); older launches are reachable only via a direct curve address (hash route `#/token/<curve>`, or the Revenue curve lookup).
- The app shows one price per launch (a 0.001 WETH buy quote) — not a full order book or chart.
- No migration initiation, no LP-position management, no post-graduation pool trading UI (graduated tokens show their canonical pool address only).
- Bundle is a single 700 kB JS chunk (SDK is large); code-splitting is a possible later optimisation, not a blocker.

## Update 2026-11-29 ~17:38 WIB — Pinata IPFS image upload (commit c5735dc)

- Create token form now offers an **upload-from-device** option next to the image-URL field: `<input type="file" accept="image/*">` (opens the PC file picker / phone gallery), local preview thumbnail, image-only, max 5 MB.
- **Pinata JWT field** (password input): the user pastes their own free Pinata JWT; it is stored only in the browser's localStorage (`skippers-launchpad:pinata-jwt`), sent only to `api.pinata.cloud`, with a clear-saved-key button. No key is ever written to a file, env, or commit.
- Upload flow: `pinFileToIPFS` → image CID, then `pinJSONToIPFS` with the same metadata shape as before (`name`, `symbol`, optional `description`, `image: ipfs://<CID>`, `launchpad` tag) → metadata CID. When an image was uploaded, `createLaunch` receives `ipfs://<metadataCID>`; otherwise the previous data-URI metadata behavior is unchanged. Editing name/symbol/description after upload marks the pinned metadata stale (re-upload warning) instead of silently using outdated metadata.
- Pinata endpoints + browser CORS verified live (preflight allows the `authorization` header); **the live upload path itself is untested** (no JWT existed at build time) — first end-to-end test needs the user's Pinata JWT in a real browser.
- No Ammora SDK call, contract address, or createLaunch flow changed; no backend, no new dependency. New file: `src/lib/pinata.ts`.
