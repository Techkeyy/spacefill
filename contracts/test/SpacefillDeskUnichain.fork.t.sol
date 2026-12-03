// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { IPayable } from "reactive-lib-omni/interfaces/IPayable.sol";
import { SpacefillDesk } from "../src/SpacefillDesk.sol";
import { IOptimismPortal, WithdrawalTransaction } from "../src/IOptimismPortal.sol";

/// @notice Same Desk, Unichain Sepolia settings (portal v6.1.0). Lands a REAL stranger
///         Unichain withdrawal (0xde2527d3..., 5.5730 ETH, proven by 0xe0fb4972...).
contract SpacefillDeskUnichainForkTest is Test {
    uint256 constant FORK_BLOCK = 12261351;
    address payable constant PROXY = payable(0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4);
    address constant PORTAL = 0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD;
    address constant L1_MESSENGER = 0x448A37330A60494E666F6DD60aD48d930AEbA381;
    bytes32 constant HASH = 0xde2527d37d8ffeb9acc322c8d5bd6d3aac5132dae35e13a5b90825acd083edc2;

    event Landed(bytes32 indexed hash, address target, uint256 value, bool delivered);
    event AlreadyLanded(bytes32 indexed hash);

    SpacefillDesk desk;
    address reactive = makeAddr("reactive");

    function setUp() public {
        vm.createSelectFork(vm.envOr("SEPOLIA_RPC", string("https://sepolia.gateway.tenderly.co")), FORK_BLOCK);
        desk = new SpacefillDesk(IPayable(PROXY), reactive, PORTAL, L1_MESSENGER);
    }

    function _real() internal pure returns (WithdrawalTransaction memory) {
        return WithdrawalTransaction({
            nonce: 1766847064778384329583297500742918515827483896875618958121606201294192131,
            sender: 0x4200000000000000000000000000000000000007,
            target: L1_MESSENGER,
            value: 5573024088126179637,
            gasLimit: 668851,
            data: hex"d764ad0b000100000000000000000000000000000000000000000000000000000017fdf20000000000000000000000004200000000000000000000000000000000000010000000000000000000000000ea58fca6849d79ead1f26608855c2d6407d54ce20000000000000000000000000000000000000000000000004d575be18974c935000000000000000000000000000000000000000000000000000000000005573000000000000000000000000000000000000000000000000000000000000000c000000000000000000000000000000000000000000000000000000000000000c41635f5fd0000000000000000000000004830764cb1252fc7553231e2fbf5b09961a29c590000000000000000000000004830764cb1252fc7553231e2fbf5b09961a29c590000000000000000000000000000000000000000000000004d575be18974c9350000000000000000000000000000000000000000000000000000000000000080000000000000000000000000000000000000000000000000000000000000000e7375706572627269646765744f3600000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000"
        });
    }

    function test_unichain_inScopeAndAdopt() public {
        WithdrawalTransaction memory w = _real();
        assertEq(desk.hashOf(w), HASH);
        assertTrue(desk.inScope(w));
        desk.adopt(w);
    }

    function test_unichain_landsRealWithdrawal() public {
        WithdrawalTransaction memory w = _real();
        vm.expectEmit(true, false, false, true, address(desk));
        emit Landed(HASH, L1_MESSENGER, w.value, true);
        // What SpacefillReactive requests, minus ~200k withheld by the proxy and 300k of margin. The first live
        // Unichain pair asked for only L + L/31 + 600k and was Blocked ("SafeCall: Not enough gas").
        uint256 budget = w.gasLimit + w.gasLimit / 31 + 1_000_000 - 500_000;
        vm.prank(PROXY);
        desk.land{ gas: budget }(reactive, w);
        assertTrue(IOptimismPortal(PORTAL).finalizedWithdrawals(HASH));
        vm.expectEmit(true, false, false, false, address(desk));
        emit AlreadyLanded(HASH);
        vm.prank(PROXY);
        desk.land(reactive, w);
    }
}
