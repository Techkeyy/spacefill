import { createPublicClient, defineChain, fallback, http, parseAbi, type PublicClient } from "viem";
import { sepolia } from "viem/chains";
import { CHAINS, LASNA_ID, RPCS, type ChainKey } from "./config";

export const lasna = defineChain({
  id: LASNA_ID,
  name: "Reactive Lasna",
  nativeCurrency: { name: "Lasna REACT", symbol: "lREACT", decimals: 18 },
  rpcUrls: { default: { http: RPCS.lasna } },
});

const transport = (urls: string[]) =>
  fallback(urls.map((u) => http(u, { timeout: 15_000 })), { retryCount: 1 });

const l2Chain = (key: ChainKey) =>
  defineChain({
    id: CHAINS[key].l2Id,
    name: CHAINS[key].name,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: CHAINS[key].l2Rpcs } },
  });

export const eth = createPublicClient({ chain: sepolia, transport: transport(RPCS.sepolia) });
export const reactive = createPublicClient({ chain: lasna, transport: transport(RPCS.lasna) });
/** One read-only client per L2. */
export const l2: Record<ChainKey, PublicClient> = {
  base: createPublicClient({ chain: l2Chain("base"), transport: transport(CHAINS.base.l2Rpcs) }) as PublicClient,
  unichain: createPublicClient({ chain: l2Chain("unichain"), transport: transport(CHAINS.unichain.l2Rpcs) }) as PublicClient,
};

const tuple = "(uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes data)";

export const portalAbi = parseAbi([
  "function finalizedWithdrawals(bytes32) view returns (bool)",
  "function numProofSubmitters(bytes32) view returns (uint256)",
  "function proofSubmitters(bytes32, uint256) view returns (address)",
  "function provenWithdrawals(bytes32, address) view returns (address disputeGameProxy, uint64 timestamp)",
  "function checkWithdrawal(bytes32, address) view",
  "event WithdrawalFinalized(bytes32 indexed withdrawalHash, bool success)",
  `function proveWithdrawalTransaction(${tuple} _tx, uint256 _disputeGameIndex, (bytes32 version, bytes32 stateRoot, bytes32 messagePasserStorageRoot, bytes32 latestBlockhash) _outputRootProof, bytes[] _withdrawalProof)`,
]);

export const passerAbi = parseAbi([
  "event MessagePassed(uint256 indexed nonce, address indexed sender, address indexed target, uint256 value, uint256 gasLimit, bytes data, bytes32 withdrawalHash)",
]);

export const gameAbi = parseAbi([
  "function createdAt() view returns (uint64)",
  "function status() view returns (uint8)",
  "function resolvedAt() view returns (uint64)",
]);

export const bridgeAbi = parseAbi([
  "function relayMessage(uint256 _nonce, address _sender, address _target, uint256 _value, uint256 _minGasLimit, bytes _message)",
  "function finalizeBridgeETH(address _from, address _to, uint256 _amount, bytes _extraData)",
  "function finalizeBridgeERC20(address _localToken, address _remoteToken, address _from, address _to, uint256 _amount, bytes _extraData)",
]);

export const erc20Abi = parseAbi([
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
]);

export const deskAbi = parseAbi([
  `function adopt(${tuple} wtx)`,
  `function inScope(${tuple} wtx) view returns (bool)`,
  "error NotProven()",
  "error AlreadyFinalized()",
  "error OutOfScope()",
  "event Adopted(bytes32 indexed hash, address indexed by, uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes data)",
  "event Landed(bytes32 indexed hash, address target, uint256 value, bool delivered)",
  "event NotYet(bytes32 indexed hash, bytes reason)",
  "event Blocked(bytes32 indexed hash, bytes reason)",
]);

export const reactiveAbi = [
  {
    type: "function",
    name: "getJob",
    stateMutability: "view",
    inputs: [{ name: "hash", type: "bytes32" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "nonce", type: "uint256" },
          { name: "sender", type: "address" },
          { name: "target", type: "address" },
          { name: "value", type: "uint256" },
          { name: "gasLimit", type: "uint256" },
          { name: "data", type: "bytes" },
          { name: "readyAt", type: "uint64" },
          { name: "attempts", type: "uint8" },
          { name: "status", type: "uint8" },
        ],
      },
    ],
  },
] as const;

export const reactiveEvents = parseAbi([
  "event Tracked(bytes32 indexed hash)",
  "event Scheduled(bytes32 indexed hash, uint64 readyAt)",
  "event Dispatched(bytes32 indexed hash, uint32 attempts)",
  "event Closed(bytes32 indexed hash, uint256 reason)",
]);

export const proxyAbi = parseAbi(["function debt(address) view returns (uint256)"]);
