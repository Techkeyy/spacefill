// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ISystemContract } from "reactive-lib-omni/interfaces/ISystemContract.sol";

/// @dev Etched at 0x8888...8888 in tests. Records subscriptions and callback requests.
contract MockSystem {
    struct Sub {
        uint256 chainId;
        address emitter;
        uint256 topic0;
    }

    Sub[] internal subs;
    ISystemContract.CallbackConfiguration_V_1_0[] internal callbacks;

    function subscribe(uint256 chainId, address emitter, uint256 topic0, uint256, uint256, uint256) external {
        subs.push(Sub(chainId, emitter, topic0));
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory config) external {
        callbacks.push(config);
    }

    function debt(address) external pure returns (uint256) {
        return 0;
    }

    function subCount() external view returns (uint256) {
        return subs.length;
    }

    function subAt(uint256 i) external view returns (Sub memory) {
        return subs[i];
    }

    function callbackCount() external view returns (uint256) {
        return callbacks.length;
    }

    function callbackAt(uint256 i) external view returns (ISystemContract.CallbackConfiguration_V_1_0 memory) {
        return callbacks[i];
    }

    receive() external payable {}
}
