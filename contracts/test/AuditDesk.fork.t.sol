// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test, console } from "forge-std/Test.sol";
import { Vm } from "forge-std/Vm.sol";
import { IPayable } from "reactive-lib-omni/interfaces/IPayable.sol";
import { SpacefillDesk } from "../src/SpacefillDesk.sol";
import { IOptimismPortal, WithdrawalTransaction } from "../src/IOptimismPortal.sol";

interface IPortalProven {
    function provenWithdrawals(bytes32, address) external view returns (address, uint64);
}

interface IGame {
    function status() external view returns (uint8);
    function createdAt() external view returns (uint64);
}

/// @notice Audit reproductions on a Sepolia fork, real stranger withdrawal 0xa6f7177f...
contract AuditDeskForkTest is Test {
    uint256 constant FORK_BLOCK = 12258737;
    address payable constant PROXY = payable(0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4);
    address constant PORTAL = 0x49f53e41452C74589E85cA1677426Ba426459e85;
    address constant L1_MESSENGER = 0xC34855F4De64F1840e5686e64278da901e261f20;
    address constant RECIPIENT = 0xB76856DCf880cc58a2b1D97edc3dc07216D2CFA7;
    address constant ORIGINAL_PROVER = 0xB76856DCf880cc58a2b1D97edc3dc07216D2CFA7;
    bytes32 constant HASH = 0xa6f7177fe34e29953a3bdd3a1689faa5535d0843672cdeee3b31b3f3300a9f8a;
    // Fresh, still IN_PROGRESS dispute game (DGF index 31650) that a griefer can prove against.
    address constant FRESH_GAME = 0x14f398C538Df8521FF09C8717D8617d33bcD998b;

    event Landed(bytes32 indexed hash, address target, uint256 value, bool delivered);
    event NotYet(bytes32 indexed hash, bytes reason);
    event Blocked(bytes32 indexed hash, bytes reason);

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

    /// @dev Writes exactly the state OptimismPortal2.proveWithdrawalTransaction writes (lines 412-416 of the
    ///      verified v6.0.0 source): provenWithdrawals[hash][msg.sender] = (game, now); proofSubmitters[hash].push(msg.sender).
    ///      Slots are discovered with vm.record so nothing about the layout is assumed.
    function _simulateReprove(address griefer, address game) internal {
        // provenWithdrawals[hash][griefer] slot: read the getter for griefer and take the last slot read.
        vm.record();
        IPortalProven(PORTAL).provenWithdrawals(HASH, griefer);
        (bytes32[] memory reads,) = vm.accesses(PORTAL);
        bytes32 pwSlot = reads[reads.length - 1];
        vm.store(PORTAL, pwSlot, bytes32((uint256(block.timestamp) << 160) | uint256(uint160(game))));

        // proofSubmitters[hash] length slot.
        vm.record();
        uint256 n = IOptimismPortal(PORTAL).numProofSubmitters(HASH);
        (reads,) = vm.accesses(PORTAL);
        bytes32 lenSlot = reads[reads.length - 1];
        assertEq(uint256(vm.load(PORTAL, lenSlot)), n, "length slot");
        vm.store(PORTAL, lenSlot, bytes32(n + 1));
        bytes32 elem = bytes32(uint256(keccak256(abi.encode(lenSlot))) + n);
        vm.store(PORTAL, elem, bytes32(uint256(uint160(griefer))));

        assertEq(IOptimismPortal(PORTAL).numProofSubmitters(HASH), n + 1);
        assertEq(IOptimismPortal(PORTAL).proofSubmitters(HASH, n), griefer);
        (address g, uint64 ts) = IPortalProven(PORTAL).provenWithdrawals(HASH, griefer);
        assertEq(g, game);
        assertEq(ts, block.timestamp);
    }

    /// A permissionless re-prove against a fresh (unresolved) game makes the newest submitter unfinalizable, but
    /// the Desk now tries other submitters and lands with the original proof.
    function test_audit_reproveGrief_stillLands() public {
        assertEq(IGame(FRESH_GAME).status(), 0, "fresh game in progress");
        assertLt(IGame(FRESH_GAME).createdAt(), block.timestamp);
        IOptimismPortal(PORTAL).checkWithdrawal(HASH, ORIGINAL_PROVER); // original proof is finalizable

        _simulateReprove(makeAddr("griefer"), FRESH_GAME);
        assertEq(IOptimismPortal(PORTAL).numProofSubmitters(HASH), 2);
        vm.expectRevert(); // the griefer's proof is not finalizable
        IOptimismPortal(PORTAL).checkWithdrawal(HASH, makeAddr("griefer"));

        uint256 before_ = RECIPIENT.balance;
        vm.expectEmit(true, false, false, true, address(desk));
        emit Landed(HASH, L1_MESSENGER, _real().value, true);
        vm.prank(PROXY);
        desk.land(reactive, _real());
        assertTrue(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
        assertEq(RECIPIENT.balance - before_, _real().value);
    }

    /// Several griefers: the original (index 0) is still found (newest, then oldest, then downward).
    function test_audit_reproveGrief_manyGriefers() public {
        for (uint256 i; i < 6; i++) {
            _simulateReprove(makeAddr(string(abi.encodePacked("griefer", i))), FRESH_GAME);
        }
        assertEq(IOptimismPortal(PORTAL).numProofSubmitters(HASH), 7);
        vm.expectEmit(true, false, false, true, address(desk));
        emit Landed(HASH, L1_MESSENGER, _real().value, true);
        vm.prank(PROXY);
        desk.land(reactive, _real());
        assertTrue(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
    }

    /// When no candidate is finalizable the Desk reports NotYet with the last revert reason.
    function test_audit_noFinalizableSubmitter_notYet() public {
        // Remove the original proof by pointing the only submitter at a fresh game.
        address griefer = makeAddr("griefer");
        _simulateReprove(griefer, FRESH_GAME);
        // Overwrite the original submitter's proof with the fresh game too.
        vm.record();
        IPortalProven(PORTAL).provenWithdrawals(HASH, ORIGINAL_PROVER);
        (bytes32[] memory reads,) = vm.accesses(PORTAL);
        vm.store(
            PORTAL,
            reads[reads.length - 1],
            bytes32((uint256(block.timestamp) << 160) | uint256(uint160(FRESH_GAME)))
        );
        vm.recordLogs();
        vm.prank(PROXY);
        desk.land(reactive, _real());
        Vm.Log[] memory logs = vm.getRecordedLogs();
        assertEq(logs.length, 1);
        assertEq(logs[0].topics[0], NotYet.selector);
        assertFalse(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
    }

    /// Gas: the reactive contract requests L + L/31 + 1M; the proxy withholds ~200k. The real withdrawal must
    /// land with requested - 200k, and still with requested - 500k (margin for extra proof submitters).
    function test_audit_gasThreshold_realWithdrawal() public {
        WithdrawalTransaction memory w = _real();
        bytes memory cd = abi.encodeCall(SpacefillDesk.land, (reactive, w));
        uint256 requested = w.gasLimit + w.gasLimit / 31 + 1_000_000;
        uint256 delivered = requested - 200_000;

        uint256 lo = 300_000;
        uint256 hi = 2_000_000;
        while (hi - lo > 500) {
            uint256 mid = (lo + hi) / 2;
            (bool fin,,) = _tryLand(cd, mid);
            if (fin) hi = mid;
            else lo = mid;
        }
        console.log("requested callback gas:", requested);
        console.log("min gas into land() that finalizes:", hi);
        console.log("gas the Desk receives (requested - 200k):", delivered);
        console.log("margin:", delivered - hi);

        (bool fin, bool paid, uint256 used) = _tryLand(cd, delivered);
        console.log("land gas used at requested - 200k:", used);
        assertTrue(fin, "lands at requested - 200k");
        assertTrue(paid, "recipient paid at requested - 200k");

        (fin, paid, used) = _tryLand(cd, requested - 500_000);
        assertTrue(fin, "lands at requested - 500k");
        assertTrue(paid, "recipient paid at requested - 500k");

        // Sweep around the threshold: whenever finalized, recipient must have been paid (no success=false burn).
        for (uint256 g = hi - 20_000; g < hi + 200_000; g += 2_500) {
            (fin, paid,) = _tryLand(cd, g);
            if (fin) assertTrue(paid, "finalized but relayed message did not pay recipient");
        }
    }

    function _tryLand(bytes memory cd, uint256 g) internal returns (bool fin, bool paid, uint256 used) {
        uint256 snap = vm.snapshotState();
        uint256 before_ = RECIPIENT.balance;
        vm.prank(PROXY);
        uint256 g0 = gasleft();
        (bool ok,) = address(desk).call{ gas: g }(cd);
        used = g0 - gasleft();
        fin = ok && IOptimismPortal(PORTAL).finalizedWithdrawals(HASH);
        paid = RECIPIENT.balance > before_;
        vm.revertToState(snap);
    }
}
