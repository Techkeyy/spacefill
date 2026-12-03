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
import { bridgeAbi, deskAbi, erc20Abi, eth, gameAbi, l2, messengerAbi, passerAbi, portalAbi, reactive, reactiveAbi } from "./chain";
import { CHAIN_LIST, L2_MESSAGE_PASSER, L2_MESSENGER, estimateReady, type ChainCfg } from "./config";
import { scanDeskCached } from "./desk";
import { isRevert, short, trimNum } from "./util";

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

export type Origin = { kind: "l2" | "prove" | "desk"; txHash: Hex; block: bigint; time: number };
export type Resolved = { cfg: ChainCfg; wtx: WTx; hash: Hex; origin: Origin };

const isNotFound = (e: unknown) => {
  const n = (e as { name?: string })?.name ?? "";
  return n === "TransactionReceiptNotFoundError" || n === "TransactionNotFoundError";
};

/** Accepts an L2 withdrawal tx (Base Sepolia or Unichain Sepolia) or a Sepolia prove tx. Finds the chain by itself. */
export async function resolveInput(txHash: Hex): Promise<Resolved> {
  const [b, u, l1] = await Promise.allSettled([
    l2.base.getTransactionReceipt({ hash: txHash }),
    l2.unichain.getTransactionReceipt({ hash: txHash }),
    eth.getTransaction({ hash: txHash }),
  ]);
  const l2Results = [
    { cfg: CHAIN_LIST[0], r: b },
    { cfg: CHAIN_LIST[1], r: u },
  ];

  for (const { cfg, r } of l2Results) {
    if (r.status !== "fulfilled") continue;
    const receipt = r.value;
    for (const log of receipt.logs) {
      if (log.address.toLowerCase() !== L2_MESSAGE_PASSER.toLowerCase()) continue;
      try {
        const a = decodeEventLog({ abi: passerAbi, data: log.data, topics: log.topics }).args;
        const wtx: WTx = { nonce: a.nonce, sender: a.sender, target: a.target, value: a.value, gasLimit: a.gasLimit, data: a.data };
        const blk = await l2[cfg.key].getBlock({ blockNumber: receipt.blockNumber });
        return { cfg, wtx, hash: hashOf(wtx), origin: { kind: "l2", txHash, block: receipt.blockNumber, time: Number(blk.timestamp) } };
      } catch {
        /* not a MessagePassed log */
      }
    }
    throw new UserError(
      `This ${cfg.name} transaction did not start a withdrawal. Paste the transaction that withdrew from ${cfg.label}, or the prove transaction on Sepolia.`,
    );
  }

  if (l1.status === "fulfilled") {
    const tx = l1.value;
    const cfg = CHAIN_LIST.find((c) => c.portal.toLowerCase() === tx.to?.toLowerCase());
    if (!cfg) {
      throw new UserError("This Sepolia transaction is not a prove call to the Base Sepolia or Unichain Sepolia bridge, so it cannot be a withdrawal proof.");
    }
    let wtx: WTx;
    try {
      const d = decodeFunctionData({ abi: portalAbi, data: tx.input });
      if (d.functionName !== "proveWithdrawalTransaction") throw new Error("other call");
      const w = d.args[0];
      wtx = { nonce: w.nonce, sender: w.sender, target: w.target, value: w.value, gasLimit: w.gasLimit, data: w.data };
    } catch {
      throw new UserError(`This Sepolia transaction goes to the ${cfg.label} bridge but is not a withdrawal proof. Paste the prove transaction.`);
    }
    const blk = tx.blockNumber ? await eth.getBlock({ blockNumber: tx.blockNumber }) : null;
    return {
      cfg,
      wtx,
      hash: hashOf(wtx),
      origin: { kind: "prove", txHash, block: tx.blockNumber ?? 0n, time: blk ? Number(blk.timestamp) : 0 },
    };
  }

  // A withdrawal ID that the Desks have seen (their Adopted events carry the whole withdrawal).
  const scans = await Promise.allSettled(CHAIN_LIST.map((c) => scanDeskCached(c)));
  for (let i = 0; i < scans.length; i++) {
    const sc = scans[i];
    if (sc.status !== "fulfilled") continue;
    const hit = sc.value.events.find((e) => e.kind === "Adopted" && e.hash.toLowerCase() === txHash.toLowerCase());
    if (hit?.wtx) {
      const blk = await eth.getBlock({ blockNumber: hit.block });
      return { cfg: CHAIN_LIST[i], wtx: hit.wtx, hash: hit.hash, origin: { kind: "desk", txHash: hit.txHash, block: hit.block, time: Number(blk.timestamp) } };
    }
  }

  // If a Desk could not be read we cannot say the ID is unknown.
  if (scans.some((x) => x.status === "rejected")) {
    throw new Error("Could not reach the networks to look this up. Check your connection and try again.");
  }

  const all = [b, u, l1];
  if (all.every((x) => x.status === "rejected" && isNotFound(x.reason))) {
    throw new UserError(
      "Not found on Base Sepolia, Unichain Sepolia or Sepolia. Spacefill only reads these test networks for now, so a mainnet hash will not work.",
    );
  }
  throw new Error("Could not reach the networks to look this transaction up. Check your connection and try again.");
}

// ---------- What the withdrawal actually does ----------

/** The standard bridge on every OP-stack L2. */
const L2_BRIDGE = "0x4200000000000000000000000000000000000010";

export type Meaning = {
  kind: "eth" | "erc20" | "plain" | "bridge-message";
  from?: Address;
  to: Address;
  amount?: string;
  token?: Address;
};

export async function describe(cfg: ChainCfg, w: WTx): Promise<Meaning> {
  if (w.target.toLowerCase() !== cfg.l1Messenger.toLowerCase()) {
    return { kind: "plain", to: w.target, amount: `${trimNum(formatEther(w.value))} ETH` };
  }
  try {
    const relay = decodeFunctionData({ abi: bridgeAbi, data: w.data });
    if (relay.functionName === "relayMessage") {
      // Anyone can send a message that looks like a bridge payout. Only the bridge's own messages are read as one.
      const genuine = w.sender.toLowerCase() === L2_MESSENGER.toLowerCase() && relay.args[1].toLowerCase() === L2_BRIDGE;
      if (!genuine) return { kind: "bridge-message", to: w.target };
      const inner = decodeFunctionData({ abi: bridgeAbi, data: relay.args[5] });
      if (inner.functionName === "finalizeBridgeETH") {
        const [from, to, amount] = inner.args;
        if (amount !== w.value) return { kind: "bridge-message", to: w.target };
        return { kind: "eth", from, to, amount: `${trimNum(formatEther(amount))} ETH` };
      }
      if (inner.functionName === "finalizeBridgeERC20") {
        const [token, , from, to, amount] = inner.args;
        let shown = `${amount.toString()} (raw units)`;
        try {
          const [sym, dec] = await Promise.all([
            eth.readContract({ address: token, abi: erc20Abi, functionName: "symbol" }),
            eth.readContract({ address: token, abi: erc20Abi, functionName: "decimals" }),
          ]);
          shown = `${trimNum(formatUnits(amount, dec))} ${sym.replace(/[^\x21-\x7e]/g, "").slice(0, 12)} (token ${short(token)})`;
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

export type Job = { status: number; attempts: number; readyAt: number };

export type Status = {
  finalized: boolean;
  /** For bridge messages: whether the inner payout went through. Undefined when it does not apply or could not be read. */
  delivered?: boolean;
  proven: boolean;
  proofCount: number;
  prover?: Address;
  provenAt?: number;
  /** Estimated time the bridge allows the finish. An estimate only: `ready` is the truth. */
  estReady: number | null;
  ready: boolean | null; // null when it cannot be known
  inScope: boolean;
  job: Job | null; // null when the read failed
  jobError?: boolean;
  checkError?: boolean;
};

export async function readStatus(cfg: ChainCfg, w: WTx, hash: Hex): Promise<Status> {
  const [finalized, n] = await Promise.all([
    eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "finalizedWithdrawals", args: [hash] }),
    eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "numProofSubmitters", args: [hash] }),
  ]);

  const s: Status = {
    finalized,
    proven: n > 0n,
    proofCount: Number(n),
    estReady: null,
    ready: null,
    inScope: false,
    job: null,
  };

  // Scope: ask the Desk, otherwise apply the same rule locally.
  const scopeP = (async () => {
    try {
      return await eth.readContract({ address: cfg.desk, abi: deskAbi, functionName: "inScope", args: [w] });
    } catch {
      /* fall back to the local rule */
    }
    if (w.target.toLowerCase() === cfg.l1Messenger.toLowerCase()) {
      return w.sender.toLowerCase() === L2_MESSENGER.toLowerCase() && (w.data.length - 2) / 2 <= MAX_RELAY_BYTES;
    }
    if (w.data !== "0x" || w.value < MIN_PLAIN_ETH) return false;
    const code = await eth.getCode({ address: w.target });
    return !code || code === "0x";
  })();

  const jobP = (async () => {
    try {
      const j = await reactive.readContract({ address: cfg.reactive, abi: reactiveAbi, functionName: "getJob", args: [hash] });
      s.job = { status: Number(j.status), attempts: Number(j.attempts), readyAt: Number(j.readyAt) };
    } catch {
      s.jobError = true;
    }
  })();

  const proofP = (async () => {
    if (n === 0n) return;
    const prover = await eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "proofSubmitters", args: [hash, n - 1n] });
    s.prover = prover;
    const [proof, check] = await Promise.allSettled([
      eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "provenWithdrawals", args: [hash, prover] }),
      eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "checkWithdrawal", args: [hash, prover] }),
    ]);
    if (proof.status === "fulfilled") {
      const [gameAddr, ts] = proof.value;
      s.provenAt = Number(ts);
      const createdAt = await eth.readContract({ address: gameAddr, abi: gameAbi, functionName: "createdAt" }).then(Number, () => undefined);
      s.estReady = estimateReady(cfg.key, s.provenAt, createdAt);
    }
    // A revert means "not ready yet". A network failure is a different thing and is reported as such.
    if (check.status === "fulfilled") s.ready = true;
    else if (isRevert(check.reason)) s.ready = false;
    else s.checkError = true;
  })();

  const deliveredP = (async () => {
    if (!finalized || w.target.toLowerCase() !== cfg.l1Messenger.toLowerCase()) return;
    try {
      s.delivered = await eth.readContract({ address: cfg.l1Messenger, abi: messengerAbi, functionName: "successfulMessages", args: [keccak256(w.data)] });
    } catch {
      /* unknown, the portal's own flag is used */
    }
  })();

  s.inScope = await scopeP;
  await Promise.all([jobP, proofP, deliveredP]);
  return s;
}

// ---------- Where it landed ----------

export type Landed = { txHash: Hex; block: bigint; success: boolean; bySpacefill: boolean };

const FINALIZED_EVENT = parseAbiItem("event WithdrawalFinalized(bytes32 indexed withdrawalHash, bool success)");

export async function findLanded(cfg: ChainCfg, hash: Hex, approxProvenAt?: number): Promise<Landed | null> {
  // Spacefill's own record first: one cached read of the Desk.
  try {
    const scan = await scanDeskCached(cfg);
    const hit = scan.events.find((e) => e.kind === "Landed" && e.hash === hash);
    if (hit) return { txHash: hit.txHash, block: hit.block, success: hit.delivered !== false, bySpacefill: true };
  } catch {
    /* fall through to the portal scan */
  }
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
          eth.getLogs({ address: cfg.portal, event: FINALIZED_EVENT, args: { withdrawalHash: hash }, fromBlock, toBlock }),
        ),
    );
    const hit = batch.flat()[0];
    if (hit) {
      let bySpacefill = false;
      try {
        const r = await eth.getTransactionReceipt({ hash: hit.transactionHash });
        bySpacefill = r.logs.some((l) => l.address.toLowerCase() === cfg.desk.toLowerCase());
      } catch {
        /* leave false */
      }
      return { txHash: hit.transactionHash, block: hit.blockNumber, success: hit.args.success ?? true, bySpacefill };
    }
  }
  return null;
}

// ---------- Transactions that belong to the journey ----------

const PROVEN_EVENT = parseAbiItem("event WithdrawalProven(bytes32 indexed withdrawalHash, address indexed from, address indexed to)");

/** The Sepolia transaction that proved this withdrawal, found near the time the bridge says it was proven. */
export async function findProveTx(cfg: ChainCfg, hash: Hex, provenAt: number): Promise<Hex | null> {
  const head = await eth.getBlockNumber();
  const est = head - BigInt(Math.max(0, Math.floor((Math.floor(Date.now() / 1000) - provenAt) / 12)));
  const lo = est > 3000n ? est - 3000n : 0n;
  const hi = est + 3000n > head ? head : est + 3000n;
  const mid = lo + (hi - lo) / 2n;
  const parts = await Promise.all(
    [[lo, mid], [mid + 1n, hi]].map(([fromBlock, toBlock]) =>
      eth.getLogs({ address: cfg.portal, event: PROVEN_EVENT, args: { withdrawalHash: hash }, fromBlock, toBlock }),
    ),
  );
  return parts.flat()[0]?.transactionHash ?? null;
}

/** The Sepolia transaction where someone asked Spacefill to rescue this withdrawal, if anyone did. */
export async function findAdopted(cfg: ChainCfg, hash: Hex): Promise<Hex | null> {
  const scan = await scanDeskCached(cfg);
  return scan.events.find((e) => e.kind === "Adopted" && e.hash === hash)?.txHash ?? null;
}
