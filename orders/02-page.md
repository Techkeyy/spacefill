# Builder order 02 — Spacefill page (Rescue + status)

**Authoritative status:** contracts built and tested (31/31, fork test lands a real stranger withdrawal). NOT deployed yet; addresses arrive later. This pass builds the user-facing page against the chain directly. There is no backend and there must not be one.

**Read first:** `../director.md` (product, claims, scope), `contracts/src/SpacefillDesk.sol`, `contracts/src/SpacefillReactive.sol`, and the design skill `C:\Users\HomePC\Desktop\skill\design-skill\SKILL.md` (follow it: product-specific identity, one primary action per state, real loading/empty/error/success states, responsive, accessible, no long dashes in copy).

## Who uses it, and the one job
Someone who withdrew from Base (Sepolia for now) to Ethereum through the official bridge and wants their money to land without coming back. Or anyone rescuing a stranger's stuck withdrawal. Primary action: **paste a withdrawal → see its true status → press Rescue if needed → watch it land.**

## Stack
`web/` folder. Vite + React + TypeScript + viem (latest stable versions as of Dec 2026; check npm). No UI kit required; plain CSS is fine. pnpm. Static build deployable to Vercel. All addresses and RPCs in `web/src/config.ts` (desk and reactive addresses + desk deploy block as clearly named constants that I fill after deploy; until then the app must show a clear "not deployed yet" state, not crash).

Chains: Sepolia 11155111 (RPC `https://ethereum-sepolia-rpc.publicnode.com`, fallback `https://sepolia.gateway.tenderly.co`), Base Sepolia 84532 (`https://sepolia.base.org`, fallback `https://base-sepolia-rpc.publicnode.com`), Lasna 5318007 (`https://lasna-rpc.rnk.dev/`). Verify CORS from the browser for each; use viem `fallback` transports.
Explorers: `https://sepolia.etherscan.io`, `https://sepolia.basescan.org` (or base-sepolia.blockscout.com), `https://lasna.reactscan.net`.
Facts (portal, messenger, events, hash formula, ABIs) are in `orders/01-contracts.md`. Portal extra view: `provenWithdrawals(bytes32 hash, address submitter) returns (address disputeGameProxy, uint64 timestamp)`; game views `createdAt() uint64`, `status() uint8` (0 in progress, 1 challenger wins, 2 defender wins), `resolvedAt() uint64`.

## Input
One field accepting either:
- a **Base Sepolia withdrawal tx hash** → `getTransactionReceipt` on Base Sepolia, find the `MessagePassed` log from `0x4200…0016`, decode the tuple; or
- a **Sepolia prove tx hash** → decode `proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])` calldata.
Detect which by trying both. Put the hash in the URL (`?w=0x…`) so links are shareable and refresh-safe. Clear errors for "not a withdrawal", "wrong network", "not found".

## Status (all read live from chain, never invented)
Show a vertical journey with truthful states:
1. **Started on Base** (block, amount, recipient; for messenger relays decode the inner `relayMessage` → `finalizeBridgeETH(from,to,amount,extraData)` or `finalizeBridgeERC20(localToken, remoteToken, from, to, amount, extraData)` to show the real recipient and amount; if undecodable show "bridge message").
2. **Proven on Ethereum** (`numProofSubmitters`, latest submitter, `provenWithdrawals` timestamp) or "Not proven yet: proving is the one step you still do yourself" with a link to the official Base bridge docs/superbridge.
3. **Bridge safety window**: `checkWithdrawal(hash, prover)` via eth_call. OK → "Ready to finish". Revert → "Not ready yet". Estimate the ready time as `game.createdAt + 120 hours` and label it an estimate ("Base Sepolia checkpoints currently settle about 5 days after they are posted").
4. **Spacefill** (Lasna `getJob(hash)` on the reactive contract): Not tracked / Tracking / Scheduled for <time> / Attempts N / Gave up. Plus Desk `inScope(tuple)`: if false, explain plainly why Spacefill skips it (only bridge messages and plain ETH to ordinary wallets are finished automatically, because finishing other kinds at the wrong moment can lose them).
5. **Landed**: `finalizedWithdrawals(hash)`; find the `WithdrawalFinalized` log for the hash on the portal and the Desk `Landed` log if any, link the tx, say whether Spacefill or someone else finished it.
Poll every ~15 s while not landed. Never show success before `finalizedWithdrawals` is true.

## Rescue
Visible only when proven, not finalized, in scope, and the reactive job is not already scheduled/closed. Injected wallet (EIP-1193, viem `createWalletClient(custom(window.ethereum))`), switch/add Sepolia, call `desk.adopt(tuple)`. Explicit boundary copy: before ("Your wallet will ask you to send one small Sepolia transaction. Spacefill pays to finish the withdrawal."), waiting, submitted (tx link), adopted ("Spacefill picked it up. It usually lands within a few minutes once ready."), cancelled ("Nothing changed."), failed (decoded custom error: NotProven, AlreadyFinalized, OutOfScope). Then keep polling the journey.

## Sponsor pool
Small panel: Desk balance in ETH ("Sponsor pool: pays the gas to finish withdrawals"), callback debt via proxy `debt(address)` on `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4` (if > 0: "Paused: the pool ran dry. Jobs wait and resume after a top-up."), and a **Top up** action (send ETH to the Desk; amount input with sensible default 0.01).

## Live feed
Recent Desk events (`Adopted`, `Landed`, `Blocked`, `NotYet`) via getLogs from the desk deploy block (chunk ranges ≤ 2000 blocks; cap work), newest first, each linking to explorers and to `?w=` for that withdrawal. Empty state copy that is honest.

## Stuck right now
Ship `web/public/stuck.json` generated by a small Node script `web/scripts/stuck.mjs` that scans the portal for `WithdrawalProven` logs without `WithdrawalFinalized` over the last N days (Sepolia RPC, chunked) and records hash, prove tx, prove time. In the page, list them with live `finalizedWithdrawals` checks ("snapshot from <date>, status checked live") and a one-click open (`?w=<prove tx>`). Run the script once and commit the JSON. Skip entries already finalized.

## Header / landing copy
One sentence of what it does ("Spacefill finishes forgotten Base withdrawals for you."), one line of how (Reactive Network watches the bridge and finishes the last step when it's ready; no signup, no server, funds go straight from the bridge to the owner). A short honest "What it doesn't do" (prove step stays yours; out-of-scope kinds; testnet). No placeholder text anywhere.

## Evidence required in your report
- `pnpm build` passes; bundle size.
- Run `pnpm dev`, open it with the in-app browser tools available to you if any, or describe how you verified: paste the real stranger prove tx `0x92a0c264…a955` (full hash: find it in `../census/base_sep.json` for withdrawal hash starting `0xa6f7177f`) and report what each journey step shows. Note: after our fork test this withdrawal is still unfinalized on the real chain unless someone else finished it; report the live truth. Also test an L2 tx hash (pick a recent MessagePassed tx on Base Sepolia via base-sepolia.blockscout.com API `/api/v2/addresses/0x4200000000000000000000000000000000000016/logs`).
- Screenshot paths if you take any. Mobile width check.
- Every CORS/RPC issue found and how you solved it.

## Forbidden
- No backend, no API keys, no analytics. Do not edit `contracts/`, `director.md`, `census/`. Do not commit. Do not deploy to Vercel. Do not read `.env`.

## Stop conditions
- STOP and report if a required RPC refuses browser requests and no public fallback works.
