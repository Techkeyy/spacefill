// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { AbstractReactive } from "reactive-lib-omni/base/AbstractReactive.sol";
import { ISystemContract } from "reactive-lib-omni/interfaces/ISystemContract.sol";
import { WithdrawalTransaction } from "./IOptimismPortal.sol";
import { SpacefillDesk } from "./SpacefillDesk.sol";

/// @title SpacefillReactive
/// @notice Lasna contract that tracks OP-stack withdrawals and asks the Sepolia Desk to finalize them once proven.
contract SpacefillReactive is AbstractReactive {
    enum Status { None, Seen, Scheduled, Closed }

    struct Job {
        uint256 nonce;
        address sender;
        address target;
        uint256 value;
        uint256 gasLimit;
        bytes data;
        uint64 readyAt;
        uint8 attempts;
        Status status;
    }

    // keccak256 of the event signatures.
    uint256 internal constant MESSAGE_PASSED_TOPIC = 0x02a52367d10742d8032712c1bb8e0144ff1ec5ffda1ed7d70bb05a2744955054;
    uint256 internal constant PROVEN_TOPIC = 0x798f9f13695f8f045aa5f80ed8efebb695f3c7fe65da381969f2f28bf3c60b97;
    uint256 internal constant FINALIZED_TOPIC = 0xdb5c7652857aa163daadd670e116628fb42e869d8ac4251ef8971d9e5727df1b;
    uint256 internal constant ADOPTED_TOPIC =
        uint256(keccak256("Adopted(bytes32,address,uint256,address,address,uint256,uint256,bytes)"));

    address internal constant L2_MESSAGE_PASSER = 0x4200000000000000000000000000000000000016;
    address internal constant L2_MESSENGER = 0x4200000000000000000000000000000000000007;
    address internal constant CRON_EMITTER = 0x0000000000000000000000000000000000fffFfF;

    uint256 public constant SLOT = 600;
    uint256 public constant MAX_PER_TICK = 4;
    uint256 public constant MAX_SLOTS_PER_TICK = 100;
    uint8 public constant MAX_ATTEMPTS = 10;
    uint256 public constant MAX_BACKOFF = 6 hours;
    uint256 public constant MIN_CALLBACK_GAS = 400_000;
    uint256 public constant MAX_CALLBACK_GAS = 10_000_000;

    uint256 public constant REASON_FINALIZED = 1;
    uint256 public constant REASON_GAVE_UP = 2;

    uint256 public immutable l2ChainId;
    uint256 public immutable l1ChainId;
    address public immutable portal;
    address public immutable l1Messenger;
    uint256 public immutable cronTopic;
    uint64 public immutable grace;
    address public immutable owner;

    address public desk;

    mapping(bytes32 => Job) internal jobs;
    mapping(bytes32 => uint64) public provenAt;
    mapping(uint256 => bytes32[]) internal slots;
    uint256 public nextSlot;
    uint256 public nextIndex;

    error NotOwner();
    error DeskAlreadySet();

    event Tracked(bytes32 indexed hash);
    event Scheduled(bytes32 indexed hash, uint64 readyAt);
    event Dispatched(bytes32 indexed hash, uint8 attempts);
    event Closed(bytes32 indexed hash, uint256 reason);

    constructor(
        uint256 l2ChainId_,
        uint256 l1ChainId_,
        address portal_,
        address l1Messenger_,
        uint256 cronTopic_,
        uint64 grace_
    ) payable {
        l2ChainId = l2ChainId_;
        l1ChainId = l1ChainId_;
        portal = portal_;
        l1Messenger = l1Messenger_;
        cronTopic = cronTopic_;
        grace = grace_;
        owner = msg.sender;
        nextSlot = block.timestamp / SLOT;

        _subscribe(l2ChainId_, L2_MESSAGE_PASSER, MESSAGE_PASSED_TOPIC);
        _subscribe(l1ChainId_, portal_, PROVEN_TOPIC);
        _subscribe(l1ChainId_, portal_, FINALIZED_TOPIC);
        _subscribe(block.chainid, CRON_EMITTER, cronTopic_);
    }

    /// @notice Set the Desk once; subscribes to its `Adopted` events.
    function setDesk(address desk_) external {
        if (msg.sender != owner) revert NotOwner();
        if (desk != address(0)) revert DeskAlreadySet();
        desk = desk_;
        _subscribe(l1ChainId, desk_, ADOPTED_TOPIC);
    }

    function coverDebt() external {
        _coverDebt();
    }

    function getJob(bytes32 hash) external view returns (Job memory) {
        return jobs[hash];
    }

    function react(LogRecord calldata log) external onlySystem {
        uint256 topic0 = log.topic0;

        if (topic0 == cronTopic) {
            _tick();
        } else if (topic0 == MESSAGE_PASSED_TOPIC) {
            if (log.chainId == l2ChainId && log.contractAddress == L2_MESSAGE_PASSER) _onMessagePassed(log);
        } else if (log.chainId == l1ChainId) {
            if (topic0 == PROVEN_TOPIC && log.contractAddress == portal) {
                _onProven(bytes32(log.topic1));
            } else if (topic0 == FINALIZED_TOPIC && log.contractAddress == portal) {
                _onFinalized(bytes32(log.topic1));
            } else if (topic0 == ADOPTED_TOPIC && desk != address(0) && log.contractAddress == desk) {
                _onAdopted(log);
            }
        }
    }

    function _onMessagePassed(LogRecord calldata log) internal {
        address sender = address(uint160(log.topic2));
        address target = address(uint160(log.topic3));
        (uint256 value, uint256 gasLimit, bytes memory data, bytes32 hash) =
            abi.decode(log.data, (uint256, uint256, bytes, bytes32));

        bool messengerRelay = sender == L2_MESSENGER && target == l1Messenger;
        bool plainEth = data.length == 0 && value > 0;
        if (!messengerRelay && !plainEth) return;

        Job storage job = jobs[hash];
        if (job.status != Status.None) return;

        job.nonce = log.topic1;
        job.sender = sender;
        job.target = target;
        job.value = value;
        job.gasLimit = gasLimit;
        job.data = data;
        job.status = Status.Seen;
        emit Tracked(hash);

        if (provenAt[hash] != 0) _schedule(hash, uint64(block.timestamp));
    }

    function _onProven(bytes32 hash) internal {
        Job storage job = jobs[hash];
        if (job.status == Status.Seen) {
            _schedule(hash, uint64(block.timestamp) + grace);
        } else if (job.status == Status.None && provenAt[hash] == 0) {
            provenAt[hash] = uint64(block.timestamp);
        }
    }

    function _onAdopted(LogRecord calldata log) internal {
        bytes32 hash = bytes32(log.topic1);
        (uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes memory data) =
            abi.decode(log.data, (uint256, address, address, uint256, uint256, bytes));
        if (keccak256(abi.encode(nonce, sender, target, value, gasLimit, data)) != hash) return;

        Job storage job = jobs[hash];
        if (job.status == Status.Closed) return;
        if (job.status == Status.Scheduled && job.readyAt <= block.timestamp) return;

        if (job.status == Status.None) {
            job.nonce = nonce;
            job.sender = sender;
            job.target = target;
            job.value = value;
            job.gasLimit = gasLimit;
            job.data = data;
            emit Tracked(hash);
        }
        _schedule(hash, uint64(block.timestamp));
    }

    function _onFinalized(bytes32 hash) internal {
        Job storage job = jobs[hash];
        if (job.status == Status.None || job.status == Status.Closed) return;
        job.status = Status.Closed;
        emit Closed(hash, REASON_FINALIZED);
    }

    function _schedule(bytes32 hash, uint64 readyAt) internal {
        Job storage job = jobs[hash];
        job.status = Status.Scheduled;
        job.readyAt = readyAt;
        slots[readyAt / SLOT].push(hash);
        emit Scheduled(hash, readyAt);
    }

    /// @dev Walks due buckets from the cursor and dispatches at most MAX_PER_TICK jobs. A slot is left behind
    ///      only once it is fully in the past and exhausted, so jobs added to the current slot are never missed.
    function _tick() internal {
        uint256 dispatched;
        uint256 scanned;
        uint256 slot = nextSlot;
        uint256 index = nextIndex;

        while (slot * SLOT <= block.timestamp && scanned < MAX_SLOTS_PER_TICK) {
            bytes32[] storage bucket = slots[slot];
            while (index < bucket.length) {
                bytes32 hash = bucket[index];
                Job storage job = jobs[hash];

                // Stale entry: closed, or rescheduled into another slot since this entry was pushed.
                if (job.status != Status.Scheduled || job.readyAt / SLOT != slot) {
                    index++;
                    continue;
                }
                if (job.readyAt > block.timestamp) break;
                if (dispatched == MAX_PER_TICK) break;

                index++;
                dispatched++;
                _dispatch(hash, job);
            }

            if (index < bucket.length) break;
            if ((slot + 1) * SLOT > block.timestamp) break;

            delete slots[slot];
            slot++;
            index = 0;
            scanned++;
        }

        nextSlot = slot;
        nextIndex = index;
    }

    function _dispatch(bytes32 hash, Job storage job) internal {
        WithdrawalTransaction memory wtx = WithdrawalTransaction({
            nonce: job.nonce,
            sender: job.sender,
            target: job.target,
            value: job.value,
            gasLimit: job.gasLimit,
            data: job.data
        });

        // The proxy withholds ~200k (extra gas + payment budget); the portal needs gasLimit * 64/63 for the call.
        uint256 gas = wtx.gasLimit + wtx.gasLimit / 63 + 500_000;
        if (gas < MIN_CALLBACK_GAS) gas = MIN_CALLBACK_GAS;
        if (gas > MAX_CALLBACK_GAS || wtx.gasLimit > MAX_CALLBACK_GAS) gas = MAX_CALLBACK_GAS;

        // The network overwrites the first argument with this contract's address.
        bytes memory payload = abi.encodeWithSelector(SpacefillDesk.land.selector, address(0), wtx);
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: l1ChainId,
                recipient: desk,
                gasLimit: uint64(gas),
                payload: payload
            })
        );

        uint8 attempts = job.attempts + 1;
        job.attempts = attempts;
        emit Dispatched(hash, attempts);

        if (attempts >= MAX_ATTEMPTS) {
            job.status = Status.Closed;
            emit Closed(hash, REASON_GAVE_UP);
            return;
        }

        uint256 backoff = SLOT << (attempts - 1);
        if (backoff > MAX_BACKOFF) backoff = MAX_BACKOFF;
        _schedule(hash, uint64(block.timestamp + backoff));
    }

    function _subscribe(uint256 chainId, address emitter, uint256 topic0) internal {
        SYSTEM.subscribe(chainId, emitter, topic0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }
}
