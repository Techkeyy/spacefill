// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test, console } from "forge-std/Test.sol";
import { AbstractCallback } from "reactive-lib-omni/base/AbstractCallback.sol";
import { IPayable } from "reactive-lib-omni/interfaces/IPayable.sol";
import { ISystemContract } from "reactive-lib-omni/interfaces/ISystemContract.sol";
import { IReactive } from "reactive-lib-omni/interfaces/IReactive.sol";
import { SpacefillDesk } from "../src/SpacefillDesk.sol";
import { SpacefillReactive } from "../src/SpacefillReactive.sol";
import { IOptimismPortal, WithdrawalTransaction } from "../src/IOptimismPortal.sol";
import { MockSystem } from "./MockSystem.sol";

/// @notice Runs against a Sepolia fork with a REAL stranger withdrawal from Base Sepolia
///         (hash 0xa6f7177f..., proven by tx 0x92a0c264... at Sepolia block 12049556).
contract SpacefillDeskForkTest is Test {
    uint256 constant FORK_BLOCK = 12258690;
    address payable constant PROXY = payable(0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4);
    address constant PORTAL = 0x49f53e41452C74589E85cA1677426Ba426459e85;
    address constant L1_MESSENGER = 0xC34855F4De64F1840e5686e64278da901e261f20;
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant RECIPIENT = 0xB76856DCf880cc58a2b1D97edc3dc07216D2CFA7;
    bytes32 constant HASH = 0xa6f7177fe34e29953a3bdd3a1689faa5535d0843672cdeee3b31b3f3300a9f8a;
    uint256 constant CRON_TOPIC = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;
    uint256 constant MESSAGE_PASSED_TOPIC = 0x02a52367d10742d8032712c1bb8e0144ff1ec5ffda1ed7d70bb05a2744955054;
    uint256 constant PROVEN_TOPIC = 0x798f9f13695f8f045aa5f80ed8efebb695f3c7fe65da381969f2f28bf3c60b97;

    event Adopted(
        bytes32 indexed hash,
        address indexed by,
        uint256 nonce,
        address sender,
        address target,
        uint256 value,
        uint256 gasLimit,
        bytes data
    );
    event Landed(bytes32 indexed hash, address target, uint256 value, bool delivered);
    event AlreadyLanded(bytes32 indexed hash);
    event Skipped(bytes32 indexed hash);
    event NotYet(bytes32 indexed hash, bytes reason);
    event ToppedUp(address indexed from, uint256 amount);

    SpacefillDesk desk;
    address reactive = makeAddr("reactive");

    function setUp() public {
        vm.createSelectFork(vm.envOr("SEPOLIA_RPC", string("https://sepolia.gateway.tenderly.co")), FORK_BLOCK);
        desk = new SpacefillDesk(IPayable(PROXY), reactive, PORTAL, L1_MESSENGER);
    }

    function _real() internal pure returns (WithdrawalTransaction memory) {
        return WithdrawalTransaction({
            nonce: 1766847064778384329583297500742918515827483896875618958121606201292666268,
            sender: 0x4200000000000000000000000000000000000007,
            target: L1_MESSENGER,
            value: 1499994750000000000,
            gasLimit: 668851,
            data: hex"d764ad0b00010000000000000000000000000000000000000000000000000000000098570000000000000000000000004200000000000000000000000000000000000010000000000000000000000000fd0bf71f60660e2f608ed56e1659c450eb11312000000000000000000000000000000000000000000000000014d10d471eb36c00000000000000000000000000000000000000000000000000000000000005573000000000000000000000000000000000000000000000000000000000000000c000000000000000000000000000000000000000000000000000000000000000c41635f5fd000000000000000000000000b76856dcf880cc58a2b1d97edc3dc07216d2cfa7000000000000000000000000b76856dcf880cc58a2b1d97edc3dc07216d2cfa700000000000000000000000000000000000000000000000014d10d471eb36c000000000000000000000000000000000000000000000000000000000000000080000000000000000000000000000000000000000000000000000000000000000e737570657262726964676531303400000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"
        });
    }

    function _hash(WithdrawalTransaction memory w) internal pure returns (bytes32) {
        return keccak256(abi.encode(w.nonce, w.sender, w.target, w.value, w.gasLimit, w.data));
    }

    function test_realHashMatches() public view {
        assertEq(_hash(_real()), HASH);
        assertFalse(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
        assertEq(IOptimismPortal(PORTAL).numProofSubmitters(HASH), 1);
    }

    function test_land_finalizesRealWithdrawal() public {
        WithdrawalTransaction memory w = _real();
        uint256 before_ = RECIPIENT.balance;
        uint256 deskBefore = address(desk).balance;
        vm.expectEmit(true, false, false, true, address(desk));
        emit Landed(HASH, L1_MESSENGER, w.value, true);
        vm.prank(PROXY);
        uint256 g = gasleft();
        desk.land(reactive, w);
        g -= gasleft();
        console.log("land gas (real withdrawal)", g);

        assertTrue(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
        assertEq(RECIPIENT.balance - before_, w.value, "recipient received ETH through the bridge");
        assertEq(address(desk).balance, deskBefore, "desk never holds withdrawal value");
    }

    function test_land_twice_emitsAlreadyLanded() public {
        WithdrawalTransaction memory w = _real();
        vm.prank(PROXY);
        desk.land(reactive, w);
        vm.expectEmit(true, false, false, false, address(desk));
        emit AlreadyLanded(HASH);
        vm.prank(PROXY);
        desk.land(reactive, w);
    }

    function test_land_revertsForNonProxy() public {
        WithdrawalTransaction memory w = _real();
        vm.expectRevert();
        desk.land(reactive, w);
    }

    function test_land_revertsForWrongRvm() public {
        WithdrawalTransaction memory w = _real();
        vm.prank(PROXY);
        vm.expectRevert(abi.encodeWithSelector(AbstractCallback.CallbackNotAuthorized.selector, address(0xBEEF), reactive));
        desk.land(address(0xBEEF), w);
    }

    function test_forged_adoptReverts_landNotYet() public {
        WithdrawalTransaction memory w = _real();
        w.value += 1;
        bytes32 forged = _hash(w);
        vm.expectRevert(SpacefillDesk.NotProven.selector);
        desk.adopt(w);

        vm.expectEmit(true, false, false, true, address(desk));
        emit NotYet(forged, "");
        vm.prank(PROXY);
        desk.land(reactive, w);
        assertFalse(IOptimismPortal(PORTAL).finalizedWithdrawals(forged));
    }

    function test_adopt_realTuple_emitsAdopted() public {
        WithdrawalTransaction memory w = _real();
        address stranger = makeAddr("stranger");
        vm.expectEmit(true, true, false, true, address(desk));
        emit Adopted(HASH, stranger, w.nonce, w.sender, w.target, w.value, w.gasLimit, w.data);
        vm.prank(stranger);
        desk.adopt(w);
    }

    function test_adopt_afterFinalized_reverts() public {
        WithdrawalTransaction memory w = _real();
        vm.prank(PROXY);
        desk.land(reactive, w);
        vm.expectRevert(SpacefillDesk.AlreadyFinalized.selector);
        desk.adopt(w);
    }

    function test_outOfScope_skippedAndNotAdoptable() public {
        // Target is a contract that is not the messenger, with calldata: not safe to finalize for strangers.
        WithdrawalTransaction memory w = _real();
        w.target = PORTAL;
        w.data = hex"deadbeef";
        bytes32 h = _hash(w);
        assertFalse(desk.inScope(w));
        vm.expectRevert();
        desk.adopt(w);
        vm.expectEmit(true, false, false, false, address(desk));
        emit Skipped(h);
        vm.prank(PROXY);
        desk.land(reactive, w);
    }

    function test_inScope_rules() public {
        WithdrawalTransaction memory w = _real();
        assertTrue(desk.inScope(w), "messenger relay");
        w.sender = address(0xBAD);
        assertFalse(desk.inScope(w), "relay from the wrong L2 sender");
        w = _real();
        w.data = new bytes(1025);
        assertFalse(desk.inScope(w), "oversized relay");
        w.data = new bytes(1024);
        assertTrue(desk.inScope(w), "max-size relay");
        w = _real();
        w.target = makeAddr("eoa");
        w.data = "";
        assertTrue(desk.inScope(w), "plain ETH to EOA");
        w.value = 1;
        assertFalse(desk.inScope(w), "dust");
        w.value = 0.001 ether;
        assertTrue(desk.inScope(w), "minimum plain ETH");
        w.target = PORTAL;
        assertFalse(desk.inScope(w), "plain ETH to contract");
        w.target = makeAddr("delegated");
        vm.etch(w.target, abi.encodePacked(hex"ef0100", address(0xBEEF)));
        assertFalse(desk.inScope(w), "7702-delegated EOA");
    }

    function test_receive_topUp() public {
        uint256 deskBefore = address(desk).balance;
        address funder = makeAddr("funder");
        vm.deal(funder, 1 ether);
        vm.expectEmit(true, false, false, true, address(desk));
        emit ToppedUp(funder, 0.5 ether);
        vm.prank(funder);
        (bool ok,) = address(desk).call{ value: 0.5 ether }("");
        assertTrue(ok);
        assertEq(address(desk).balance - deskBefore, 0.5 ether);
    }

    /// @dev Full pipe: reactive reacts to the real L2 event + L1 proof + cron, records the callback, and the
    ///      recorded payload (first argument replaced with the reactive address) lands on the fork.
    function test_endToEnd_recordedPayloadLands() public {
        vm.etch(SYSTEM, address(new MockSystem()).code);
        vm.warp(block.timestamp + 1 days);
        SpacefillReactive r = new SpacefillReactive(84532, 11155111, PORTAL, L1_MESSENGER, CRON_TOPIC, 60);
        SpacefillDesk d = new SpacefillDesk(IPayable(PROXY), address(r), PORTAL, L1_MESSENGER);
        r.setDesk(address(d));

        WithdrawalTransaction memory w = _real();
        IReactive.LogRecord memory passed;
        passed.chainId = 84532;
        passed.contractAddress = 0x4200000000000000000000000000000000000016;
        passed.topic0 = MESSAGE_PASSED_TOPIC;
        passed.topic1 = w.nonce;
        passed.topic2 = uint256(uint160(w.sender));
        passed.topic3 = uint256(uint160(w.target));
        passed.data = abi.encode(w.value, w.gasLimit, w.data, HASH);
        vm.prank(SYSTEM);
        r.react(passed);

        IReactive.LogRecord memory proven;
        proven.chainId = 11155111;
        proven.contractAddress = PORTAL;
        proven.topic0 = PROVEN_TOPIC;
        proven.topic1 = uint256(HASH);
        vm.prank(SYSTEM);
        r.react(proven);

        IReactive.LogRecord memory cron;
        cron.chainId = block.chainid;
        cron.contractAddress = 0x0000000000000000000000000000000000fffFfF;
        cron.topic0 = CRON_TOPIC;
        vm.warp(block.timestamp + 61);
        vm.prank(SYSTEM);
        r.react(cron);

        MockSystem sys = MockSystem(payable(SYSTEM));
        assertEq(sys.callbackCount(), 1);
        ISystemContract.CallbackConfiguration_V_1_0 memory cb = sys.callbackAt(0);
        console.log("callback payload bytes", cb.payload.length);
        console.log("callback gas limit", cb.gasLimit);
        assertEq(cb.recipient, address(d));
        assertEq(cb.chainId, 11155111);

        // Emulate the network: overwrite the first argument (bytes 4..36) with the reactive contract address.
        bytes memory payload = cb.payload;
        bytes32 rvmWord = bytes32(uint256(uint160(address(r))));
        assembly {
            mstore(add(payload, 36), rvmWord)
        }

        uint256 before_ = RECIPIENT.balance;
        vm.expectEmit(true, false, false, true, address(d));
        emit Landed(HASH, L1_MESSENGER, w.value, true);
        vm.prank(PROXY);
        (bool ok,) = address(d).call{ gas: cb.gasLimit - 200_000 }(payload); // proxy withholds _extraGas 150k + _maxChargeGas 50k
        assertTrue(ok);
        assertTrue(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
        assertEq(RECIPIENT.balance - before_, w.value);
    }
}

contract SpacefillDeskDebtTest is Test {
    function test_topUp_paysDebt_andNeverReverts() public {
        address payable proxy = payable(makeAddr("proxy"));
        SpacefillDesk d = new SpacefillDesk(IPayable(proxy), makeAddr("rvm"), address(1), address(2));
        vm.mockCall(proxy, abi.encodeCall(IPayable.debt, (address(d))), abi.encode(0.1 ether));
        vm.deal(address(this), 1 ether);

        (bool ok,) = address(d).call{ value: 0.05 ether }(""); // balance < debt: just tops up
        assertTrue(ok);
        assertEq(address(d).balance, 0.05 ether);
        assertEq(proxy.balance, 0);

        (ok,) = address(d).call{ value: 0.2 ether }(""); // balance >= debt: pays it
        assertTrue(ok);
        assertEq(proxy.balance, 0.1 ether);
        assertEq(address(d).balance, 0.15 ether);

        vm.mockCallRevert(proxy, abi.encodeCall(IPayable.debt, (address(d))), "boom");
        (ok,) = address(d).call{ value: 0.01 ether }(""); // debt() reverting must not break top-ups
        assertTrue(ok);
    }
}
