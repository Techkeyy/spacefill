import {
  decodeEventLog,
  decodeFunctionData,
  encodeAbiParameters,
  formatEther,
  formatUnits,
  keccak256,
  parseAbiItem,
  type Address,
  type Hex,
} from "viem";
import { base, bridgeAbi, deskAbi, erc20Abi, eth, gameAbi, passerAbi, portalAbi, reactive, reactiveAbi } from "./chain";
import { DESK_ADDRESS, DESK_DEPLOY_BLOCK, L1_MESSENGER, L2_MESSAGE_PASSER, PORTAL, REACTIVE_ADDRESS } from "./config";

const L2_MESSENGER = "0x4200000000000000000000000000000000000007";
const MAX_RELAY_BYTES = 768;
const MIN_PLAIN_ETH = 1_000_000_000_000_000n; // 0.001 ETH

export type WTx = { nonce: bigint; sender: Address; target: Address; value: bigint; gasLimit: bigint; data: Hex };

export function hashOf(w: WTx): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "uint256" }, { type: "address" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "bytes" }],
      [w.nonce, w.sender, w.target, w.value, w.gasLimit, w.data],
    ),
  );
}

/** An error whose message is already written for the person using the page. */
export class UserError extends Error {}

export type Origin = { kind: "l2" | "prove"; txHash: Hex; block: bigint; time: number };
export type Resolved = { wtx: WTx; hash: Hex; origin: Origin };

const isNotFound = (e: unknown) => {
  const n = (e as { name?: string })?.name ?? "";
  return n === "TransactionReceiptNotFoundError" || n === "TransactionNotFoundError";
};

/** Accepts a Base Sepolia withdrawal tx or a Sepolia prove tx. */
export async function resolveInput(txHash: Hex): Promise<Resolved> {
  const [l2, l1] = await Promise.allSettled([
    base.getTransactionReceipt({ hash: txHash }),
    eth.getTransaction({ hash: txHash }),
  ]);

  if (l2.status === "fulfilled") {
    const receipt = l2.value;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== L2_MESSAGE_PASSER.toLowerCase()) continue;
      try {
        const a = decodeEventLog({ abi: passerAbi, data: log.data, topics: log.topics }).args;
        const wtx: WTx = { nonce: a.nonce, sender: a.sender, target: a.target, value: a.value, gasLimit: a.gasLimit, data: a.data };
        const blk = await base.getBlock({ blockNumber: receipt.blockNumber });
        return { wtx, hash: hashOf(wtx), origin: { kind: "l2", txHash, block: receipt.blockNumber, time: Number(blk.timestamp) } };
      } catch {
        /* not a MessagePassed log */
      }
    }
    throw new UserError(
      "This Base Sepolia transaction did not start a withdrawal. Paste the transaction that withdrew from Base, or the prove transaction on Sepolia.",
    );
  }

  if (l1.status === "fulfilled") {
    const tx = l1.value;
    if (tx.to?.toLowerCase() !== PORTAL.toLowerCase()) {
      throw new UserError("This Sepolia transaction is not a prove call to the Base Sepolia bridge, so it cannot be a withdrawal proof.");
    }
    let wtx: WTx;
    try {
      const d = decodeFunctionData({ abi: portalAbi, data: tx.input });
      if (d.functionName !== "proveWithdrawalTransaction") throw new Error("other call");
      const w = d.args[0];
      wtx = { nonce: w.nonce, sender: w.sender, target: w.target, value: w.value, gasLimit: w.gasLimit, data: w.data };
    } catch {
      throw new UserError("This Sepolia transaction goes to the Base bridge but is not a withdrawal proof. Paste the prove transaction.");
    }
    const blk = tx.blockNumber ? await eth.getBlock({ blockNumber: tx.blockNumber }) : null;
    return {
      wtx,
      hash: hashOf(wtx),
      origin: { kind: "prove", txHash, block: tx.blockNumber ?? 0n, time: blk ? Number(blk.timestamp) : 0 },
    };
  }

  if (isNotFound(l2.reason) && isNotFound(l1.reason)) {
    throw new UserError(
      "Transaction not found on Base Sepolia or Sepolia. Spacefill only reads these two test networks for now, so a Base or Ethereum mainnet hash will not work.",
    );
  }
  throw new Error("Could not reach the network to look this transaction up. Check your connection and try again.");
}

// ---------- What the withdrawal actually does ----------

export type Meaning = {
  kind: "eth" | "erc20" | "plain" | "bridge-message";
  from?: Address;
  to: Address;
  amount?: string;
  token?: Address;
};

export async function describe(w: WTx): Promise<Meaning> {
  if (w.target.toLowerCase() !== L1_MESSENGER.toLowerCase()) {
    return { kind: "plain", to: w.target, amount: `${formatEther(w.value)} ETH` };
  }
  try {
    const relay = decodeFunctionData({ abi: bridgeAbi, data: w.data });
    if (relay.functionName === "relayMessage") {
      const inner = decodeFunctionData({ abi: bridgeAbi, data: relay.args[5] });
      if (inner.functionName === "finalizeBridgeETH") {
        const [from, to, amount] = inner.args;
        return { kind: "eth", from, to, amount: `${formatEther(amount)} ETH` };
      }
      if (inner.functionName === "finalizeBridgeERC20") {
        const [token, , from, to, amount] = inner.args;
        let shown = `${amount.toString()} (raw units)`;
        try {
          const [sym, dec] = await Promise.all([
            eth.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }),
            eth.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
          ]);
          shown = `${formatUnits(amount, dec)} ${sym}`;
        } catch {
          /* unknown token, keep raw units */
        }
        return { kind: "erc20", from, to, token, amount: shown };
      }
    }
  } catch {
    /* not a standard bridge call */
  }
  return { kind: "bridge-message", to: w.target };
}

// ---------- Live status ----------

export type Game = { createdAt?: number; status?: number; resolvedAt?: number };
export type Job = { status: number; attempts: number; readyAt: number };

export type Status = {
  checkedAt: number;
  finalized: boolean;
  proven: boolean;
  proofCount: number;
  prover?: Address;
  provenAt?: number;
  game?: Game;
  ready: boolean | null; // null when it cannot be known
  inScope: boolean;
  job: Job | null; // null when Spacefill is not deployed or the read failed
  jobError?: boolean;
  checkError?: boolean;
};

function walkNames(e: unknown, names: string[]): boolean {
  const walk = (e as { walk?: (f: (x: unknown) => boolean) => unknown })?.walk;
  return !!walk?.call(e, (x) => names.includes((x as { name?: string })?.name ?? ""));
}

const isRevert = (e: unknown) => walkNames(e, ["ContractFunctionRevertedError", "ContractFunctionZeroDataError"]);

export async function readStatus(w: WTx, hash: Hex): Promise<Status> {
  const [finalized, n] = await Promise.all([
    eth.readContract({ address: PORTAL, abi: portalAbi, functionName: "finalizedWithdrawals", args: [hash] }),
    eth.readContract({ address: PORTAL, abi: portalAbi, functionName: "numProofSubmitters", args: [hash] }),
  ]);

  const s: Status = {
    checkedAt: Math.floor(Date.now() / 1000),
    finalized,
    proven: n > 0n,
    proofCount: Number(n),
    ready: null,
    inScope: false,
    job: null,
  };

  // Scope: ask the Desk when it exists, otherwise apply the same rule locally.
  const scopeP = (async () => {
    if (DESK_ADDRESS) {
      try {
        return await eth.readContract({ address: DESK_ADDRESS, abi: deskAbi, functionName: "inScope", args: [w] });
      } catch {
        /* fall back to the local rule */
      }
    }
    if (w.target.toLowerCase() === L1_MESSENGER.toLowerCase()) {
      return w.sender.toLowerCase() === L2_MESSENGER.toLowerCase() && (w.data.length - 2) / 2 <= MAX_RELAY_BYTES;
    }
    if (w.data !== "0x" || w.value < MIN_PLAIN_ETH) return false;
    const code = await eth.getCode({ address: w.target });
    return !code || code === "0x";
  })();

  const jobP = (async () => {
    if (!REACTIVE_ADDRESS) return;
    try {
      const j = await reactive.readContract({ address: REACTIVE_ADDRESS, abi: reactiveAbi, functionName: "getJob", args: [hash] });
      s.job = { status: Number(j.status), attempts: Number(j.attempts), readyAt: Number(j.readyAt) };
    } catch {
      s.jobError = true;
    }
  })();

  const proofP = (async () => {
    if (n === 0n) return;
    const prover = await eth.readContract({ address: PORTAL, abi: portalAbi, functionName: "proofSubmitters", args: [hash, n - 1n] });
    s.prover = prover;
    const [proof, check] = await Promise.allSettled([
      eth.readContract({ address: PORTAL, abi: portalAbi, functionName: "provenWithdrawals", args: [hash, prover] }),
      eth.readContract({ address: PORTAL, abi: portalAbi, functionName: "checkWithdrawal", args: [hash, prover] }),
    ]);
    if (proof.status === "fulfilled") {
      const [gameAddr, ts] = proof.value;
      s.provenAt = Number(ts);
      const r = await Promise.allSettled([
        eth.readContract({ address: gameAddr, abi: gameAbi, functionName: "createdAt" }),
        eth.readContract({ address: gameAddr, abi: gameAbi, functionName: "status" }),
        eth.readContract({ address: gameAddr, abi: gameAbi, functionName: "resolvedAt" }),
      ]);
      s.game = {
        createdAt: r[0].status === "fulfilled" ? Number(r[0].value) : undefined,
        status: r[1].status === "fulfilled" ? Number(r[1].value) : undefined,
        resolvedAt: r[2].status === "fulfilled" ? Number(r[2].value) : undefined,
      };
    }
    // A revert means "not ready yet". A network failure is a different thing and is reported as such.
    if (check.status === "fulfilled") s.ready = true;
    else if (isRevert(check.reason)) s.ready = false;
    else s.checkError = true;
  })();

  s.inScope = await scopeP;
  await Promise.all([jobP, proofP]);
  return s;
}

// ---------- Where it landed ----------

export type Landed = { txHash: Hex; block: bigint; success: boolean; bySpacefill: boolean };

const FINALIZED_EVENT = parseAbiItem("event WithdrawalFinalized(bytes32 indexed withdrawalHash, bool success)");

export async function findLanded(hash: Hex, approxProvenAt?: number): Promise<Landed | null> {
  const head = await eth.getBlockNumber();
  const ageSec = approxProvenAt ? Math.max(0, Math.floor(Date.now() / 1000) - approxProvenAt) : 30 * 86400;
  const span = BigInt(Math.min(Math.floor(ageSec / 12) + 3000, 600_000));
  const lowest = head > span ? head - span : 0n;
  const CH = 10_000n;
  const ranges: [bigint, bigint][] = [];
  for (let to = head; to >= lowest && ranges.length < 60; to -= CH) {
    const from = to - CH + 1n > lowest ? to - CH + 1n : lowest;
    ranges.push([from, to]);
  }
  for (let i = 0; i < ranges.length; i += 5) {
    const batch = await Promise.all(
      ranges
        .slice(i, i + 5)
        .map(([fromBlock, toBlock]) =>
          eth.getLogs({ address: PORTAL, event: FINALIZED_EVENT, args: { withdrawalHash: hash }, fromBlock, toBlock }),
        ),
    );
    const hit = batch.flat()[0];
    if (hit) {
      let bySpacefill = false;
      if (DESK_ADDRESS) {
        try {
          const r = await eth.getTransactionReceipt({ hash: hit.transactionHash });
          bySpacefill = r.logs.some((l) => l.address.toLowerCase() === DESK_ADDRESS!.toLowerCase());
        } catch {
          /* leave false */
        }
      }
      return { txHash: hit.transactionHash, block: hit.blockNumber, success: hit.args.success ?? true, bySpacefill };
    }
  }
  return null;
}

// ---------- Transactions that belong to the journey ----------

const PROVEN_EVENT = parseAbiItem("event WithdrawalProven(bytes32 indexed withdrawalHash, address indexed from, address indexed to)");
const ADOPTED_EVENT = parseAbiItem("event Adopted(bytes32 indexed hash, address indexed by, uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes data)");

/** The Sepolia transaction that proved this withdrawal, found near the time the bridge says it was proven. */
export async function findProveTx(hash: Hex, provenAt: number): Promise<Hex | null> {
  const head = await eth.getBlockNumber();
  const est = head - BigInt(Math.max(0, Math.floor((Math.floor(Date.now() / 1000) - provenAt) / 12)));
  const lo = est > 3000n ? est - 3000n : 0n;
  const hi = est + 3000n > head ? head : est + 3000n;
  const mid = lo + (hi - lo) / 2n;
  const parts = await Promise.all(
    [[lo, mid], [mid + 1n, hi]].map(([fromBlock, toBlock]) =>
      eth.getLogs({ address: PORTAL, event: PROVEN_EVENT, args: { withdrawalHash: hash }, fromBlock, toBlock }),
    ),
  );
  return parts.flat()[0]?.transactionHash ?? null;
}

/** The Sepolia transaction where someone asked Spacefill to rescue this withdrawal, if anyone did. */
export async function findAdopted(hash: Hex): Promise<Hex | null> {
  if (!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null) return null;
  const head = await eth.getBlockNumber();
  const CH = 5000n;
  const ranges: [bigint, bigint][] = [];
  for (let from = DESK_DEPLOY_BLOCK; from <= head && ranges.length < 80; from += CH) ranges.push([from, from + CH - 1n > head ? head : from + CH - 1n]);
  for (let i = 0; i < ranges.length; i += 4) {
    const batch = await Promise.all(
      ranges.slice(i, i + 4).map(([fromBlock, toBlock]) => eth.getLogs({ address: DESK_ADDRESS!, event: ADOPTED_EVENT, args: { hash }, fromBlock, toBlock })),
    );
    const hit = batch.flat()[0];
    if (hit) return hit.transactionHash;
  }
  return null;
}
