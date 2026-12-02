# Spacefill — director.md

**STATUS (2026-12-02 22:55 UTC): PUBLIC — repo github.com/Techkeyy/spacefill (CI green), page https://spacefill.vercel.app (reads live chain, verified in browser). Core outcome proven on testnet. Next: cold reviewer pass (running), owner UAT of Rescue via page with wallet, own Base Sepolia withdrawal for automatic path (needs Sepolia ETH), video, submission.**

Hackathon: Reactive Omni Buildathon (DoraHacks). Deadline **2026-12-05 20:00 UTC**. Track: Set It and Forget It.
Research: `Desktop/skill/idea-research/reactive-omni-buildathon-idea-research.md` (run 2, idea was named Landfall, renamed Spacefill by owner 2026-12-02).
Census scripts/data: `Desktop/skill/idea-research/reactive-omni-landfall-census/` (to be copied into `census/`).
Deployer (testnet only, key in gitignored `.env`): `0xa7495FaEbA4fB367972dC83485eA507E9909B470`.

## Rules for any director taking over
- Follow `Desktop/skill/master director skill.txt`. Sub-agents build; director reviews evidence before accepting PASS.
- Commit at checkpoints without asking; scan for secrets first; **never add Claude as co-author**.
- Owner does any purchase / faucet captcha / mainnet spend. Testnet only unless owner says otherwise.
- Keep this file's STATUS line in the same commit as any log entry that changes the picture.

## Deployments (testnet, 2026-12-02)
- SpacefillReactive (Lasna 5318007): `0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F` — tx `0xdf92101f…5d72`, funded 3 lREACT, cron = Cron1000 (~17 min; chosen to fit budget), grace 0.
- SpacefillDesk (Sepolia): `0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB` — tx `0xea07ed9d…91e6`, block 12259036, pool 0.005 ETH (Sepolia gas price ~10 wei, so callbacks cost ~nothing).
- setDesk tx `0xbbec65f4…c3ce` (subscribed Adopted + Skipped).
- Faucet: 0.04 Sepolia ETH → 4.2 lREACT (tx `0x1f9430d3…89f0`).
- Budget: Lasna base fee 100 gwei, extra gas 100k → ~0.016 lREACT per idle tick → Cron1000 ≈ 1.4 lREACT/day. 3 lREACT ≈ 2 days. Ask owner for more Sepolia ETH before 2026-12-04.

## CORE OUTCOME PROVEN (L4, testnet) — 2026-12-02 21:15–21:23 UTC
Stranger's Base Sepolia withdrawal `0x0d455b25…2005` (2 ETH messenger relay, proven Nov, never finalized) → recipient `0xe49d0d8c…175e` balance 0.055004 → **2.055004 ETH**.
1. Sepolia `Desk.adopt` — `0x5e0662b5c1b244cb2d623d8e4867681ac2f647dd074dc4c524824dc954315667` (sent by deployer via cast; same call the page makes)
2. Lasna react: Tracked + Scheduled — `0x4c426ae465775ec3b1379d83eddb1fac28333613983456f5ce79e3d7ed559fdd`
3. Lasna cron react: Dispatched (callback requested) — `0x0789fea81a2146d4ef59735105a1ed193721439258f34ba160ba5327f70c5f69`
4. Sepolia callback via proxy `0xAa14…23b4` (Reactive signer `0xf9f6…14b0`): portal WithdrawalFinalized(success=true) + Desk `Landed(..., delivered=true)` — `0xfec9f57a4ec402a86d527bbaf251aca21f3de80e10de6abde7ad33b88d8f01c7` (gas 567,734)
5. Lasna react on WithdrawalFinalized: Closed(reason 1) — `0x76e420514f2d395effa7a1134dfac2cdb3c00c86e76bbb05a0e2242258e78fb3`
Day-1 checks 1, 2 PASS (events from Sepolia reach Lasna; callback carries a real tuple, gas fine, payload fine). Check 4 (retry/debt) still to observe live. Base Sepolia origin (MessagePassed) not yet observed live — needs a withdrawal after deploy.

## Phase 1 — DEFINE

**Product:** Spacefill finishes forgotten OP-stack bridge withdrawals for everyone, automatically.
**Intended user:** anyone who withdrew from Base to Ethereum through the official bridge (people with large amounts, tokens fast bridges don't carry, apps/treasuries) and forgot or can't be bothered to come back for the final step.
**Core problem:** withdrawals need start → prove → wait → finalize. People forget finalize; funds sit in the bridge. Base mainnet census (Aug–Nov 2026): 712 proven-not-finalized older than 3 days, median 39 days stuck (recomputed from block timestamps with census/ages.py; earlier 37-day figure was a block-count estimate).
**Core promise:** once your withdrawal is proven and matured, Spacefill finalizes it; funds land in your own wallet. No signup, no bot, no server.

**Core Outcome:** "Spacefill is only genuinely working when a real proven withdrawal that nobody asked Spacefill about *lands in its recipient's wallet* on L1 because a Reactive callback finalized it."

**Real user journey (primary acceptance test):**
1. User withdraws on Base Sepolia (any wallet/bridge UI) and proves on Sepolia (as today).
2. User does nothing else. (Optional: open Spacefill, paste withdrawal tx, see status.)
3. Spacefill's reactive contract heard MessagePassed (L2) + WithdrawalProven (L1), schedules it.
4. When ready, a cron tick triggers a callback → Desk finalizes on Sepolia.
5. Funds land with recipient; page shows "Landed" with the finalize tx.
Adjacent: stuck withdrawals that predate Spacefill → paste tx on page → **Rescue** (adopt) → lands.

**Minimum causal loop:** L2 MessagePassed → L1 Proven → Cron → Callback → Desk.finalize → WithdrawalFinalized → job closed.

### Claim → Mechanism → Boundary → Proof ledger
| Claim | Mechanism | Boundary | Required proof | Status |
|---|---|---|---|---|
| Funds always go to the original recipient | Portal finalize pays tx.target from proven tuple | OptimismPortal (HARD) | finalize tx shows value to recipient | UNPROVEN |
| Only Reactive can trigger Desk.land | AbstractCallback authorizedSenderOnly + rvmIdOnly | Desk contract (HARD) | non-proxy call reverts (test) | UNPROVEN |
| Desk can't be tricked into finalizing a fake withdrawal | hash(tuple) must match a proven withdrawal on portal; portal re-checks | Portal (HARD) | forged tuple → portal reverts / Blocked | UNPROVEN |
| No registration needed | Reactive subscribes to all MessagePassed + all WithdrawalProven | Reactive subscriptions | stranger's withdrawal finalized | UNPROVEN |
| Spacefill never holds user funds | Desk has no path that receives withdrawal value | Desk code (HARD) | code review + test | UNPROVEN |
| Runs while pool funded; waits when empty | jobs stay open until WithdrawalFinalized seen; retried on later ticks | Reactive state | unpaid → resumes after top-up | UNPROVEN |
| Blocked (7702) withdrawals don't break the loop | finalize in try/catch → Blocked event, retry later | Desk | Blocked emitted, loop continues | UNPROVEN |

### Payoff table (6A)
| Terminal state | Recipient | Sponsor pool | Spacefill |
|---|---|---|---|
| Finalized by Spacefill | gets full withdrawal | pays gas | nothing |
| User finalized first | gets full withdrawal (by self) | nothing; job closed on event | nothing |
| Blocked by recipient's wallet (7702) | unchanged, can fix and retry | pays one failed attempt per retry window | nothing |
| Not yet finalizable (game not resolved) | waits | Desk callback NotYet (cheap) | nothing |
| Pool empty | waits | callbacks stop (debt) | jobs stay open, resume after top-up |
Cheapest dodge: griefer spams tiny withdrawals to drain pool → each costs the griefer an L2 withdrawal + an L1 prove (~more than our finalize). Limit: scope filter (ETH value > 0 or standard bridge) + disclose.

### User-side lenses (19 §10–13)
- Counterparty change: none — recipient does nothing.
- Platform limit: Reactive must support Base Sepolia origin + Sepolia destination (checking).
- Silent failure: page reads portal state directly (finalizedWithdrawals / provenWithdrawals) so status is truthful without our server; there is no server.
- Economics: cost = L1 finalize gas (~$1–2 on mainnet) vs leaving funds stuck for weeks; sponsor pool.

### Scope
NOW: Base Sepolia → Sepolia; ETH + standard-bridge withdrawals; Reactive contract on Lasna; Desk on Sepolia; Rescue page (static, reads chain, wallet only for Rescue/top-up); census in repo; CI; README; video.
NEXT: Unichain Sepolia; one mainnet rescue (owner buys REACT).
LATER: prove automation (needs off-chain proof).

## Phase 2 — day-1 checks (kill rule: stop if 1 or 2 fails by 2026-12-04 00:00 UTC)
1. Lasna receives Base Sepolia MessagePassed + Sepolia WithdrawalProven. — PENDING
2. One callback carrying a real withdrawal tuple finalizes on Sepolia (gas + payload). — PENDING
3. REACT cost per stored withdrawal + per cron tick acceptable. — PENDING
4. Unpaid/blocked job stays open and lands on retry. — PENDING

## Facts gathered
- Base Sepolia portal (on Sepolia) `0x49f53e41452C74589E85cA1677426Ba426459e85`: v6.0.0, proofMaturityDelaySeconds 0, disputeGameFinalityDelaySeconds 0, respectedGameType 621, DGF `0xd6E6dBf4F7EA0ac412fD8b65ED297e64BB7a06E1`, ASR `0x2fF5cC82dBf333Ea30D8ee462178ab1707315355`.
- L2ToL1MessagePasser `0x4200000000000000000000000000000000000016`.
- Finalize: `finalizeWithdrawalTransactionExternalProof((uint256,address,address,uint256,uint256,bytes),address)`; `checkWithdrawal(bytes32,address)`; events WithdrawalProven `0x67a6208c…3f62`, WithdrawalFinalized `0xdb5c7652…df1b`.

## Key finding 2026-12-02 — timing (changes demo, not product)
- Base Sepolia dispute games resolve **~120 h after creation** (measured: games 99 h old unresolved; 133 h / 199 h old resolved at +120 h). Games created ~every 20 min.
- Unichain Sepolia: proofMaturity 7 d + finality 3.5 d. Base mainnet games also unresolved at 39 h.
- ⇒ A withdrawal started now cannot be finalized before the deadline anywhere. Strategy:
  1. **Rescue path (live, proven before deadline):** strangers' Base Sepolia withdrawals already proven + finalizable (4 verified now: 0xa6f7177f, 0x0d455b25, 0x98835ba9, 0xd59ff55b; 92 stuck in census) → paste on page → Desk.adopt → Reactive → cron → callback → finalize. Full reactive loop with real strangers' funds.
  2. **Automatic path (live capture, lands during judging):** start our own withdrawal + capture strangers' new ones; Reactive tracks MessagePassed + Proven with a truthful countdown; they land ~Dec 7–8 while judges review. README updated as they land.
- Base Sepolia withdrawal volume ≈ 5/day (Blockscout) → storage cost trivial; cron dominates cost.
- Lasna gas price 112 gwei. react ≈ (gas+100k extra)·112 gwei ≈ 0.02–0.03 lREACT. Cron100 ≈ 720 ticks/day ≈ 16–20 lREACT/day (~0.2 Sepolia ETH/day via faucet 1 ETH → 100 lREACT).
- Callback proxy Sepolia `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4` (_extraGas 150000). Base Sepolia proxy `0x476F44b11F5C942c58f4c8E3d0300E5710743585`. Lasna faucet on Sepolia `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434` `request(address)` payable, 1 ETH → 100 lREACT, max 5 ETH/tx.
- Omni API (reactive-lib-omni v0.1.0): system 0x8888…8888, requestCallbackV_1_0, first payload arg overwritten with reactive address, onlyServiceProvider + onlyCallbackSender. Legacy reactive-lib must not be used.
- Safety scope: finalize only messenger relays (target = L1CrossDomainMessenger `0xC34855F4De64F1840e5686e64278da901e261f20`, failure is replayable) or plain ETH to codeless EOAs. Direct withdrawals to contracts are skipped: a failing target call would burn the withdrawal.

## Log
- 2026-12-02: read master director + all local skills. Created repo, deployer key. Owner renamed project to Spacefill. Reactive docs research done (facts above). Timing finding → two-path demo strategy. Order 01 (contracts + tests) issued to Sonnet builder. Waiting on owner to fund deployer.
- 2026-12-02: Order 01 delivered. Director review: rerun 31/31. Fixed callback gas (proxy withholds ~200k; now gasLimit·64/63 + 500k, e2e test runs under the real forwarded budget) and MAX_PER_TICK 6→4 (mock stores payloads, so test gas overstates; measure on Lasna). Libs moved to git submodules (reactive-lib-omni v0.1.0). Commit 9af379e. Fork evidence: stranger withdrawal 0xa6f7177f (1.49999475 ETH messenger relay) → land gas ~304k → Landed, recipient +1.49999475 ETH, Desk balance unchanged. Payload 772 bytes.
- 2026-12-02: Audit (critical-bug + audit skills, Opus): no theft/forged-finalize path; 4 HIGH liveness bugs (tick can brick >900k gas; re-prove griefer blocks land; give-up after ~28h is permanent; adopt spam skips backoff), 3 MEDIUM (L2 spam drains lREACT; callback gas misses a 63/64 step; top-up doesn't clear debt), 5 LOW (Landed while relay failed; scope looser than reactive; >1040-byte data silently dropped; wasted Skipped retries; proof-before-message skips grace). Order 03 issued to builder fixing all (no give-up; closes only on Finalized/Skipped; bounded tick; submitter scan; MIN 0.001 ETH plain, data ≤1024; gas L+L/31+600k; receive pays debt; Landed(...,delivered)).
- 2026-12-02: Order 02 page delivered (web/, Vite+React+viem, no backend). Director checked in browser: real stranger prove tx shows truthful journey (Ready to finish). Stuck scan: **171 proven-not-finalized Base Sepolia withdrawals over 14 days** (295 proven, 172 finalized) → strong headline. Visual design is plain; polish pass after function. Added web/pnpm-workspace.yaml (was resolving via home-dir workspace).
- 2026-12-02 (earlier): Opus reviewer running critical-bug + audit skills on contracts (pre-deploy gate). Order 02 (page) issued to Sonnet.
- 2026-12-02 22:00–22:55: Order 04 (design) and 05 (README/CI/LICENSE) delivered and reviewed. Fixed stale numbers (median 39 d from timestamps via census/ages.py; one wrong link label). Commit b235ae1. Created public repo Techkeyy/spacefill and pushed; CI green (run 46978147665). Vercel project techkeyys-projects/spacefill → https://spacefill.vercel.app; production journey for the 2 ETH rescue shows "Finished by Spacefill" with all links. Cold reviewer (Opus, no context) running on public artifacts.
