# Spacefill

**Prove your bridge withdrawal once. Spacefill comes back and finishes it for you.** No signup, no bot, no server. For anyone moving ETH from Base or Unichain back to Ethereum.

**[Open the live app](https://spacefill.vercel.app)** · **[Watch the demo (2:07)](https://youtu.be/euNsmJIwi-c)** · **[Watch a stranger's 25 ETH land](https://sepolia.etherscan.io/tx/0x7fd48acc4c6fd24ad82af12dc1403a59c992577f5877bf39c018498a03ff51a8)** · [All ten landings](#the-proof-ten-withdrawals-526-eth) · [Contracts](contracts/src/) · [Census of 712 forgotten withdrawals](#the-problem-with-numbers)

> *"I proved my withdrawal weeks ago. Why is my money still sitting in the bridge?"*

Because the bridge is waiting for you. Leaving an OP-stack chain takes four steps: start, prove, wait for days, then come back and finalize. People do the first two and forget the last. On Base mainnet I counted **712 withdrawals** that were proven more than 3 days ago and never finished. The median one had waited **39 days**.

Spacefill is a contract on Reactive Network that remembers for you. It listens to the bridge, waits out the safety window, and has the bridge finish the withdrawal. The money goes from the bridge straight to its owner.

[![Spacefill home page: Prove it once. Spacefill lands it.](docs/screens/home.png)](https://spacefill.vercel.app)

<sub>Built for the Reactive Omni Buildathon, track "Set It and Forget It". Live on testnet: Base Sepolia and Unichain Sepolia to Ethereum Sepolia.</sub>

## Try it in two minutes

1. Open [a withdrawal Spacefill already finished](https://spacefill.vercel.app/app?w=0xe88dc38eb8d5caf260e922d802610b000eccaa18a16f014064a4df91cd575955). Every step links to its transaction. No wallet needed.
2. Open [Stuck right now](https://spacefill.vercel.app/app?tab=stuck). These are real strangers' withdrawals, checked live against the bridge. Pick one marked **Ready to rescue**.
3. Press **Rescue this withdrawal** with any wallet holding a little Sepolia ETH. That is one small transaction, and it can come from anyone.
4. Leave the tab open. The page counts down to Reactive's next check (about every 18 minutes) and turns yellow when the bridge has paid the owner.

| What you can pick from | What you see when it lands |
|---|---|
| ![List of withdrawals that are ready to rescue](docs/screens/ready-to-rescue.png) | ![A 25 ETH withdrawal finished by Spacefill](docs/screens/landed.png) |

## What it does

1. **Hears** your withdrawal leave. `SpacefillReactive`, on Reactive Network, subscribes to the `MessagePassed` event on Base (or Unichain).
2. **Hears** your proof arrive. The same contract subscribes to `WithdrawalProven` on Ethereum and books a time to finish.
3. **Wakes itself up.** A Reactive cron event fires about every 18 minutes. No keeper is involved.
4. **Calls Ethereum.** When a job is due, it requests a callback to `SpacefillDesk`, which asks the bridge to finalize.
5. **Retries if it is early.** If the bridge says not yet, the job backs off from 10 minutes up to 6 hours and tries again.
6. **Closes the job** when the bridge reports `WithdrawalFinalized`.

A withdrawal that was already stuck before Spacefill existed needs one nudge: anyone calls `adopt` on the Desk (the Rescue button), and steps 3 to 6 take over.

```
   YOU                          THE BRIDGE                    SPACEFILL
   start on Base        -->     MessagePassed          -->    tracked
   prove on Ethereum    -->     WithdrawalProven       -->    scheduled
                                safety window, days           wakes every ~18 min
   (nothing to do)      <--     pays the owner         <--    callback: finalize
```

## The proof: ten withdrawals, 526 ETH

Every row was a stranger's withdrawal, proven and left unfinished. Each "Landed" link is a transaction sent by the Reactive callback proxy, not by me, with `delivered=true` in the Desk's event.

| Amount | From | Rescue (`adopt`) | Landed by Reactive |
|---|---|---|---|
| 293 ETH | Base | [`0xbd2456c8…9749`](https://sepolia.etherscan.io/tx/0xbd2456c818cae198f9ea10a686a12af54c87003f3ea213535fee941b16b99749) | [`0xdb9641ee…9023`](https://sepolia.etherscan.io/tx/0xdb9641ee7682998138d40afd13c2439fd07f87216597231357b85f1a328f9023), on the 6th try |
| 93.12 ETH | Base | [`0x0d858ca1…5b3a`](https://sepolia.etherscan.io/tx/0x0d858ca12972c56de605f77e7568e8554dbd6802af3034956a1a46e39a155b3a) | [`0xcf27fb75…b3d2`](https://sepolia.etherscan.io/tx/0xcf27fb7596eeb40411ce3edb9b84e73932bbe9f7f1557df96455370d8d3ab3d2) |
| 50 ETH | Base | [`0x8b7bc99a…c792`](https://sepolia.etherscan.io/tx/0x8b7bc99af99b588f101e782e14dfc4ee6d7d93321f71fdf6dc47a9c30bc5c792) | [`0x5f810b5c…e08e`](https://sepolia.etherscan.io/tx/0x5f810b5c263ac99a2160ee56a09d9140dc897ccea7ac7a7800ee414f71c2e08e) |
| 50 ETH | Base | [`0x002e4617…0d45`](https://sepolia.etherscan.io/tx/0x002e461754338d2af395017ef7d37e109b981838a4f41f592b107b66623c0d45) | [`0x64b37e0d…81e1`](https://sepolia.etherscan.io/tx/0x64b37e0d7ae5402797a2dc3d4fdf37d8e7ed6c34d111441b6d0058e2914a81e1), on the 7th try |
| 25 ETH | Base | [`0xd298513e…b777`](https://sepolia.etherscan.io/tx/0xd298513e62d35c49c96770cc58277a3372421d0c77c1627f8f059b585a85b777) | [`0x7fd48acc…51a8`](https://sepolia.etherscan.io/tx/0x7fd48acc4c6fd24ad82af12dc1403a59c992577f5877bf39c018498a03ff51a8) |
| 5.573 ETH | Unichain | [`0x8a47b219…859e`](https://sepolia.etherscan.io/tx/0x8a47b219c1643c933dbbeab3091a02464474ca58a81fbc2405bcf99ee330859e) | [`0xcb335541…4039`](https://sepolia.etherscan.io/tx/0xcb3355417188a53ec8905d6142095bfe35c74bdd75baaa7c8baaa18f1d1f4039) |
| 2.985 ETH | Unichain | [`0x7d518c1a…14f3`](https://sepolia.etherscan.io/tx/0x7d518c1ae6157604c6cdf84a8aedc7620d824e700b78bdf05d0408890a7214f3) | [`0x43310799…4874`](https://sepolia.etherscan.io/tx/0x43310799ae8457701b697c31c8f6e5aacccb71cd19feecfce4c3065317774874) |
| 2.4 ETH | Unichain | [`0xbc34ee61…dc40`](https://sepolia.etherscan.io/tx/0xbc34ee61b3c0f187b70b61d716465a26d01540435e21a2c590f8267ecf49dc40) | [`0x7b9ff9cc…9204`](https://sepolia.etherscan.io/tx/0x7b9ff9cc4d41c358b522bb5af4ae4d20dec80e90902e1a8af44ea19f7ccc9204) |
| 2 ETH | Base | [`0x5e0662b5…5667`](https://sepolia.etherscan.io/tx/0x5e0662b5c1b244cb2d623d8e4867681ac2f647dd074dc4c524824dc954315667) | [`0xfec9f57a…01c7`](https://sepolia.etherscan.io/tx/0xfec9f57a4ec402a86d527bbaf251aca21f3de80e10de6abde7ad33b88d8f01c7) |
| 1.8 ETH | Unichain | [`0x282e4afc…1774`](https://sepolia.etherscan.io/tx/0x282e4afc8ddd896e108e232a7cb27e56791be2c826c14433e1563410a5111774) | [`0xfe4946e9…61d1`](https://sepolia.etherscan.io/tx/0xfe4946e95b285c191c86c0437acf6adcfbe3545eaecd2bff6cfd5fdfd3bc61d1) |

I sent the rescues from two of my own wallets. Everything after a rescue ran with no key of mine. One more, 120 ETH (`0x32d214dd…5c9a`), is adopted and still retrying because its checkpoint has not settled.

### One full loop, transaction by transaction

The 25 ETH rescue, pressed on the live page on 2026-12-03. The owner's balance went from 12.999 to 37.999 ETH in the block it landed, 17 minutes after the rescue.

| # | Step | Chain | Transaction |
|---|---|---|---|
| 1 | `Desk.adopt`: the Rescue button | Sepolia | [`0xd298513e…b777`](https://sepolia.etherscan.io/tx/0xd298513e62d35c49c96770cc58277a3372421d0c77c1627f8f059b585a85b777) |
| 2 | Reactive hears `Adopted`: emits `Tracked` and `Scheduled` | Lasna | [`0xcc94ff8c…6573`](https://lasna.reactscan.net/tx/0xcc94ff8c90d12b6ede1999a4edfa225e739427bd98ab9d83464ade0205d16573) |
| 3 | Cron tick: emits `Dispatched`, requests the callback | Lasna | [`0x08cb594a…7d4a`](https://lasna.reactscan.net/tx/0x08cb594a8060f97123a6ae2537627b2c3f39e257d2a48736636ca326745a7d4a) |
| 4 | Callback: the bridge finalizes and pays the owner, Desk emits `Landed`, 567,685 gas | Sepolia | [`0x7fd48acc…51a8`](https://sepolia.etherscan.io/tx/0x7fd48acc4c6fd24ad82af12dc1403a59c992577f5877bf39c018498a03ff51a8) |
| 5 | Reactive hears `WithdrawalFinalized`: emits `Closed` | Lasna | [`0xa93dc9bd…1a5f`](https://lasna.reactscan.net/tx/0xa93dc9bd94476276879477dcb723906f819e4f019d99003ef6a1c47238371a5f) |

## The automatic path: nobody pressed anything

Rescue is for withdrawals that were stuck before Spacefill could hear them. New ones need no button. These started after I deployed, and nobody told Spacefill about them:

| | A stranger's 0.591 ETH | My test, 0.002 ETH | My test, 0.003 ETH |
|---|---|---|---|
| Reactive hears it leave Base: `Tracked` | [`0xdf17e1fb…f8f6`](https://lasna.reactscan.net/tx/0xdf17e1fbd0b295ede7ec55e6c0ad893058336ff10965b309889cbdc10c31f8f6) | [`0x41611491…0061`](https://lasna.reactscan.net/tx/0x416114916f5e99ba4351d9ad645d3b7200c68f54eff47a3328ce9d2538830061) | [`0x8f3751eb…6da0`](https://lasna.reactscan.net/tx/0x8f3751eb0803006dca253b4fe378cb5418828e957ea5444251bb7aa87f1d6da0) |
| Its owner proves it on Sepolia | [`0xfc895568…32b2`](https://sepolia.etherscan.io/tx/0xfc895568b6dee1880dfe700d3ff48cd918f89bdf2a1915cc78b1dd19067532b2) | [`0x4659daf3…4f3c`](https://sepolia.etherscan.io/tx/0x4659daf3efd8bd39fea4b046cb607a42abfcedb1b36b458669ac2bd346494f3c) | [`0x4000396c…7d20`](https://sepolia.etherscan.io/tx/0x4000396c03298ad68c672230e5c2269969c4bf751eba76613b77879ba3907d20) |
| Reactive hears the proof: `Scheduled` | [`0xb42ca46f…9309`](https://lasna.reactscan.net/tx/0xb42ca46fce8adbb207881d1e0f4f18f70e9c208276aa6bd92eaf0f53d5849309) | [`0xa0cf6bdd…5db9`](https://lasna.reactscan.net/tx/0xa0cf6bdda3971e62529ea2ca6b5191a788260db1cb2290c352dc658bd7f45db9) | [`0xe489163d…ab41`](https://lasna.reactscan.net/tx/0xe489163d23e4451e13f0be8aaeca6378bef4db4277a3bcc45df088cc3ec0ab41) |
| The bridge allows the finish | about 2026-12-08 | about 2026-12-07 | about 2026-12-07 |

**The last step of this path is still pending**, and I want to be exact about that. Base Sepolia checkpoints take about 120 hours to settle, so a withdrawal started during the hackathon cannot finish before the deadline. Hearing, joining the two events, scheduling and early retries are on chain today. The finishing call is the same code that landed the ten above.

## Why this needs Reactive

Without Reactive, finishing someone else's withdrawal takes a server: something to watch two chains, keep a schedule, and hold a funded key. With Reactive, all three live in a contract.

- The two events that matter are on **different chains**. One contract subscribes to both and joins them by withdrawal hash.
- "Do it later, when it is ready" is a **cron subscription plus a stored schedule**, not a daemon.
- The Desk only accepts calls from **the Reactive callback proxy, on behalf of this one contract**. No operator key can finalize anything.

| Reactive feature | Where |
|---|---|
| Cross-chain subscription to the L2's `MessagePassed` | [`SpacefillReactive.sol:90`](contracts/src/SpacefillReactive.sol#L90) |
| Cross-chain subscriptions to the portal's `WithdrawalProven` and `WithdrawalFinalized` | [`SpacefillReactive.sol:91-92`](contracts/src/SpacefillReactive.sol#L91) |
| Cron subscription (Cron1000 live) | [`SpacefillReactive.sol:93`](contracts/src/SpacefillReactive.sol#L93) |
| Subscriptions to the Desk's own `Adopted` and `Skipped` | [`SpacefillReactive.sol:101-102`](contracts/src/SpacefillReactive.sol#L101) |
| `react()`, callable by the system only | [`SpacefillReactive.sol:113`](contracts/src/SpacefillReactive.sol#L113) |
| Cron-driven scheduler with a bounded tick (at most 4 callbacks, a fixed entry budget, a gas floor) | [`SpacefillReactive.sol:214`](contracts/src/SpacefillReactive.sol#L214) |
| Callback requests with computed gas and retry backoff | [`SpacefillReactive.sol:257`](contracts/src/SpacefillReactive.sol#L257) |
| Callback receiver authenticated by proxy and by reactive address | [`SpacefillDesk.sol:73`](contracts/src/SpacefillDesk.sol#L73) |
| Callback debt paid by a public gas pool | [`SpacefillDesk.sol:47`](contracts/src/SpacefillDesk.sol#L47) |

Built on the Omni library [`reactive-lib-omni`](https://github.com/Reactive-Network/reactive-lib-omni) v0.1.0, as a git submodule.

### What I measured while building on it

- **Cron1000 ticks about every 18 minutes on Lasna** (1,077 to 1,085 seconds between ticks).
- **Callback gas tuned on one chain does not carry to the next.** My first Unichain pair asked for `L + L/31 + 600k`, a number that worked on Base. Every callback came back `Blocked` with "SafeCall: Not enough gas" ([example](https://sepolia.etherscan.io/tx/0xc09f01798124423fc2dac0abbe3c44063bcaa62fe7807dbb3cd366fe31728c7c)), short by less than 30k. Nothing was at risk, because a blocked finalize reverts and retries. I raised the headroom to 1M, made the fork test use the real budget, and redeployed the pair.
- **Any OP-stack chain is a deploy setting.** Unichain runs the same source as Base with different constructor arguments.

## Safety model

**The invariant: Spacefill can only make the bridge pay the person it already owes.**

- **The Desk never holds withdrawal money.** The bridge pays the recipient written in the proven withdrawal. No code path routes it through the Desk, whose ETH is only a gas pool.
- **Only Reactive can trigger a landing.** Calls from anyone else, or from another reactive contract, revert.
- **A forged withdrawal does nothing.** The Desk hashes the tuple, and the portal must already show it proven.
- **It only finishes kinds that cannot be harmed by timing:** standard messenger relays up to 768 bytes, and plain ETH of at least 0.001 to an ordinary wallet. A direct withdrawal to a contract runs that contract's code, and if it fails the funds are burned. Spacefill leaves those to their owner.
- **Finalized is not the same as delivered.** The `Landed` event carries a `delivered` flag read from the messenger, and the app says so when a payout still has to be replayed.

## How I tried to break it

Before deploying, I had the contracts reviewed by a model that had not written them, looking for theft and liveness failures. It found no way to steal funds or forge a finalize. It did find ways to stall, and each one is now a test.

| What I tried | What happens now | Test |
|---|---|---|
| Call `land` from an ordinary wallet, or through the proxy from another reactive contract | Reverts | `test_land_revertsForNonProxy`, `test_land_revertsForWrongRvm` |
| Adopt a withdrawal that was never proven | Reverts, and a forced landing reports `NotYet` | `test_forged_adoptReverts_landNotYet` |
| Flood one tick with 500 stale entries | Bounded tick drains them, and later jobs still go out | `test_audit_500StaleEntries_drain_laterJobDispatched` |
| Re-prove someone's withdrawal to reset its clock | Desk walks up to 5 proofs and uses one that is ready | `test_audit_reproveGrief_stillLands` |
| Make the bridge say "not yet" for days | Retries with no limit, at most 6 hours apart | `test_retriesForever_neverGivesUp` |
| Spam `adopt` to skip the backoff | Ignored once a job has been dispatched | `test_audit_adoptSpam_noEffect_jobKeepsRetrying` |
| Drain the gas budget with 1 wei withdrawals | Filtered before anything is stored | `test_audit_oneWeiWithdrawalIgnored` |
| Let the proof arrive before the message | Proof time is kept, and it schedules when the message arrives | `test_proofBeforeMessage` |
| Top up a Desk that owes the callback proxy | Debt is paid in the same transaction and never reverts | `test_topUp_paysDebt_andNeverReverts` |
| Run Unichain's real callback with the real gas budget | Lands with margin | [`SpacefillDeskUnichain.fork.t.sol`](contracts/test/SpacefillDeskUnichain.fork.t.sol) |

After deploying, I had the live site audited against the chain the same way. It caught the page calling normal waiting periods "stuck", and treating a dead RPC as "nothing is stuck". Both are fixed.

## Run the tests

```bash
git clone --recurse-submodules https://github.com/Techkeyy/spacefill
cd spacefill/contracts
forge test
```

**49 tests pass across 6 suites** (2026-12-03, forge 1.7.1). 18 of them fork Sepolia at pinned blocks and replay real withdrawals through the real bridge contracts. They use a public archive RPC by default; set `SEPOLIA_RPC` to use your own, which must serve historical state. [CI](https://github.com/Techkeyy/spacefill/actions/workflows/ci.yml) runs the suite and the page build on every push.

The page reads the chains directly and has no backend:

```bash
cd web
pnpm install
pnpm dev
```

## The problem, with numbers

| Measurement | Result | Recompute it |
|---|---|---|
| Base mainnet, last 120 days: proven more than 3 days ago, never finalized | **712**, median 39 days | `python census/stuck.py <mainnet-rpc> 0x49048044D57e1C92A77f79988d21Fa8fAF74E97e 120 5000 stuck.json`, then `python census/ages.py <mainnet-rpc> census/base_main.json 1796205600` for the ages |
| Base Sepolia, last 30 days: same test | 92 | `python census/stuck.py <sepolia-rpc> 0x49f53e41452C74589E85cA1677426Ba426459e85 30 5000 stuck.json` |
| Base and Unichain Sepolia, right now | Read live | [Stuck right now](https://spacefill.vercel.app/app?tab=stuck). Refresh its snapshot with `cd web && node scripts/stuck.mjs all 14` |

Snapshot taken 2026-12-02 10:00 UTC, saved in [`census/base_main.json`](census/base_main.json). The counts move every day, and the scripts read the chain head when you run them.

I also simulated finishing a random 40 of the 712 from a stranger's address ([`census/simfin.py`](census/simfin.py), [`census/value.py`](census/value.py)). 16 would succeed today, holding about 0.069 ETH plus 5,371 USDT and other tokens. Another 8 revert because the recipient is an EIP-7702 account whose code rejects the call. So the typical forgotten withdrawal is small, and it is somebody's.

**The mainnet numbers show the size of the problem. Spacefill runs on testnet and has not touched those withdrawals.**

## Honest limits

- **You still prove it yourself.** Proving needs an off-chain Merkle proof that a reactive contract cannot build.
- **The automatic path has not landed one yet.** See [above](#the-automatic-path-nobody-pressed-anything). The bridge opens around 2026-12-07.
- **A landing can be late.** The wait is one tick (about 18 minutes) when a job is due. If earlier attempts were too soon, retries are up to 6 hours apart, plus one tick.
- **It runs on funded pools, not for free.** Each Desk pays callback gas from a pool anyone can top up. Each Reactive contract burns roughly 2 to 5 lREACT a day. If a Desk pool is empty, jobs wait. If a Reactive contract runs dry, events it misses may be lost, and Rescue is the way to bring those back.
- **A job can outlive its withdrawal.** If the Reactive contract misses the `WithdrawalFinalized` event, it keeps asking every 6 hours and the Desk answers `AlreadyLanded`. This wastes gas and harms nothing. Closing on `AlreadyLanded` is the fix for the next deploy.
- **The two pairs are not identical.** Base runs commit `05763a5` with 600k callback headroom, and a replay of its landings fails with 30k less gas. Unichain runs the current source with 1M. I kept the Base pair because its automatic withdrawals are in flight.
- **Out of scope:** direct withdrawals to contracts or EIP-7702 accounts, ETH below 0.001, relays over 768 bytes, and anything not sent by the standard messenger. ERC-20 withdrawals through the standard bridge are in scope, but I have not landed one.
- **Testnet only.**

## Deployed contracts

| Contract | Base pair | Unichain pair |
|---|---|---|
| `SpacefillReactive` on Lasna (5318007) | [`0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F`](https://lasna.reactscan.net/address/0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F) | [`0xa110f023eb33341F0c9f626d5C52d6fB968BF123`](https://lasna.reactscan.net/address/0xa110f023eb33341F0c9f626d5C52d6fB968BF123) |
| `SpacefillDesk` on Sepolia (11155111) | [`0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB`](https://sepolia.etherscan.io/address/0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB) | [`0x90aFacd82E5D1D8671fd0831710430B1e2627153`](https://sepolia.etherscan.io/address/0x90aFacd82E5D1D8671fd0831710430B1e2627153) |
| Bridge portal it finishes on (existing) | [`0x49f53e41452C74589E85cA1677426Ba426459e85`](https://sepolia.etherscan.io/address/0x49f53e41452C74589E85cA1677426Ba426459e85) | [`0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD`](https://sepolia.etherscan.io/address/0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD) |
| Extra wait before the first try | none | 7 days, Unichain's proof maturity |

Both use the Reactive callback proxy on Sepolia, [`0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4`](https://sepolia.etherscan.io/address/0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4). The first Unichain pair (`0x902408aaDEa5F908a081d398c4Ec9aebf83E39Ad`, `0x27048012b63ab022B938388918C09CAd8efB965D`) is retired. It has no withdraw function, so its small testnet pool stays there.

<details>
<summary><b>Deploy your own pair</b></summary>

You need Foundry, Sepolia ETH, and lREACT. The Lasna faucet on Sepolia is `0x9b9BB25f1A81078C544C829c5EB7822d747Cf434`: call `request(address)` with ETH, and 1 ETH gives 100 lREACT.

```bash
cd spacefill/contracts
export PK=<your testnet private key>

PORTAL=0x49f53e41452C74589E85cA1677426Ba426459e85
MESSENGER=0xC34855F4De64F1840e5686e64278da901e261f20   # L1CrossDomainMessenger
PROXY=0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4        # Reactive callback proxy on Sepolia
CRON=0xe20b31294d84c3661ddc8f423abb9c70310d0cf172aa2714ead78029b325e3f4  # Cron1000

# 1. Lasna: (l2ChainId, l1ChainId, portal, l1Messenger, cronTopic, grace)
forge create src/SpacefillReactive.sol:SpacefillReactive \
  --rpc-url https://lasna-rpc.rnk.dev/ --private-key $PK --broadcast --value 3ether \
  --constructor-args 84532 11155111 $PORTAL $MESSENGER $CRON 0
# note the address as REACTIVE

# 2. Sepolia: (proxy, reactive, portal, l1Messenger), with the gas pool as value
forge create src/SpacefillDesk.sol:SpacefillDesk \
  --rpc-url https://ethereum-sepolia-rpc.publicnode.com --private-key $PK --broadcast --value 0.005ether \
  --constructor-args $PROXY $REACTIVE $PORTAL $MESSENGER
# note the address as DESK

# 3. Connect them, once
cast send $REACTIVE "setDesk(address)" $DESK --rpc-url https://lasna-rpc.rnk.dev/ --private-key $PK
```

For Unichain Sepolia use `PORTAL=0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD`, `MESSENGER=0x448A37330A60494E666F6DD60aD48d930AEbA381`, chain id `1301` and grace `604800`.

Then set `reactive`, `desk` and `deskDeployBlock` in [`web/src/config.ts`](web/src/config.ts). Top up a Desk by sending it Sepolia ETH.

</details>

## Layout

| Path | Job |
|---|---|
| [`contracts/src/SpacefillReactive.sol`](contracts/src/SpacefillReactive.sol) | Lasna: tracks withdrawals, schedules, requests callbacks |
| [`contracts/src/SpacefillDesk.sol`](contracts/src/SpacefillDesk.sol) | Sepolia: authenticated callback target that finalizes through the bridge |
| [`contracts/src/SpacefillRules.sol`](contracts/src/SpacefillRules.sol) | Scope rules shared by both contracts |
| [`contracts/test/`](contracts/test/) | Unit tests, audit regressions, forks of real Sepolia state |
| [`census/`](census/) | Scripts and saved data behind the numbers |
| [`scripts/prove.mjs`](scripts/prove.mjs) | How I proved my two test withdrawals |
| [`web/`](web/) | Static Vite and React page that reads the chains |

## License

[MIT](LICENSE), Techkeyy.
