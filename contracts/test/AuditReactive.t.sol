// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test, console } from "forge-std/Test.sol";
import { IReactive } from "reactive-lib-omni/interfaces/IReactive.sol";
import { ISystemContract } from "reactive-lib-omni/interfaces/ISystemContract.sol";
import { SpacefillReactive } from "../src/SpacefillReactive.sol";
import { WithdrawalTransaction } from "../src/IOptimismPortal.sol";
import { MockSystem } from "./MockSystem.sol";

/// @dev Gas-neutral system mock: does not store callback payloads (the recording mock adds ~250k per callback).
contract CheapSystem {
    uint256 public callbacks;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external { }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 calldata) external {
        callbacks++;
    }

    function debt(address) external pure returns (uint256) {
        return 0;
    }

    receive() external payable { }
}

/// @notice Audit reproductions for SpacefillReactive (unit, mock system contract).
contract AuditReactiveTest is Test {
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant PORTAL = 0x49f53e41452C74589E85cA1677426Ba426459e85;
    address constant L1_MESSENGER = 0xC34855F4De64F1840e5686e64278da901e261f20;
    address constant L2_MESSENGER = 0x4200000000000000000000000000000000000007;
    address constant L2_PASSER = 0x4200000000000000000000000000000000000016;
    address constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;
    uint256 constant L2 = 84532;
    uint256 constant L1 = 11155111;
    uint256 constant CRON_TOPIC = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;
    uint256 constant MESSAGE_PASSED_TOPIC = 0x02a52367d10742d8032712c1bb8e0144ff1ec5ffda1ed7d70bb05a2744955054;
    uint256 constant PROVEN_TOPIC = 0x798f9f13695f8f045aa5f80ed8efebb695f3c7fe65da381969f2f28bf3c60b97;
    uint256 constant FINALIZED_TOPIC = 0xdb5c7652857aa163daadd670e116628fb42e869d8ac4251ef8971d9e5727df1b;
    uint256 constant ADOPTED_TOPIC =
        uint256(keccak256("Adopted(bytes32,address,uint256,address,address,uint256,uint256,bytes)"));
    uint64 constant GRACE = 120;

    SpacefillReactive r;
    MockSystem sys = MockSystem(payable(SYSTEM));
    address desk = makeAddr("desk");

    function setUp() public {
        vm.etch(SYSTEM, address(new MockSystem()).code);
        vm.warp(1_800_000); // slot-aligned (3000 * 600)
        r = new SpacefillReactive(L2, L1, PORTAL, L1_MESSENGER, CRON_TOPIC, GRACE);
        r.setDesk(desk);
    }

    function _relay(uint256 nonce) internal pure returns (WithdrawalTransaction memory) {
        return WithdrawalTransaction({
            nonce: nonce,
            sender: L2_MESSENGER,
            target: L1_MESSENGER,
            value: 1 ether,
            gasLimit: 200_000,
            data: hex"d764ad0b1234"
        });
    }

    function _hash(WithdrawalTransaction memory w) internal pure returns (bytes32) {
        return keccak256(abi.encode(w.nonce, w.sender, w.target, w.value, w.gasLimit, w.data));
    }

    function _passedLog(WithdrawalTransaction memory w) internal pure returns (IReactive.LogRecord memory l) {
        l.chainId = L2;
        l.contractAddress = L2_PASSER;
        l.topic0 = MESSAGE_PASSED_TOPIC;
        l.topic1 = w.nonce;
        l.topic2 = uint256(uint160(w.sender));
        l.topic3 = uint256(uint160(w.target));
        l.data = abi.encode(w.value, w.gasLimit, w.data, _hash(w));
    }

    function _l1Log(address emitter, uint256 topic0, bytes32 hash) internal pure returns (IReactive.LogRecord memory l) {
        l.chainId = L1;
        l.contractAddress = emitter;
        l.topic0 = topic0;
        l.topic1 = uint256(hash);
    }

    function _adoptedLog(WithdrawalTransaction memory w) internal view returns (IReactive.LogRecord memory l) {
        l = _l1Log(desk, ADOPTED_TOPIC, _hash(w));
        l.topic2 = uint256(uint160(address(0xBAD)));
        l.data = abi.encode(w.nonce, w.sender, w.target, w.value, w.gasLimit, w.data);
    }

    function _react(IReactive.LogRecord memory l) internal {
        vm.prank(SYSTEM);
        r.react(l);
    }

    function _cronLog() internal view returns (IReactive.LogRecord memory l) {
        l.chainId = block.chainid;
        l.contractAddress = CRON_EMITTER;
        l.topic0 = CRON_TOPIC;
    }

    function _cron() internal {
        _react(_cronLog());
    }

    /// Gas of a cron tick measured as a cold, standalone call.
    function _cronGas() internal returns (uint256 used) {
        vm.cool(address(r));
        vm.cool(SYSTEM);
        IReactive.LogRecord memory l = _cronLog();
        vm.prank(SYSTEM);
        uint256 g = gasleft();
        r.react(l);
        used = g - gasleft();
    }

    // F1 (fixed): adopt spam can no longer burn attempts or close the job; retries continue with backoff.
    function test_audit_adoptSpam_noEffect_jobKeepsRetrying() public {
        WithdrawalTransaction memory w = _relay(1);
        bytes32 h = _hash(w);

        for (uint256 i; i < 10; i++) {
            _react(_adoptedLog(w)); // griefer calls Desk.adopt each tick
            _cron();
            vm.warp(block.timestamp + 120); // Cron100 cadence
        }
        // Dispatch at t0 and, after the 600s backoff, once more. Never one per tick.
        assertEq(sys.callbackCount(), 2, "adopt spam does not bypass backoff");
        assertEq(uint8(r.getJob(h).status), uint8(SpacefillReactive.Status.Scheduled));

        // Much later the job is still alive and retried (no permanent give-up).
        vm.warp(block.timestamp + 7 days);
        _cron();
        assertEq(sys.callbackCount(), 3, "still retried after a week");
        assertEq(uint8(r.getJob(h).status), uint8(SpacefillReactive.Status.Scheduled));
    }

    // F2 (fixed): a proven withdrawal whose game resolves ~120h later is still retried past that point.
    function test_audit_retryWindow_survivesGameResolution() public {
        WithdrawalTransaction memory w = _relay(2);
        bytes32 h = _hash(w);
        _react(_passedLog(w));
        _react(_l1Log(PORTAL, PROVEN_TOPIC, h));
        uint256 provenTs = block.timestamp;

        uint256 lastDispatch;
        while (block.timestamp < provenTs + 6 days) {
            vm.warp(block.timestamp + 120);
            uint256 before_ = sys.callbackCount();
            _cron();
            if (sys.callbackCount() > before_) lastDispatch = block.timestamp;
        }
        assertEq(uint8(r.getJob(h).status), uint8(SpacefillReactive.Status.Scheduled), "never gives up");
        console.log("hours from proof to last dispatch:", (lastDispatch - provenTs) / 3600);
        assertGt(lastDispatch - provenTs, 120 hours, "still retrying after a ~120h game resolves");
    }

    // F3 (fixed): tick gas is bounded by ENTRY_BUDGET no matter how many stale entries sit in a slot.
    function test_audit_tickGas_boundedWithStaleEntries() public {
        vm.etch(SYSTEM, address(new CheapSystem()).code);
        uint256[4] memory ns = [uint256(20), 60, 120, 200];
        for (uint256 k; k < ns.length; k++) {
            uint256 snap = vm.snapshotState();
            uint256 n = ns[k];
            for (uint256 i; i < n; i++) {
                WithdrawalTransaction memory w = _relay(1000 + i);
                _react(_adoptedLog(w));
                _react(_l1Log(PORTAL, FINALIZED_TOPIC, _hash(w)));
            }
            vm.warp(block.timestamp + 600); // slot now fully in the past
            uint256 used = _cronGas();
            console.log("stale entries:", n, "tick gas:", used);
            assertLt(used, 900_000);
            vm.revertToState(snap);
        }
    }

    /// 500 stale entries in one slot drain over several ticks, each under 900k gas, and a later job still dispatches.
    function test_audit_500StaleEntries_drain_laterJobDispatched() public {
        vm.etch(SYSTEM, address(new CheapSystem()).code);
        for (uint256 i; i < 500; i++) {
            WithdrawalTransaction memory w = _relay(20_000 + i);
            _react(_adoptedLog(w));
            _react(_l1Log(PORTAL, FINALIZED_TOPIC, _hash(w)));
        }
        WithdrawalTransaction memory later = _relay(777_777);
        _react(_adoptedLog(later)); // same slot, behind 500 stale entries
        vm.warp(block.timestamp + 600);

        uint256 maxUsed;
        uint256 ticks;
        while (r.getJob(_hash(later)).attempts == 0 && ticks < 40) {
            uint256 used = _cronGas();
            if (used > maxUsed) maxUsed = used;
            ticks++;
        }
        console.log("ticks to drain 500 stale + dispatch:", ticks, "max tick gas:", maxUsed);
        assertLt(maxUsed, 900_000);
        assertGt(ticks, 1);
        assertEq(r.getJob(_hash(later)).attempts, 1, "later job dispatched");
    }

    /// Worst case: a tick with 4 dispatches of 1024-byte relays plus the rest of the entry budget.
    function test_audit_worstCaseTick_gas() public {
        vm.etch(SYSTEM, address(new CheapSystem()).code);
        for (uint256 i; i < 80; i++) {
            WithdrawalTransaction memory w = _relay(30_000 + i);
            w.data = new bytes(1024);
            _react(_adoptedLog(w));
        }
        vm.warp(block.timestamp + 600);
        uint256 maxUsed;
        for (uint256 t; t < 20; t++) {
            uint256 used = _cronGas();
            if (used > maxUsed) maxUsed = used;
        }
        console.log("worst-case tick gas (4 dispatches, 1024-byte data):", maxUsed);
        assertLt(maxUsed, 900_000);
    }

    // F4 (fixed): dust withdrawals are not tracked.
    function test_audit_oneWeiWithdrawalIgnored() public {
        WithdrawalTransaction memory w = WithdrawalTransaction({
            nonce: 7, sender: address(0xBAD), target: address(0xBAD), value: 1, gasLimit: 0, data: ""
        });
        _react(_passedLog(w));
        assertEq(uint8(r.getJob(_hash(w)).status), uint8(SpacefillReactive.Status.None));
    }

    /// With the 900k cap enforced, 160 live jobs never brick the tick and a later job is still dispatched.
    function test_audit_tickNeverStalls_under900kCap() public {
        vm.etch(SYSTEM, address(new CheapSystem()).code);
        uint256 n = 160;
        for (uint256 i; i < n; i++) {
            _react(_adoptedLog(_relay(9000 + i)));
        }
        vm.warp(block.timestamp + 600);
        uint256 fails;
        for (uint256 t; t < n / 4 + 20; t++) {
            vm.cool(address(r));
            vm.prank(SYSTEM);
            (bool ok,) = address(r).call{ gas: 900_000 }(abi.encodeCall(r.react, (_cronLog())));
            if (!ok) fails++;
            vm.warp(block.timestamp + 1);
        }
        vm.warp(block.timestamp + 6 hours);
        WithdrawalTransaction memory w = _relay(99_999);
        _react(_adoptedLog(w));
        for (uint256 t; t < 400 && r.getJob(_hash(w)).attempts == 0; t++) {
            vm.cool(address(r));
            vm.prank(SYSTEM);
            (bool ok,) = address(r).call{ gas: 900_000 }(abi.encodeCall(r.react, (_cronLog())));
            if (!ok) fails++;
            vm.warp(block.timestamp + 120);
        }
        assertEq(fails, 0, "no tick runs out of gas");
        assertEq(r.getJob(_hash(w)).attempts, 1, "new job dispatched");
    }

    /// Messenger relays: 1024 bytes of data is tracked under the cap, 1025 is ignored.
    function test_audit_messengerSpam_boundedAndFiltered() public {
        WithdrawalTransaction memory ok1024 = _relay(70_000);
        ok1024.data = new bytes(1024);
        for (uint256 i; i < 1024; i++) ok1024.data[i] = 0x11;
        IReactive.LogRecord memory l = _passedLog(ok1024);
        vm.cool(address(r));
        vm.prank(SYSTEM);
        uint256 g = gasleft();
        (bool ok,) = address(r).call{ gas: 900_000 }(abi.encodeCall(r.react, (l)));
        uint256 used = g - gasleft();
        console.log("1024-byte relay track gas:", used);
        assertTrue(ok);
        assertLt(used, 900_000);
        assertEq(uint8(r.getJob(_hash(ok1024)).status), uint8(SpacefillReactive.Status.Seen));

        WithdrawalTransaction memory big = _relay(70_001);
        big.data = new bytes(1025);
        _react(_passedLog(big));
        assertEq(uint8(r.getJob(_hash(big)).status), uint8(SpacefillReactive.Status.None));

        WithdrawalTransaction memory dust = _relay(70_002);
        dust.target = address(0xB0B);
        dust.sender = address(0xA11CE);
        dust.data = "";
        dust.value = 1;
        _react(_passedLog(dust));
        assertEq(uint8(r.getJob(_hash(dust)).status), uint8(SpacefillReactive.Status.None));
    }
}
