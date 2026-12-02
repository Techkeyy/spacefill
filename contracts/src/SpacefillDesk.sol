// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { AbstractCallback } from "reactive-lib-omni/base/AbstractCallback.sol";
import { IPayable } from "reactive-lib-omni/interfaces/IPayable.sol";
import { IOptimismPortal, IL1Messenger, WithdrawalTransaction } from "./IOptimismPortal.sol";
import { L2_MESSENGER, MIN_PLAIN_VALUE, MAX_DATA } from "./SpacefillRules.sol";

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
    event Landed(bytes32 indexed hash, address target, uint256 value, bool delivered);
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

    /// @notice Sponsor pool top-up. Also settles any outstanding callback debt; never reverts because of it.
    receive() external payable override {
        emit ToppedUp(msg.sender, msg.value);
        try _SERVICE_PROVIDER.debt(address(this)) returns (uint256 owed) {
            if (owed > 0 && address(this).balance >= owed) {
                (bool ok,) = payable(address(_SERVICE_PROVIDER)).call{ value: owed }("");
                ok; // a failed payment is retried on the next top-up or by coverDebt()
            }
        } catch { }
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

        // Anyone can re-prove, so the newest submitter may not be finalizable yet. Try the newest, then the
        // oldest, then walk down from the second newest; at most 5 distinct candidates.
        uint256[5] memory candidates;
        uint256 count;
        candidates[count++] = n - 1;
        if (n > 1) candidates[count++] = 0;
        for (uint256 i = n - 1; i > 1 && count < 5; i--) {
            candidates[count++] = i - 1;
        }

        address prover;
        bool found;
        bytes memory lastReason;
        for (uint256 i; i < count && !found; i++) {
            address candidate = portal.proofSubmitters(hash, candidates[i]);
            try portal.checkWithdrawal(hash, candidate) {
                prover = candidate;
                found = true;
            } catch (bytes memory reason) {
                lastReason = reason;
            }
        }
        if (!found) {
            emit NotYet(hash, lastReason);
            return;
        }

        try portal.finalizeWithdrawalTransactionExternalProof(wtx, prover) {
            emit Landed(hash, wtx.target, wtx.value, _delivered(wtx));
        } catch (bytes memory reason) {
            emit Blocked(hash, reason);
        }
    }

    /// @dev Plain ETH is paid by the portal itself. A messenger relay can fail and be replayed later, so ask the
    ///      messenger whether the message (v1 hash = keccak256 of the relayMessage calldata) actually succeeded.
    function _delivered(WithdrawalTransaction calldata wtx) internal view returns (bool) {
        if (wtx.target != l1Messenger) return true;
        try IL1Messenger(l1Messenger).successfulMessages(keccak256(wtx.data)) returns (bool ok) {
            return ok;
        } catch {
            return false;
        }
    }

    /// @notice In scope: a relay from the L2 messenger to the L1 messenger with bounded data (a failed relay is
    ///         replayable, so finalizing is safe), or plain ETH of a meaningful amount to a code-less account
    ///         (EIP-7702-delegated EOAs have code and are excluded).
    function inScope(WithdrawalTransaction calldata wtx) public view returns (bool) {
        if (wtx.target == l1Messenger) return wtx.sender == L2_MESSENGER && wtx.data.length <= MAX_DATA;
        return wtx.data.length == 0 && wtx.target.code.length == 0 && wtx.value >= MIN_PLAIN_VALUE;
    }

    function hashOf(WithdrawalTransaction calldata wtx) public pure returns (bytes32) {
        return keccak256(abi.encode(wtx.nonce, wtx.sender, wtx.target, wtx.value, wtx.gasLimit, wtx.data));
    }
}
