# Spacefill

**Spacefill finishes forgotten OP-stack bridge withdrawals for you, automatically: no signup, no bot, no server.** A Reactive Network contract watches the bridge, and when a withdrawal is ready it finalizes it on Ethereum, paid straight to the original recipient. Live on testnet for **Base** and **Unichain**.

[![CI](https://github.com/Techkeyy/spacefill/actions/workflows/ci.yml/badge.svg)](https://github.com/Techkeyy/spacefill/actions/workflows/ci.yml)

**[Live page](https://spacefill.vercel.app)** · **[The stranger's 2 ETH, landed](https://sepolia.etherscan.io/tx/0xfec9f57a4ec402a86d527bbaf251aca21f3de80e10de6abde7ad33b88d8f01c7)** · [Census scripts](census/) · [Contracts](contracts/src/)

> *"I proved my withdrawal weeks ago. Why is my money still sitting in the bridge?"*

Withdrawing from Base to Ethereum is four steps: start, prove, wait, finalize. People do the first two, then forget the last. On Base mainnet, 712 withdrawals proven more than 3 days ago are still not finalized, and the median one has waited 39 days. Nothing in the official flow brings anyone back.

**What Spacefill did about it:** a stranger's 2 ETH Base Sepolia withdrawal, proven in November and never finalized, was rescued with one `adopt` call (anyone can send it; the page's Rescue button sends the same call). Everything after that ran with no key and no server: Spacefill's contract on the Reactive Network (Lasna) heard the `Adopted` event from Sepolia, scheduled the job, a cron tick fired, and a Reactive callback called the Desk on Sepolia, which finalized it. The recipient's balance went from 0.055004 to 2.055004 ETH. New withdrawals need no `adopt` at all: the contract also subscribes to `MessagePassed` on Base Sepolia and the proof event on Sepolia.

Built for the Reactive Omni Buildathon, track "Set It and Forget It".

## The proof: five transactions, one stranger's withdrawal

Withdrawal hash `0x0d455b25a2f0e7f6320eb255afb3d704e16f8d600e6ca4beaafc87756c152005`, 2 ETH, recipient `0xe49d0d8cf01ea366d804cc84738a768f0b8b175e`. Run on 2026-12-02. Every row below is a successful transaction I re-read from the chain before writing this.

| # | Step | Chain | Transaction |
|---|---|---|---|
| 1 | `Desk.adopt`: tell Spacefill about a withdrawal that predates it (the same call the page makes) | Sepolia | [`0x5e0662b5…5667`](https://sepolia.etherscan.io/tx/0x5e0662b5c1b244cb2d623d8e4867681ac2f647dd074dc4c524824dc954315667) |
| 2 | Reactive contract reacts to `Adopted`: emits `Tracked` and `Scheduled` | Lasna | [`0x4c426ae4…9fdd`](https://lasna.reactscan.net/tx/0x4c426ae465775ec3b1379d83eddb1fac28333613983456f5ce79e3d7ed559fdd) |
| 3 | Cron tick reacts: `Dispatched`, callback requested | Lasna | [`0x0789fea8…5f69`](https://lasna.reactscan.net/tx/0x0789fea81a2146d4ef59735105a1ed193721439258f34ba160ba5327f70c5f69) |
| 4 | Callback through the Reactive proxy: portal `WithdrawalFinalized` and Desk `Landed(..., delivered=true)`, 567,734 gas | Sepolia | [`0xfec9f57a…01c7`](https://sepolia.etherscan.io/tx/0xfec9f57a4ec402a86d527bbaf251aca21f3de80e10de6abde7ad33b88d8f01c7) |
| 5 | Reactive contract reacts to `WithdrawalFinalized`: `Closed`, no more retries | Lasna | [`0x76e42051…8fb3`](https://lasna.reactscan.net/tx/0x76e420514f2d395effa7a1134dfac2cdb3c00c86e76bbb05a0e2242258e78fb3) |

Step 1 was sent by my deployer wallet with `cast`, because I had no other way to trigger it from a script. The page calls the same function. Steps 2 to 5 involved no key of mine: a Reactive contract and a callback.

## The automatic path, live: no adopt, no button

Two withdrawals of my own, started on Base Sepolia after deploy. Nobody told Spacefill about them: it heard each one on Base Sepolia, heard its proof on Sepolia, and scheduled the finish by itself.

| Step | Plain ETH (0.002) | Standard bridge (0.003) |
|---|---|---|
| Withdrawal starts on Base Sepolia | [`0xa9219057…e88d`](https://sepolia.basescan.org/tx/0xa9219057611d904b285cd975f9b354eeaabdad57e5de14a2461a1bb5f421e88d) | [`0x4dc8579c…949c`](https://sepolia.basescan.org/tx/0x4dc8579caf205d66d382e9d944d00ffcb3d133bd1cc893b2989fab407b62949c) |
| Reactive hears `MessagePassed`: `Tracked` | [`0x41611491…0061`](https://lasna.reactscan.net/tx/0x416114916f5e99ba4351d9ad645d3b7200c68f54eff47a3328ce9d2538830061) | [`0x8f3751eb…6da0`](https://lasna.reactscan.net/tx/0x8f3751eb0803006dca253b4fe378cb5418828e957ea5444251bb7aa87f1d6da0) |
| Proven on Sepolia (`scripts/prove.mjs`) | [`0x4659daf3…4f3c`](https://sepolia.etherscan.io/tx/0x4659daf3efd8bd39fea4b046cb607a42abfcedb1b36b458669ac2bd346494f3c) | [`0x4000396c…7d20`](https://sepolia.etherscan.io/tx/0x4000396c03298ad68c672230e5c2269969c4bf751eba76613b77879ba3907d20) |
| Reactive hears the proof: `Scheduled` | [`0xa0cf6bdd…5db9`](https://lasna.reactscan.net/tx/0xa0cf6bdda3971e62529ea2ca6b5191a788260db1cb2290c352dc658bd7f45db9) | [`0xe489163d…ab41`](https://lasna.reactscan.net/tx/0xe489163d23e4451e13f0be8aaeca6378bef4db4277a3bcc45df088cc3ec0ab41) |
| Finalize by callback | pending: Base Sepolia's checkpoint (game 31671, created 2026-12-02 23:23 UTC) settles about 120 hours later, around 2026-12-07 | same |

Until then Spacefill retries on its backoff and gets `NotYet` back from the bridge. When the checkpoint settles, the next retry lands it. I'll add the landing hashes here when they happen.

## More live rescues, and the retry path on chain

After the first rescue I rescued five more strangers' stuck withdrawals. Each row links the Desk event the Reactive callback produced.

| Withdrawal | Amount | Adopt | What the callback did |
|---|---|---|---|
| `0x638d9a7a…6597` | 50 ETH | [`0x8b7bc99a…c792`](https://sepolia.etherscan.io/tx/0x8b7bc99af99b588f101e782e14dfc4ee6d7d93321f71fdf6dc47a9c30bc5c792) | **Landed**, delivered to the recipient: [`0x5f810b5c…e08e`](https://sepolia.etherscan.io/tx/0x5f810b5c263ac99a2160ee56a09d9140dc897ccea7ac7a7800ee414f71c2e08e) |
| `0x7a404e7f…3f3d` | 50 ETH | [`0x002e4617…0d45`](https://sepolia.etherscan.io/tx/0x002e461754338d2af395017ef7d37e109b981838a4f41f592b107b66623c0d45) | **NotYet**: the bridge checkpoint has not settled, so Spacefill backs off and retries: [`0x8895b39f…a3be`](https://sepolia.etherscan.io/tx/0x8895b39fd6241db69ea2d2e05652da5eab6319199915190de81b9909475fa3be) |
| `0x92143428…305e` | 293 ETH | [`0xbd2456c8…9749`](https://sepolia.etherscan.io/tx/0xbd2456c818cae198f9ea10a686a12af54c87003f3ea213535fee941b16b99749) | **NotYet**, retrying: [`0x32e55b51…6442`](https://sepolia.etherscan.io/tx/0x32e55b5156d813e3044bf9a7f7476a35eba558e28261130e8bc4daa527616442) |. Then **Landed** by itself on a later retry: [`0xdb9641ee…9023`](https://sepolia.etherscan.io/tx/0xdb9641ee7682998138d40afd13c2439fd07f87216597231357b85f1a328f9023) |
| `0x32d214dd…5c9a` | 120 ETH | [`0x33a5c8c6…21ed`](https://sepolia.etherscan.io/tx/0x33a5c8c69928a3d4469d9f8aa1f14642b311bc9cd7dbb5285ad869ed0c7c21ed) | **NotYet**, retrying: [`0x997c1454…e7be`](https://sepolia.etherscan.io/tx/0x997c1454225af9196f864b13ec328e2396b05f03566e2a7c2779106007fee7be) |
| `0xc63b04a9…ade9` | 93.12 ETH | [`0x0d858ca1…5b3a`](https://sepolia.etherscan.io/tx/0x0d858ca12972c56de605f77e7568e8554dbd6802af3034956a1a46e39a155b3a), sent by pressing **Rescue** on the live page with a separate wallet | **Landed**, delivered, 21 Sepolia blocks later: [`0xcf27fb75…b3d2`](https://sepolia.etherscan.io/tx/0xcf27fb7596eeb40411ce3edb9b84e73932bbe9f7f1557df96455370d8d3ab3d2) |

The 293 ETH row is the retry path finishing on chain: early attempts came back `NotYet`, and a later one landed it with no further action from anyone. The other two NotYet rows are on the same path. Open any of them on [spacefill.vercel.app](https://spacefill.vercel.app) to see where it stands right now.

## Unichain, and the failure that came first

Any OP-stack chain is a deploy setting: same contracts, different constructor arguments. On 2026-12-03 I deployed a second pair for Unichain Sepolia and adopted three strangers' stuck withdrawals. All three landed, with `delivered=true`:

| Withdrawal | Amount | Adopt | Landed by the Reactive callback |
|---|---|---|---|
| `0xde2527d3…edc2` | 5.573 ETH | [`0x8a47b219…859e`](https://sepolia.etherscan.io/tx/0x8a47b219c1643c933dbbeab3091a02464474ca58a81fbc2405bcf99ee330859e) | [`0xcb335541…4039`](https://sepolia.etherscan.io/tx/0xcb3355417188a53ec8905d6142095bfe35c74bdd75baaa7c8baaa18f1d1f4039) |
| `0x516800fa…f545` | 2.985 ETH | [`0x7d518c1a…14f3`](https://sepolia.etherscan.io/tx/0x7d518c1ae6157604c6cdf84a8aedc7620d824e700b78bdf05d0408890a7214f3) | [`0x43310799…4874`](https://sepolia.etherscan.io/tx/0x43310799ae8457701b697c31c8f6e5aacccb71cd19feecfce4c3065317774874) |
| `0xc410e623…a9cb` | 1.8 ETH | [`0x282e4afc…1774`](https://sepolia.etherscan.io/tx/0x282e4afc8ddd896e108e232a7cb27e56791be2c826c14433e1563410a5111774) | [`0xfe4946e9…61d1`](https://sepolia.etherscan.io/tx/0xfe4946e95b285c191c86c0437acf6adcfbe3545eaecd2bff6cfd5fdfd3bc61d1) |

They did not land the first time. My first Unichain pair asked for `L + L/31 + 600k` callback gas, a figure I had tuned on Base. Unichain's bridge needs slightly more, so every callback came back `Blocked` with "SafeCall: Not enough gas" ([`0xc09f0179…8c7c`](https://sepolia.etherscan.io/tx/0xc09f01798124423fc2dac0abbe3c44063bcaa62fe7807dbb3cd366fe31728c7c)). No funds were at risk, because a blocked finalize reverts and the job retries. Replaying the real callbacks showed they were short by less than 30k gas. My fork test had missed it because it passed a generous 2M gas. I raised the headroom to 1M, made the test use the real budget with margin, and redeployed the pair. The first pair (`0x902408aaDEa5F908a081d398c4Ec9aebf83E39Ad`, `0x27048012b63ab022B938388918C09CAd8efB965D`) is retired.

## Deployed addresses (testnet only)

| Contract | Chain | Address |
|---|---|---|
| Base: `SpacefillReactive` | Lasna (5318007) | [`0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F`](https://lasna.reactscan.net/address/0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F) |
| Base: `SpacefillDesk` | Sepolia (11155111) | [`0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB`](https://sepolia.etherscan.io/address/0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB) |
| Base Sepolia OptimismPortal (existing, on Sepolia) | Sepolia | [`0x49f53e41452C74589E85cA1677426Ba426459e85`](https://sepolia.etherscan.io/address/0x49f53e41452C74589E85cA1677426Ba426459e85) |
| Unichain: `SpacefillReactive` | Lasna (5318007) | [`0xa110f023eb33341F0c9f626d5C52d6fB968BF123`](https://lasna.reactscan.net/address/0xa110f023eb33341F0c9f626d5C52d6fB968BF123) |
| Unichain: `SpacefillDesk` | Sepolia (11155111) | [`0x90aFacd82E5D1D8671fd0831710430B1e2627153`](https://sepolia.etherscan.io/address/0x90aFacd82E5D1D8671fd0831710430B1e2627153) |
| Unichain Sepolia OptimismPortal (existing, on Sepolia) | Sepolia | [`0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD`](https://sepolia.etherscan.io/address/0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD) |
| Reactive callback proxy (existing) | Sepolia | [`0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4`](https://sepolia.etherscan.io/address/0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4) |

The Base Reactive contract was deployed with the Cron1000 topic (about one tick every 17 minutes) and zero grace. Check it: `cast call 0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F "cronTopic()(uint256)" --rpc-url https://lasna-rpc.rnk.dev/` returns `0xe20b3129…e3f4` when converted with `cast to-hex`, and `desk()` returns the Desk above. The Desk was deployed in block 12259036. The Unichain pair uses the same cron and a 7 day grace, because Unichain proofs need 7 days to mature; its Desk was deployed in block 12261874.

**The two pairs do not run identical bytecode.** The Base pair was deployed from commit `05763a5`, where the callback asks for `L + L/31 + 600k` gas. The Unichain pair runs the current source, which asks for `L + L/31 + 1M`. See [the Unichain gas failure](#unichain-and-the-failure-that-came-first).

## The problem, with numbers

| Measurement | Result | How to recompute |
|---|---|---|
| Base mainnet, last 120 days: withdrawals proven more than 3 days ago and never finalized | **712**, median 39 days stuck; the oldest sit at the edge of the 120-day scan window (about 118 days) | `python census/stuck.py <ethereum-mainnet-rpc> 0x49048044D57e1C92A77f79988d21Fa8fAF74E97e 120 5000 stuck.json` (the portal lives on Ethereum; the output file has one row per stuck withdrawal, and `census/base_main.json` is my saved copy of it). Ages: `python census/ages.py <ethereum-mainnet-rpc> census/base_main.json 1796205600` (snapshot taken 2026-12-02 10:00 UTC) |
| Base Sepolia, last 14 days: proven and not finalized (any age) | **171** (295 proven, 172 finalized) at 2026-12-02 20:16 UTC | `cd web && node scripts/stuck.mjs base 14`, which rewrites `web/public/stuck-base.json`; the count is the length of `entries`. The live page shows fewer as people finish them |
| Base Sepolia, last 30 days: proven more than 3 days ago and not finalized | 92 | `python census/stuck.py <sepolia-rpc> 0x49f53e41452C74589E85cA1677426Ba426459e85 30 5000 stuck.json` (`census/base_sep.json`) |

Two things I checked on a sample, using `census/value.py` and `census/simfin.py` (finalize simulated with `eth_call` from a stranger's address):

- Of a random 40 of the 712 mainnet withdrawals, 16 simulate a successful finalize, holding about 0.069 ETH plus 5,371 USDT and other tokens. Another 8 of the 40 revert because the recipient is an EIP-7702 delegated account whose delegate rejects the call, so nobody can finalize them until the owner changes the delegation.
- These counts move every day. They are snapshots from when I ran the scripts, not constants. The scripts take the head block at run time, so rerunning gives you today's numbers.

Spacefill's deployment is narrower than this table: it runs on testnet only, for Base Sepolia and Unichain Sepolia withdrawals. The mainnet figures show the size of the problem, not something Spacefill has touched.

## How it works

```mermaid
sequenceDiagram
    participant B as Base Sepolia
    participant P as Portal (Sepolia)
    participant R as SpacefillReactive (Lasna)
    participant C as Cron + callback proxy
    participant D as SpacefillDesk (Sepolia)
    participant U as Recipient

    B->>R: MessagePassed (cross-chain subscription)
    Note over R: Tracked
    P->>R: WithdrawalProven (cross-chain subscription)
    Note over R: Scheduled
    C->>R: Cron1000 tick (every ~17 min)
    R->>D: callback land(withdrawal)
    D->>P: finalizeWithdrawalTransactionExternalProof
    P->>U: ETH or relayed message, paid directly
    P->>R: WithdrawalFinalized
    Note over R: Closed
```

If the withdrawal is not finalizable yet (the dispute game has not resolved), the Desk reports `NotYet`, the job stays open, and the reactive contract retries later with backoff from 10 minutes up to 6 hours, forever, until the portal shows it finalized.

### Why Reactive is load-bearing

Without Reactive, this needs a server: something to watch two chains, keep a schedule, and send a transaction with a funded key. With Reactive, the watching, the schedule, and the trigger all live on chain.

- The two events that matter happen on different chains (Base Sepolia, Sepolia). One Reactive contract subscribes to both and joins them.
- "Do it later, when ready" is a cron subscription plus a stored schedule, not a daemon.
- The Desk can only be called by the Reactive callback proxy on behalf of this one reactive contract. No operator key can finalize anything.

### Reactive features used

| Feature | Where |
|---|---|
| Cross-chain subscription to Base Sepolia `MessagePassed` | [`SpacefillReactive.sol:90`](contracts/src/SpacefillReactive.sol#L90) |
| Cross-chain subscription to Sepolia portal `WithdrawalProven` and `WithdrawalFinalized` | [`SpacefillReactive.sol:91-92`](contracts/src/SpacefillReactive.sol#L91) |
| Cron subscription (topic given at deploy, Cron1000 live) | [`SpacefillReactive.sol:93`](contracts/src/SpacefillReactive.sol#L93) |
| Subscriptions to the Desk's own `Adopted` and `Skipped`, added once the Desk exists | [`SpacefillReactive.sol:101-102`](contracts/src/SpacefillReactive.sol#L101) |
| `react()` entry point, system-only | [`SpacefillReactive.sol:113`](contracts/src/SpacefillReactive.sol#L113) |
| Cron-driven scheduler with a bounded tick (at most 4 callbacks, a fixed entry budget, a gas floor) | [`SpacefillReactive.sol:214`](contracts/src/SpacefillReactive.sol#L214) |
| Callback request to Sepolia with computed gas and exponential retry | [`SpacefillReactive.sol:257-295`](contracts/src/SpacefillReactive.sol#L257), call at line 278 |
| Callback receiver authenticated by proxy and reactive address, with the reactive address injected into the first argument | [`SpacefillDesk.sol:73`](contracts/src/SpacefillDesk.sol#L73) |
| Callback debt: the sponsor pool pays the proxy on top-up | [`SpacefillDesk.sol:47-55`](contracts/src/SpacefillDesk.sol#L47) |

I use the Omni library [`reactive-lib-omni`](https://github.com/Reactive-Network/reactive-lib-omni) v0.1.0 (a git submodule), not the legacy library.

## Safety model

- **The Desk never holds withdrawal value.** The portal pays `tx.target` from the proven tuple. There is no code path that routes it through the Desk. The Desk's ETH is only the sponsor pool for callback gas. Test: `test_land_finalizesRealWithdrawal` checks the recipient is paid and the Desk balance is unchanged.
- **Only the proxy and our reactive contract can call `land`.** Tests: `test_land_revertsForNonProxy`, `test_land_revertsForWrongRvm`.
- **A forged withdrawal does nothing.** The Desk hashes the tuple and the portal must already show it proven; the portal re-checks everything anyway. Test: `test_forged_adoptReverts_landNotYet`.
- **The scope rule, and why it exists.** Spacefill only finalizes (a) messenger relays from the L2 messenger to the L1 messenger with at most 768 bytes of data, and (b) plain ETH of at least 0.001 to an account with no code. It skips everything else. Why: a direct withdrawal to a contract executes that contract's code inside the portal call. If it fails, the withdrawal is marked finalized and the funds are burned, so finalizing at the wrong moment for a stranger could destroy their money. A failing messenger relay, by contrast, is stored by the messenger and can be replayed. Test: `test_inScope_rules`, `test_outOfScope_skippedAndNotAdoptable`.
- **Messenger relays can fail and be replayed, so "finalized" is not "delivered".** The Desk's `Landed` event carries a `delivered` flag read from the messenger's `successfulMessages`. Proof 4 above shows `delivered=true`.

## The sponsor pool and liveness

Spacefill runs while the pool is funded. Anyone can top it up: send ETH to the Desk on Sepolia (the page has a button, and plain transfers work). If the pool is empty, jobs wait and resume; nothing is dropped, because jobs close only when the portal reports `WithdrawalFinalized` or the Desk reports `Skipped`. A top-up also pays any outstanding callback debt in the same transaction and never reverts because of it (`test_topUp_paysDebt_andNeverReverts`).

The Reactive side also needs lREACT to run. Each Reactive contract burns about 4.5 lREACT a day by my measurement, so it needs topping up. It is not a free forever service, and I say so here rather than in the fine print.

## The audit

Before deploying, a separate reviewer model, not the one that built the code, audited the contracts looking for theft and liveness failures. It found no way to steal funds or forge a finalize. It did find 4 high, 3 medium and 5 low liveness problems. I fixed every one before the testnet deploy, with tests:

| Finding | Fix | Test |
|---|---|---|
| High: a tick could brick above the gas cap | Bounded tick: entry budget, 4 dispatches, gas floor | `test_audit_tickNeverStalls_under900kCap`, `test_audit_worstCaseTick_gas`, `test_audit_500StaleEntries_drain_laterJobDispatched` |
| High: someone re-proves a withdrawal and blocks finalization | Desk tries newest, oldest, then walks down, up to 5 submitters | `test_audit_reproveGrief_stillLands`, `test_audit_reproveGrief_manyGriefers`, `test_audit_noFinalizableSubmitter_notYet` |
| High: giving up after about 28 hours was permanent | Retry forever, backoff capped at 6 hours | `test_retriesForever_neverGivesUp`, `test_audit_retryWindow_survivesGameResolution` |
| High: spamming `adopt` skipped the backoff | Adopt is ignored once a job has been dispatched | `test_audit_adoptSpam_noEffect_jobKeepsRetrying`, `test_adoptSpam_afterDispatch_ignored` |
| Medium: L2 spam drains lREACT | Filter on kind, 0.001 ETH minimum, data cap checked before copying | `test_audit_oneWeiWithdrawalIgnored`, `test_audit_messengerSpam_boundedAndFiltered`, `test_messagePassed_spamFilter` |
| Medium: callback gas missed a 63/64 step | Gas was `L + L/31 + 600k`; now `L + L/31 + 1M` after Unichain showed 600k was too thin | `test_callbackGas_minimumAndLarge`, `test_audit_gasThreshold_realWithdrawal` |
| Medium: top-up did not clear debt | `receive()` pays debt | `test_topUp_paysDebt_andNeverReverts` |
| Low: `Landed` emitted while the relay had failed | `delivered` flag | `test_land_finalizesRealWithdrawal` (asserts `delivered=true`) |
| Low: Desk and reactive scope differed | Shared constants in `SpacefillRules.sol` | `test_inScope_rules` |
| Low: data over the cap dropped silently | Explicit 768-byte cap, `Skipped` on the Desk | `test_outOfScope_skippedAndNotAdoptable` |
| Low: wasted retries on skipped jobs | `Skipped` closes the job | `test_skipped_fromDesk_closesJob` |
| Low: proof arriving before the message skipped grace | Proof time stored, scheduled when the message arrives | `test_proofBeforeMessage` |

## Testing

```bash
git clone --recurse-submodules https://github.com/Techkeyy/spacefill
cd spacefill/contracts
forge test
```

Last run, 2026-12-03, forge 1.7.1: **49 tests passed, 0 failed, 0 skipped**, across 6 suites (`SpacefillReactive` 22, `AuditReactive` 8, `SpacefillDeskFork` 12, `AuditDeskFork` 4, `SpacefillDeskUnichainFork` 2, `SpacefillDeskDebt` 1).

- 18 of the 49 tests fork Sepolia (`SpacefillDeskFork`, `AuditDeskFork`, `SpacefillDeskUnichainFork`) at pinned blocks (`FORK_BLOCK` in each file), so they replay the same real withdrawals each time. They read `SEPOLIA_RPC` if set, otherwise `https://sepolia.gateway.tenderly.co`, and need a Sepolia RPC that serves historical state.
- Nothing in the tests reads a gitignored file or a secret.
- CI runs `forge build` and `forge test -vv` on every push, plus `pnpm build` for the page.

What the end-to-end test proves, and what it does not: `test_endToEnd_recordedPayloadLands` feeds a recorded callback payload through the real portal on a fork. The real network path (subscriptions, cron, proxy) is proven by the five transactions above, not by the test suite.

The page: `cd web && pnpm install && pnpm build` (`pnpm dev` to run locally). It reads the chain directly and has no backend; a wallet is only needed to adopt a withdrawal or top up the pool.

## Honest limits

- **The prove step is still manual.** Spacefill finalizes proven withdrawals. Proving needs an off-chain Merkle proof, which a reactive contract cannot produce. Withdrawals that nobody proved are invisible to the automatic path.
- **Base Sepolia's checkpoint window is about 5 days.** I measured dispute games resolving about 120 hours after creation. A withdrawal started during the hackathon will therefore only become finalizable after the submission deadline. That is why the proof above uses a stranger's older withdrawal, and why the automatic path (hearing a brand new withdrawal on Base Sepolia, then finalizing it) has not yet been observed live on a fresh one. The contracts subscribe to it and the unit tests cover it, but I have no on-chain transaction for that full path yet.
- **Unichain Sepolia's window is at least 7 days.** Its automatic path uses the same code and subscriptions, but a fresh Unichain withdrawal cannot finish before the deadline, so the Unichain evidence is the rescue path.
- **The live Base pair has thin gas headroom.** Replaying its landings with 30k less gas fails. A Base withdrawal that several people re-prove could come back `Blocked` and keep retrying. The fix is in the source and live on Unichain. I kept the Base pair because its two automatic withdrawals are still in flight.
- **Cron1000, about 17 minutes between ticks.** Chosen for my lREACT budget. A landing can be up to one tick late, plus retry backoff if the first attempt is not ready.
- **Data cap of 768 bytes** on relayed messages, set so a tick keeps gas headroom. Longer ones are out of scope.
- **Out of scope kinds:** direct withdrawals to contracts, direct withdrawals to EIP-7702 delegated accounts (they have code, so they fall under the same rule), ETH below 0.001, anything not sent by the standard L2 messenger to the standard L1 messenger. ERC-20 withdrawals through the standard bridge are relayed messages and are in scope on testnet; I have not landed one.
- **Testnet only.** Mainnet use means REACT and real ETH, which I have not spent. The 712 figure is a census of mainnet, not a mainnet deployment.
- **Retries are not free.** A job that keeps failing keeps costing a callback per retry window until its withdrawal finalizes or is skipped.

## Run it yourself

You need Foundry, Sepolia ETH for the Desk and gas, and lREACT for Lasna (the Lasna faucet on Sepolia, `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`, `request(address)` payable, gives 100 lREACT per 1 ETH).

```bash
git clone --recurse-submodules https://github.com/Techkeyy/spacefill
cd spacefill/contracts
export PK=<your testnet private key>

PORTAL=0x49f53e41452C74589E85cA1677426Ba426459e85
MESSENGER=0xC34855F4De64F1840e5686e64278da901e261f20   # L1CrossDomainMessenger
PROXY=0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4        # Reactive callback proxy on Sepolia
CRON=0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4  # Cron1000

# 1. Reactive contract on Lasna: (l2ChainId, l1ChainId, portal, l1Messenger, cronTopic, grace)
forge create src/SpacefillReactive.sol:SpacefillReactive \
  --rpc-url https://lasna-rpc.rnk.dev/ --private-key $PK --broadcast --value 3ether \
  --constructor-args 84532 11155111 $PORTAL $MESSENGER $CRON 0
# note the deployed address as REACTIVE

# 2. Desk on Sepolia: (proxy, reactive, portal, l1Messenger), with the sponsor pool as value
forge create src/SpacefillDesk.sol:SpacefillDesk \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com --private-key $PK --broadcast --value 0.005ether \
  --constructor-args $PROXY $REACTIVE $PORTAL $MESSENGER
# note the deployed address as DESK

# 3. Tell the reactive contract about the Desk (once; subscribes to Adopted and Skipped)
cast send $REACTIVE "setDesk(address)" $DESK \
  --rpc-url https://lasna-rpc.rnk.dev/ --private-key $PK
```

For Unichain Sepolia, use `PORTAL=0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD`, `MESSENGER=0x448A37330A60494E666F6DD60aD48d930AEbA381`, chain id `1301` and grace `604800`.

Then put the two addresses in `web/src/config.ts`. Top up later with `cast send $DESK --value 0.01ether --rpc-url <sepolia> --private-key $PK`. These are the same constructor arguments as the live deployments above; the Lasna chain may need extra flags on your `forge` version (for example `--legacy`), which I did not need to record.

To test the rescue path: open one marked "Ready to rescue" in the app's [Stuck right now](https://spacefill.vercel.app/app?tab=stuck) tab and press Rescue. The page calls `Desk.adopt`, and the rest is the loop above.

## Layout

| Path | Job |
|---|---|
| `contracts/src/SpacefillReactive.sol` | Lasna: tracks withdrawals, schedules, requests callbacks |
| `contracts/src/SpacefillDesk.sol` | Sepolia: authenticated callback target that finalizes through the portal |
| `contracts/src/SpacefillRules.sol` | Scope constants shared by both contracts |
| `contracts/src/IOptimismPortal.sol` | The portal and messenger functions the Desk uses |
| `contracts/test/` | 49 tests: unit, audit regressions, forks of real Sepolia state |
| `census/` | Scripts and saved data behind the numbers above |
| `web/` | Static Vite and React page that reads the chain; no backend |

## License

[MIT](LICENSE), Techkeyy.
