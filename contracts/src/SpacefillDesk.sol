// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { AbstractCallback } from "reactive-lib-omni/base/AbstractCallback.sol";
import { IPayable } from "reactive-lib-omni/interfaces/IPayable.sol";
import { IOptimismPortal, WithdrawalTransaction } from "./IOptimismPortal.sol";

/// @title SpacefillDesk
/// @notice L1 (Sepolia) callback target that finalizes proven OP-stack withdrawals on behalf of their owners.
/// @dev Only the Reactive callback proxy, relaying our reactive contract, can call `land`. The Desk never holds
///      withdrawal value: the portal pays `tx.target` directly. The ETH balance is only the callback-gas sponsor pool.
contract SpacefillDesk is AbstractCallback {
    IOptimismPortal public immutable portal;
    address public immutable l1Messenger;

    error NotProven();
    error AlreadyFinalized();
    error OutOfScope();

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
    event Landed(bytes32 indexed hash, address target, uint256 value);
    event AlreadyLanded(bytes32 indexed hash);
    event Skipped(bytes32 indexed hash);
    event NotYet(bytes32 indexed hash, bytes reason);
    event Blocked(bytes32 indexed hash, bytes reason);
    event ToppedUp(address indexed from, uint256 amount);

    constructor(IPayable proxy, address reactive, address portal_, address l1Messenger_)
        payable
        AbstractCallback(proxy, reactive)
    {
        portal = IOptimismPortal(portal_);
        l1Messenger = l1Messenger_;
    }

    /// @notice Sponsor pool top-up.
    receive() external payable override {
        emit ToppedUp(msg.sender, msg.value);
    }

    /// @notice Pay any outstanding callback debt to the proxy out of the sponsor pool.
    function coverDebt() external {
        _coverDebt();
    }

    /// @notice Ask Spacefill to finalize a withdrawal that is already proven.
    function adopt(WithdrawalTransaction calldata wtx) external {
        bytes32 hash = hashOf(wtx);
        if (portal.numProofSubmitters(hash) == 0) revert NotProven();
        if (portal.finalizedWithdrawals(hash)) revert AlreadyFinalized();
        if (!inScope(wtx)) revert OutOfScope();
        emit Adopted(hash, msg.sender, wtx.nonce, wtx.sender, wtx.target, wtx.value, wtx.gasLimit, wtx.data);
    }

    /// @notice Callback entry point. Never reverts after authentication, so failures are handled by the reactive retry loop.
    /// @param rvm Reactive contract address, injected by the network over the first argument.
    function land(address rvm, WithdrawalTransaction calldata wtx) external onlyServiceProvider onlyCallbackSender(rvm) {
        bytes32 hash = hashOf(wtx);

        if (portal.finalizedWithdrawals(hash)) {
            emit AlreadyLanded(hash);
            return;
        }
        if (!inScope(wtx)) {
            emit Skipped(hash);
            return;
        }

        uint256 n = portal.numProofSubmitters(hash);
        if (n == 0) {
            emit NotYet(hash, "");
            return;
        }
        address prover = portal.proofSubmitters(hash, n - 1);

        try portal.checkWithdrawal(hash, prover) {}
        catch (bytes memory reason) {
            emit NotYet(hash, reason);
            return;
        }

        try portal.finalizeWithdrawalTransactionExternalProof(wtx, prover) {
            emit Landed(hash, wtx.target, wtx.value);
        } catch (bytes memory reason) {
            emit Blocked(hash, reason);
        }
    }

    /// @notice Messenger relays are replayable on failure, so finalizing them is always safe. Plain ETH to a
    ///         code-less account is safe too (EIP-7702 delegated EOAs have code and are excluded).
    function inScope(WithdrawalTransaction calldata wtx) public view returns (bool) {
        return wtx.target == l1Messenger || (wtx.data.length == 0 && wtx.target.code.length == 0);
    }

    function hashOf(WithdrawalTransaction calldata wtx) public pure returns (bytes32) {
        return keccak256(abi.encode(wtx.nonce, wtx.sender, wtx.target, wtx.value, wtx.gasLimit, wtx.data));
    }
}
