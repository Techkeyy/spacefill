// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice The OP-stack withdrawal transaction, as emitted by L2ToL1MessagePasser and proven on L1.
struct WithdrawalTransaction {
    uint256 nonce;
    address sender;
    address target;
    uint256 value;
    uint256 gasLimit;
    bytes data;
}

/// @notice The slice of the L1 OptimismPortal that Spacefill touches.
interface IOptimismPortal {
    function finalizeWithdrawalTransactionExternalProof(WithdrawalTransaction calldata tx_, address proofSubmitter_) external;

    function checkWithdrawal(bytes32 withdrawalHash_, address proofSubmitter_) external view;

    function finalizedWithdrawals(bytes32 withdrawalHash_) external view returns (bool);

    function numProofSubmitters(bytes32 withdrawalHash_) external view returns (uint256);

    function proofSubmitters(bytes32 withdrawalHash_, uint256 index_) external view returns (address);
}

/// @notice The slice of the L1 CrossDomainMessenger that Spacefill reads.
interface IL1Messenger {
    function successfulMessages(bytes32 messageHash_) external view returns (bool);
}
