// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { ISystemContract } from "reactive-lib-omni/interfaces/ISystemContract.sol";
import { IReactive } from "reactive-lib-omni/interfaces/IReactive.sol";
import { SpacefillReactive } from "../src/SpacefillReactive.sol";
import { SpacefillDesk } from "../src/SpacefillDesk.sol";
import { WithdrawalTransaction } from "../src/IOptimismPortal.sol";
import { MockSystem } from "./MockSystem.sol";

contract SpacefillReactiveTest is Test {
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
    uint256 constant SKIPPED_TOPIC = uint256(keccak256("Skipped(bytes32)"));
    uint256 constant ADOPTED_TOPIC =
        uint256(keccak256("Adopted(bytes32,address,uint256,address,address,uint256,uint256,bytes)"));
    uint64 constant GRACE = 120;

    event Tracked(bytes32 indexed hash);
    event Dispatched(bytes32 indexed hash, uint32 attempts);
    event Closed(bytes32 indexed hash, uint256 reason);

    SpacefillReactive r;
    MockSystem sys = MockSystem(payable(SYSTEM));
    address desk = makeAddr("desk");

    function setUp() public {
        vm.etch(SYSTEM, address(new MockSystem()).code);
        vm.warp(1_000_000);
        r = new SpacefillReactive(L2, L1, PORTAL, L1_MESSENGER, CRON_TOPIC, GRACE);
        r.setDesk(desk);
    }

    // ---- helpers ----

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

    function _plainEth(uint256 nonce) internal pure returns (WithdrawalTransaction memory) {
        return WithdrawalTransaction({
            nonce: nonce,
            sender: address(0xA11CE),
            target: address(0xB0B),
            value: 1 ether,
            gasLimit: 100_000,
            data: ""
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

    function _adoptedLog(address emitter, WithdrawalTransaction memory w)
        internal
        pure
        returns (IReactive.LogRecord memory l)
    {
        l = _l1Log(emitter, ADOPTED_TOPIC, _hash(w));
        l.topic2 = uint256(uint160(address(0xCAFE)));
        l.data = abi.encode(w.nonce, w.sender, w.target, w.value, w.gasLimit, w.data);
    }

    function _react(IReactive.LogRecord memory l) internal {
        vm.prank(SYSTEM);
        r.react(l);
    }

    function _cron() internal {
        IReactive.LogRecord memory l;
        l.chainId = block.chainid;
        l.contractAddress = CRON_EMITTER;
        l.topic0 = CRON_TOPIC;
        _react(l);
    }

    function _status(bytes32 h) internal view returns (SpacefillReactive.Status) {
        return r.getJob(h).status;
    }

    // ---- tests ----

    function test_constructor_subscriptions() public view {
        assertEq(sys.subCount(), 6); // passed, proven, finalized, cron (constructor) + adopted, skipped (setDesk)
        assertEq(sys.subAt(0).chainId, L2);
        assertEq(sys.subAt(0).emitter, L2_PASSER);
        assertEq(sys.subAt(0).topic0, MESSAGE_PASSED_TOPIC);
        assertEq(sys.subAt(1).topic0, PROVEN_TOPIC);
        assertEq(sys.subAt(2).topic0, FINALIZED_TOPIC);
        assertEq(sys.subAt(3).emitter, CRON_EMITTER);
        assertEq(sys.subAt(3).topic0, CRON_TOPIC);
        assertEq(sys.subAt(4).emitter, desk);
        assertEq(sys.subAt(4).chainId, L1);
        assertEq(sys.subAt(4).topic0, ADOPTED_TOPIC);
        assertEq(sys.subAt(5).emitter, desk);
        assertEq(sys.subAt(5).topic0, SKIPPED_TOPIC);
    }

    function test_setDesk_ownerOnly_once() public {
        SpacefillReactive fresh = new SpacefillReactive(L2, L1, PORTAL, L1_MESSENGER, CRON_TOPIC, GRACE);
        vm.prank(address(0xBAD));
        vm.expectRevert(SpacefillReactive.NotOwner.selector);
        fresh.setDesk(desk);
        fresh.setDesk(desk);
        vm.expectRevert(SpacefillReactive.DeskAlreadySet.selector);
        fresh.setDesk(desk);
    }

    function test_react_revertsForNonSystem() public {
        IReactive.LogRecord memory l = _passedLog(_relay(1));
        vm.expectRevert();
        r.react(l);
    }

    function test_messagePassed_inScopeTracked() public {
        WithdrawalTransaction memory a = _relay(1);
        WithdrawalTransaction memory b = _plainEth(2);
        vm.expectEmit(true, false, false, false, address(r));
        emit Tracked(_hash(a));
        _react(_passedLog(a));
        _react(_passedLog(b));
        assertEq(uint8(_status(_hash(a))), uint8(SpacefillReactive.Status.Seen));
        assertEq(uint8(_status(_hash(b))), uint8(SpacefillReactive.Status.Seen));
        assertEq(r.getJob(_hash(a)).value, 1 ether);
        assertEq(r.getJob(_hash(a)).data, a.data);
    }

    function test_messagePassed_outOfScopeIgnored() public {
        // Contract call with data, not a messenger relay.
        WithdrawalTransaction memory a = _plainEth(3);
        a.data = hex"deadbeef";
        // Zero-value plain withdrawal.
        WithdrawalTransaction memory b = _plainEth(4);
        b.value = 0;
        // Messenger sender but wrong L1 target.
        WithdrawalTransaction memory c = _relay(5);
        c.target = address(0x1234);
        _react(_passedLog(a));
        _react(_passedLog(b));
        _react(_passedLog(c));
        assertEq(uint8(_status(_hash(a))), uint8(SpacefillReactive.Status.None));
        assertEq(uint8(_status(_hash(b))), uint8(SpacefillReactive.Status.None));
        assertEq(uint8(_status(_hash(c))), uint8(SpacefillReactive.Status.None));
    }

    function test_messagePassed_wrongSourceIgnored() public {
        WithdrawalTransaction memory a = _relay(6);
        IReactive.LogRecord memory l = _passedLog(a);
        l.contractAddress = address(0xFEED);
        _react(l);
        assertEq(uint8(_status(_hash(a))), uint8(SpacefillReactive.Status.None));
    }

    function test_proven_schedulesAtNowPlusGrace() public {
        WithdrawalTransaction memory a = _relay(1);
        bytes32 h = _hash(a);
        _react(_passedLog(a));
        _react(_l1Log(PORTAL, PROVEN_TOPIC, h));
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Scheduled));
        assertEq(r.getJob(h).readyAt, block.timestamp + GRACE);
    }

    function test_proofBeforeMessage() public {
        WithdrawalTransaction memory a = _relay(1);
        bytes32 h = _hash(a);
        _react(_l1Log(PORTAL, PROVEN_TOPIC, h));
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.None));
        assertEq(r.provenAt(h), block.timestamp);
        vm.warp(block.timestamp + 30);
        _react(_passedLog(a));
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Scheduled));
        assertEq(r.getJob(h).readyAt, block.timestamp + GRACE);
        _cron();
        assertEq(sys.callbackCount(), 0);
        vm.warp(block.timestamp + GRACE);
        _cron();
        assertEq(sys.callbackCount(), 1);
    }

    function test_cron_beforeReady_noCallback_afterReady_oneCallback() public {
        WithdrawalTransaction memory a = _relay(1);
        bytes32 h = _hash(a);
        _react(_passedLog(a));
        _react(_l1Log(PORTAL, PROVEN_TOPIC, h));

        _cron();
        assertEq(sys.callbackCount(), 0);
        vm.warp(block.timestamp + GRACE - 1);
        _cron();
        assertEq(sys.callbackCount(), 0);

        vm.warp(block.timestamp + 1);
        vm.expectEmit(true, false, false, true, address(r));
        emit Dispatched(h, 1);
        _cron();
        assertEq(sys.callbackCount(), 1);

        ISystemContract.CallbackConfiguration_V_1_0 memory cb = sys.callbackAt(0);
        assertEq(cb.chainId, L1);
        assertEq(cb.recipient, desk);
        assertEq(uint256(cb.gasLimit), 1_206_451);
        assertEq(bytes4(cb.payload), SpacefillDesk.land.selector);

        bytes memory args = new bytes(cb.payload.length - 4);
        for (uint256 i; i < args.length; i++) {
            args[i] = cb.payload[i + 4];
        }
        (address rvmPlaceholder, WithdrawalTransaction memory w) = abi.decode(args, (address, WithdrawalTransaction));
        assertEq(rvmPlaceholder, address(0));
        assertEq(_hash(w), h);

        // Rescheduled for retry, not sent again on the same tick time.
        _cron();
        assertEq(sys.callbackCount(), 1);
    }

    function test_callbackGas_minimumAndLarge() public {
        WithdrawalTransaction memory a = _plainEth(1);
        a.gasLimit = 10;
        WithdrawalTransaction memory b = _plainEth(2);
        b.gasLimit = 1_000_000;
        _react(_adoptedLog(desk, a));
        _react(_adoptedLog(desk, b));
        _cron();
        assertEq(sys.callbackAt(0).gasLimit, 1_000_010);
        assertEq(uint256(sys.callbackAt(1).gasLimit), 2_032_258);
    }

    function test_retryBackoff_reschedules() public {
        WithdrawalTransaction memory a = _plainEth(1);
        bytes32 h = _hash(a);
        _react(_adoptedLog(desk, a));
        uint256 expectedBackoff = 600;
        for (uint8 i = 1; i <= 4; i++) {
            _cron();
            assertEq(sys.callbackCount(), i);
            assertEq(r.getJob(h).attempts, i);
            assertEq(r.getJob(h).readyAt, block.timestamp + expectedBackoff);
            // Not due yet.
            _cron();
            assertEq(sys.callbackCount(), i);
            vm.warp(block.timestamp + expectedBackoff);
            expectedBackoff *= 2;
        }
    }

    function test_backoff_cappedAtSixHours() public {
        WithdrawalTransaction memory a = _plainEth(1);
        bytes32 h = _hash(a);
        _react(_adoptedLog(desk, a));
        for (uint8 i = 1; i <= 8; i++) {
            _cron();
            uint256 expected = uint256(600) * (2 ** (i - 1));
            if (expected > 6 hours) expected = 6 hours;
            assertEq(r.getJob(h).readyAt, block.timestamp + expected);
            vm.warp(block.timestamp + expected);
        }
    }

    function test_finalized_closesJob_laterCronSendsNothing() public {
        WithdrawalTransaction memory a = _relay(1);
        bytes32 h = _hash(a);
        _react(_passedLog(a));
        _react(_l1Log(PORTAL, PROVEN_TOPIC, h));
        vm.expectEmit(true, false, false, true, address(r));
        emit Closed(h, 1);
        _react(_l1Log(PORTAL, FINALIZED_TOPIC, h));
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Closed));
        vm.warp(block.timestamp + 1 days);
        _cron();
        assertEq(sys.callbackCount(), 0);
    }

    function test_finalized_afterDispatch_stopsRetries() public {
        WithdrawalTransaction memory a = _plainEth(1);
        bytes32 h = _hash(a);
        _react(_adoptedLog(desk, a));
        _cron();
        assertEq(sys.callbackCount(), 1);
        _react(_l1Log(PORTAL, FINALIZED_TOPIC, h));
        vm.warp(block.timestamp + 1 days);
        _cron();
        assertEq(sys.callbackCount(), 1);
    }

    function test_adopted_onlyFromDesk() public {
        WithdrawalTransaction memory a = _plainEth(1);
        bytes32 h = _hash(a);

        _react(_adoptedLog(address(0xBAD), a));
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.None));

        IReactive.LogRecord memory wrongChain = _adoptedLog(desk, a);
        wrongChain.chainId = L2;
        _react(wrongChain);
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.None));

        IReactive.LogRecord memory forged = _adoptedLog(desk, a);
        forged.topic1 = uint256(keccak256("other"));
        _react(forged);
        assertEq(uint8(_status(forged.topic1 == 0 ? h : bytes32(forged.topic1))), uint8(SpacefillReactive.Status.None));

        _react(_adoptedLog(desk, a));
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Scheduled));
        assertEq(r.getJob(h).readyAt, block.timestamp);
        _cron();
        assertEq(sys.callbackCount(), 1);
    }

    function test_adopted_pullsForwardGracePeriod() public {
        WithdrawalTransaction memory a = _relay(1);
        bytes32 h = _hash(a);
        _react(_passedLog(a));
        _react(_l1Log(PORTAL, PROVEN_TOPIC, h));
        assertEq(r.getJob(h).readyAt, block.timestamp + GRACE);
        _react(_adoptedLog(desk, a));
        assertEq(r.getJob(h).readyAt, block.timestamp);
        _cron();
        assertEq(sys.callbackCount(), 1);
        // The stale grace-slot entry must not dispatch a second time.
        vm.warp(block.timestamp + GRACE);
        _cron();
        assertEq(sys.callbackCount(), 1);
    }

    function test_maxPerTick_fourFourTwo() public {
        for (uint256 i = 1; i <= 10; i++) {
            _react(_adoptedLog(desk, _plainEth(i)));
        }
        uint256 g0 = gasleft();
        _cron();
        emit log_named_uint("cron tick gas (4 dispatches, mock stores payloads)", g0 - gasleft());
        assertEq(sys.callbackCount(), 4);
        _cron();
        assertEq(sys.callbackCount(), 8);
        _cron();
        assertEq(sys.callbackCount(), 10);
        _cron();
        assertEq(sys.callbackCount(), 10);
    }

    function test_retriesForever_neverGivesUp() public {
        WithdrawalTransaction memory a = _plainEth(1);
        bytes32 h = _hash(a);
        _react(_adoptedLog(desk, a));
        for (uint32 i = 1; i <= 30; i++) {
            _cron();
            assertEq(sys.callbackCount(), i);
            assertEq(r.getJob(h).attempts, i);
            assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Scheduled));
            assertLe(r.getJob(h).readyAt - block.timestamp, 6 hours);
            vm.warp(block.timestamp + 6 hours);
        }
    }

    function test_skipped_fromDesk_closesJob() public {
        WithdrawalTransaction memory a = _plainEth(1);
        bytes32 h = _hash(a);
        _react(_adoptedLog(desk, a));
        _cron();
        IReactive.LogRecord memory l = _l1Log(address(0xBAD), SKIPPED_TOPIC, h);
        _react(l); // not from the desk
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Scheduled));
        l.contractAddress = desk;
        vm.expectEmit(true, false, false, true, address(r));
        emit Closed(h, 2);
        _react(l);
        assertEq(uint8(_status(h)), uint8(SpacefillReactive.Status.Closed));
        vm.warp(block.timestamp + 1 days);
        _cron();
        assertEq(sys.callbackCount(), 1);
    }

    function test_adoptSpam_afterDispatch_ignored() public {
        WithdrawalTransaction memory a = _plainEth(1);
        _react(_adoptedLog(desk, a));
        _cron();
        assertEq(sys.callbackCount(), 1);
        for (uint256 i; i < 10; i++) {
            _react(_adoptedLog(desk, a));
            _cron();
        }
        assertEq(sys.callbackCount(), 1);
    }

    function test_messagePassed_spamFilter() public {
        WithdrawalTransaction memory dust = _plainEth(1);
        dust.value = 1;
        _react(_passedLog(dust));
        assertEq(uint8(_status(_hash(dust))), uint8(SpacefillReactive.Status.None));

        WithdrawalTransaction memory min = _plainEth(2);
        min.value = 0.001 ether;
        _react(_passedLog(min));
        assertEq(uint8(_status(_hash(min))), uint8(SpacefillReactive.Status.Seen));

        // Sender is not the L2 messenger.
        WithdrawalTransaction memory forgedRelay = _relay(3);
        forgedRelay.sender = address(0xBAD);
        _react(_passedLog(forgedRelay));
        assertEq(uint8(_status(_hash(forgedRelay))), uint8(SpacefillReactive.Status.None));
    }

    function test_cron_afterLongIdle_catchesUp() public {
        WithdrawalTransaction memory a = _plainEth(1);
        _react(_adoptedLog(desk, a));
        vm.warp(block.timestamp + 3 days);
        _cron();
        assertEq(sys.callbackCount(), 1);
    }
}
