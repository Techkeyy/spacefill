# Builder order 01 — Spacefill contracts + tests

**Authoritative status:** BUILDING — Phase 2/3. No contracts exist yet. Foundry project at `contracts/` with `lib/forge-std` and `lib/reactive-lib-omni` (v0.1.0, Omni API) installed. Old `reactive-lib` was removed on purpose — do NOT use it (legacy API: vm flag, 0x…fffFfF system, emit Callback).

**Goal of this pass:** implement two contracts and their tests, compile, and prove the Desk finalizes a REAL stranger withdrawal on a Sepolia fork. Stop before any deployment.

## Background (read once)
OP-stack withdrawals: L2 `MessagePassed` → user proves on L1 → wait → anyone may call `finalizeWithdrawalTransactionExternalProof(tx, proofSubmitter)` on the L1 OptimismPortal; funds go to `tx.target`. Spacefill does the last step automatically via Reactive Network (Omni): a reactive contract on Lasna listens to events and requests callbacks to our Desk on Sepolia.

### Fixed facts (verified on chain 2026-12-02 — do not change)
- Sepolia chain id 11155111; Base Sepolia 84532; Lasna 5318007.
- Base Sepolia OptimismPortal (on Sepolia): `0x49f53e41452C74589E85cA1677426Ba426459e85` (v6.0.0, proofMaturityDelaySeconds 0).
  - `finalizeWithdrawalTransactionExternalProof((uint256 nonce,address sender,address target,uint256 value,uint256 gasLimit,bytes data) _tx, address _proofSubmitter)`
  - `checkWithdrawal(bytes32 _withdrawalHash, address _proofSubmitter) view` (reverts if not finalizable)
  - `finalizedWithdrawals(bytes32) view returns (bool)`
  - `numProofSubmitters(bytes32) view returns (uint256)`, `proofSubmitters(bytes32,uint256) view returns (address)`
  - Withdrawal hash = `keccak256(abi.encode(nonce, sender, target, value, gasLimit, data))`.
  - Events: `WithdrawalProvenExtension1(bytes32 indexed withdrawalHash, address indexed proofSubmitter)` topic0 `0x798f9f13695f8f045aa5f80ed8efebb695f3c7fe65da381969f2f28bf3c60b97`; `WithdrawalFinalized(bytes32 indexed withdrawalHash, bool success)` topic0 `0xdb5c7652857aa163daadd670e116628fb42e869d8ac4251ef8971d9e5727df1b`.
- Base Sepolia L1CrossDomainMessenger (on Sepolia): `0xC34855F4De64F1840e5686e64278da901e261f20`.
- L2: L2ToL1MessagePasser `0x4200000000000000000000000000000000000016`; L2CrossDomainMessenger `0x4200000000000000000000000000000000000007`.
  - `MessagePassed(uint256 indexed nonce, address indexed sender, address indexed target, uint256 value, uint256 gasLimit, bytes data, bytes32 withdrawalHash)` topic0 `0x02a52367d10742d8032712c1bb8e0144ff1ec5ffda1ed7d70bb05a2744955054`.
- Reactive Omni: system contract `0x8888888888888888888888888888888888888888` (`SYSTEM` in AbstractReactive), `react(LogRecord)` is `onlySystem`. LogRecord fields: `chainId, contractAddress, topic0..topic3, data, blockNumber, opCode, blockHash, txHash, logIndex`. Callbacks: `SYSTEM.requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0({chainId, recipient, gasLimit, payload}))`. The network overwrites the FIRST payload argument (an address) with the reactive contract's address → callback functions take `address` first; encode `address(0)` placeholder. Min callback gas 100k. Max reactive tx gas 900k.
- Cron on Lasna: subscribe `(block.chainid, 0x0000000000000000000000000000000000fffFfF, CRON_TOPIC, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE)`. Cron100 topic0 `0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70` (~every 2 min). Make the cron topic a constructor arg.
- Sepolia callback proxy: `0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4`. Callback contracts: inherit `AbstractCallback(IPayable proxy, address reactiveContract)`; guard with BOTH `onlyServiceProvider` and `onlyCallbackSender(rvm)`. Read the omni lib sources in `lib/reactive-lib-omni/src` for exact names (e.g. `_onlyServiceProvider`, `_coverDebt`) — expose `function coverDebt() external { _coverDebt(); }` if needed. Constructors that take `--value` must be `payable`.

## Contract 1: `src/SpacefillDesk.sol` (Sepolia)
Inherits AbstractCallback. Immutable `portal`, `l1Messenger`.
- `constructor(IPayable proxy, address reactive, address portal, address l1Messenger) payable`
- `adopt(WithdrawalTransaction calldata wtx)`: anyone. Compute hash. Require proven (`numProofSubmitters>0`), not finalized, and in scope. Emit `Adopted(bytes32 indexed hash, address indexed by, uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes data)`.
- `land(address rvm, WithdrawalTransaction calldata wtx) external onlyServiceProvider onlyCallbackSender(rvm)`:
  1. hash; if finalized → emit `AlreadyLanded(hash)`; return.
  2. if out of scope → emit `Skipped(hash)`; return.
  3. n = numProofSubmitters; if 0 → `NotYet(hash, "")`; return. prover = proofSubmitters(hash, n-1).
  4. `try portal.checkWithdrawal(hash, prover)` catch (bytes r) → emit `NotYet(hash, r)`; return.
  5. `try portal.finalizeWithdrawalTransactionExternalProof(wtx, prover)` → emit `Landed(hash, wtx.target, wtx.value)`; catch (bytes r) → emit `Blocked(hash, r)`.
  Never revert after auth (so the job's retry logic, not a revert, handles failures).
- Scope rule (`inScope`): `wtx.target == l1Messenger` (messenger relays are replayable on failure, so finalizing is always safe) OR (`wtx.data.length == 0 && wtx.target.code.length == 0`) (plain ETH to an EOA; EIP-7702-delegated EOAs have code and are excluded). Make it a public view.
- `receive()` payable = sponsor pool top-up (emit `ToppedUp(from, amount)`). Pool pays the proxy via the inherited `pay()` mechanism. Desk has NO other way to move ETH and never receives withdrawal value.
- A view `status(WithdrawalTransaction)` is NOT needed; frontend reads the portal directly.

## Contract 2: `src/SpacefillReactive.sol` (Lasna)
Inherits AbstractReactive. Constructor `payable`, args: `uint256 l2ChainId, uint256 l1ChainId, address portal, address l1Messenger, uint256 cronTopic, uint64 grace`. Owner = deployer. Subscribes in constructor to: L2 MessagePassed (l2ChainId, 0x…16); L1 WithdrawalProvenExtension1 (portal); L1 WithdrawalFinalized (portal); cron.
- `setDesk(address desk)` owner-only, once: store and subscribe to Desk `Adopted` topic on l1ChainId.
- Jobs: `mapping(bytes32 => Job)`; Job holds the withdrawal tuple, `uint64 readyAt`, `uint8 attempts`, `Status status` (None, Seen, Scheduled, Closed). Also `mapping(bytes32 => uint64) provenAt` for proofs that arrive before the L2 event.
- Scheduling by time buckets: `SLOT = 600` seconds. `mapping(uint256 slot => bytes32[])`. Cursor `(nextSlot, nextIndex)` so a cron tick only touches due buckets. Process at most `MAX_PER_TICK = 6` jobs per tick; leave the rest for the next tick. A job is scheduled into slot `readyAt / SLOT`; when the cursor reaches a slot with `slot*SLOT <= block.timestamp`, process it. Use `block.timestamp` everywhere (rule: timers must use timestamps).
- react():
  - MessagePassed: decode; filter: (sender == L2 messenger 0x…07 && target == l1Messenger) OR (data empty && value > 0). Store as Seen; emit `Tracked(hash)`. If `provenAt[hash] != 0` schedule now.
  - ProvenExtension1: hash = topic1. If job Seen → schedule at `block.timestamp + grace`. Else record `provenAt`.
  - Adopted (from desk only — check `contractAddress == desk`): store tuple, schedule at `block.timestamp` (adopted ones are already proven and the user asked).
  - WithdrawalFinalized: mark Closed (reason Landed/finalized); emit `Closed(hash, 1)`.
  - Cron: dispatch due jobs: skip Closed; request callback to desk on l1ChainId with `gasLimit = max(400_000, wtx.gasLimit + 350_000)` and payload `abi.encodeWithSelector(SpacefillDesk.land.selector, address(0), wtx)`; `attempts++`; emit `Dispatched(hash, attempts)`; if `attempts >= 10` mark Closed (reason GaveUp, emit) else reschedule at `now + backoff` where backoff = 600s * 2^(attempts-1), capped at 6 hours. (Rescheduling on every dispatch is the retry mechanism: if the callback is NotYet/Blocked/undelivered, the job is tried again; WithdrawalFinalized closes it.)
- `getJob(bytes32)` view. `coverDebt()` external. Contract holds lREACT for its own reactive txs.
- Keep it simple. No upgradeability, no pausing, no extra features.

## Tests (`test/`)
1. `SpacefillDesk.fork.t.sol` — Sepolia fork (`vm.createSelectFork(vm.envOr("SEPOLIA_RPC", string("https://sepolia.gateway.tenderly.co")))`, pin a block number you record). Use a REAL stranger withdrawal that is proven and finalizable. Get one: in `../census/base_sep.json` keys are withdrawal hashes, value[3] is the L1 prove tx hash; decode the prove tx input with `cast calldata-decode "proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])"`. Known finalizable now: hashes starting `0xa6f7177f`, `0x0d455b25`, `0x98835ba9`, `0xd59ff55b`. Hardcode the tuple in the test.
   - land via prank as proxy with rvm = reactive → `Landed` + portal `finalizedWithdrawals == true` + recipient effect visible (messenger relay event or balance).
   - land again → `AlreadyLanded`.
   - non-proxy caller reverts; proxy with wrong rvm reverts.
   - forged tuple (change value) → adopt reverts (not proven); land emits NotYet.
   - adopt real tuple → emits Adopted with exact fields.
   - out-of-scope tuple (target contract, data non-empty, not messenger) → adopt reverts / land Skipped.
   - top-up via receive emits ToppedUp.
2. `SpacefillReactive.t.sol` — unit tests with a mock system contract `vm.etch`ed at 0x8888…8888 that records `requestCallbackV_1_0` calls and accepts `subscribe`. Prank `react()` as 0x8888…8888. Cover: MessagePassed in scope tracked / out of scope ignored; Proven → scheduled at now+grace; cron before ready → no callback; cron after → exactly one callback with correct chainId, recipient, gasLimit, and payload decodable as land(address,tuple); retry backoff reschedules; Finalized closes → later cron sends nothing; Adopted only accepted from desk; MAX_PER_TICK respected with 10 due jobs (6 then 4); proof-before-message path; GaveUp after 10 attempts; react from non-system reverts.
3. Also an end-to-end test that pipes the reactive's recorded callback payload into the Desk on the fork (prank proxy, call desk with the recorded payload after replacing first arg with the reactive address) and sees Landed. This proves payload compatibility.

## Required evidence in your report
- `forge build` and `forge test -vv` output summary (counts, names, pass/fail), the fork block number, gas used by `land` on the real withdrawal (from test gas report), payload byte size of the callback.
- File list. Any deviation from this order and why.

## Forbidden
- No deployments, no broadcast, no private keys, do not read `.env`.
- Do not edit `director.md`, `census/`, or anything outside `contracts/`.
- Do not add Claude/AI co-author anything. Do not git commit.

## Stop conditions
- STOP and report if the omni lib API differs from this order in a way that changes the design (e.g. no requestCallbackV_1_0).
- STOP if the real withdrawal cannot be finalized on the fork (report the revert data).
