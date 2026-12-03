import { decodeAbiParameters, parseAbiItem, type Address, type Hex } from "viem";
import { eth, portalAbi, proxyAbi } from "./chain";
import { CALLBACK_PROXY, type ChainCfg, type ChainKey } from "./config";
import { isRevert } from "./util";

export type Pool = { balance: bigint; debt: bigint };

export async function readPool(cfg: ChainCfg): Promise<Pool> {
  const [balance, debt] = await Promise.all([
    eth.getBalance({ address: cfg.desk }),
    eth.readContract({ address: CALLBACK_PROXY, abi: proxyAbi, functionName: "debt", args: [cfg.desk] }),
  ]);
  return { balance, debt };
}

const deskEvents = [
  parseAbiItem("event Adopted(bytes32 indexed hash, address indexed by, uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes data)"),
  parseAbiItem("event Landed(bytes32 indexed hash, address target, uint256 value, bool delivered)"),
  parseAbiItem("event Blocked(bytes32 indexed hash, bytes reason)"),
  parseAbiItem("event NotYet(bytes32 indexed hash, bytes reason)"),
] as const;

export type FeedItem = {
  chain: ChainKey;
  kind: "Adopted" | "Landed" | "Blocked" | "NotYet";
  hash: Hex;
  txHash: Hex;
  block: bigint;
  logIndex: number;
  target?: Address;
  value?: bigint;
  delivered?: boolean;
  /** Blocked and NotYet carry the raw revert data. */
  reason?: Hex;
  /** Present on Adopted events: the full withdrawal tuple, so the page can say who gets what. */
  wtx?: { nonce: bigint; sender: Address; target: Address; value: bigint; gasLimit: bigint; data: Hex };
};

const CHUNK = 5000n;
const MAX_CHUNKS = 80; // about 400k blocks, roughly 55 days

export type DeskScan = { events: FeedItem[] };

/** Every Desk event since the deploy block, newest first. Scans in a few parallel ranges. */
async function retry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw last;
}

export async function scanDesk(cfg: ChainCfg): Promise<DeskScan> {
  const head = await retry(() => eth.getBlockNumber());
  const ranges: [bigint, bigint][] = [];
  // If the history ever outgrows the cap, keep the newest part.
  const floor = head - CHUNK * BigInt(MAX_CHUNKS) + 1n;
  for (let from = floor > cfg.deskDeployBlock ? floor : cfg.deskDeployBlock; from <= head; from += CHUNK) {
    ranges.push([from, from + CHUNK - 1n > head ? head : from + CHUNK - 1n]);
  }
  const items: FeedItem[] = [];
  for (let i = 0; i < ranges.length; i += 4) {
    const results = await Promise.all(
      ranges.slice(i, i + 4).map(([fromBlock, toBlock]) => retry(() => eth.getLogs({ address: cfg.desk, events: deskEvents, fromBlock, toBlock }))),
    );
    for (const logs of results) {
      for (const l of logs) {
        const a = l.args as Record<string, unknown>;
        items.push({
          chain: cfg.key,
          kind: l.eventName,
          hash: a.hash as Hex,
          txHash: l.transactionHash,
          block: l.blockNumber,
          logIndex: l.logIndex,
          target: a.target as Address | undefined,
          value: a.value as bigint | undefined,
          delivered: a.delivered as boolean | undefined,
          reason: a.reason as Hex | undefined,
          wtx:
            l.eventName === "Adopted"
              ? {
                  nonce: a.nonce as bigint,
                  sender: a.sender as Address,
                  target: a.target as Address,
                  value: a.value as bigint,
                  gasLimit: a.gasLimit as bigint,
                  data: a.data as Hex,
                }
              : undefined,
        });
      }
    }
  }
  items.sort((a, b) => (a.block === b.block ? b.logIndex - a.logIndex : Number(b.block - a.block)));
  return { events: items };
}

const scanCache = new Map<ChainKey, { at: number; p: Promise<DeskScan> }>();

/** Shared by every component, so the landing page and the app read each Desk once a minute at most. */
export function scanDeskCached(cfg: ChainCfg, maxAgeMs = 45_000): Promise<DeskScan> {
  const c = scanCache.get(cfg.key);
  if (c && Date.now() - c.at < maxAgeMs) return c.p;
  const p = scanDesk(cfg);
  scanCache.set(cfg.key, { at: Date.now(), p });
  p.catch(() => scanCache.delete(cfg.key));
  return p;
}

export type DeskStats = { count: number; wei: bigint };

/** Withdrawals Spacefill finished and delivered, counted once each. */
export function statsOf(events: FeedItem[]): DeskStats {
  const seen = new Set<string>();
  let wei = 0n;
  for (const e of events) {
    if (e.kind !== "Landed" || !e.delivered || seen.has(e.hash)) continue;
    seen.add(e.hash);
    wei += e.value ?? 0n;
  }
  return { count: seen.size, wei };
}

// ---------- Stuck right now ----------

export type StuckEntry = {
  hash: Hex;
  proveTx: Hex;
  provedAt: number;
  prover?: Address;
  kind?: "eth" | "erc20" | "plain" | "bridge-message";
  to?: Address;
  amount?: string; // decimal string in the token's own units
  wei?: string; // ETH value in wei, "0" for tokens
  symbol?: string;
};
export type StuckFile = { generatedAt: number; days: number; entries: StuckEntry[] };

export async function loadStuck(cfg: ChainCfg): Promise<StuckFile> {
  const r = await fetch(cfg.stuckFile, { cache: "no-cache" });
  if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) throw new Error("snapshot missing");
  return (await r.json()) as StuckFile;
}

/** Live check: which snapshot entries are still unfinalized right now. Returns a map hash -> finalized. */
export async function checkFinalized(cfg: ChainCfg, hashes: Hex[]): Promise<Record<string, boolean>> {
  const res = await eth.multicall({
    allowFailure: true,
    contracts: hashes.map((h) => ({ address: cfg.portal, abi: portalAbi, functionName: "finalizedWithdrawals", args: [h] }) as const),
  });
  // With allowFailure a dead RPC comes back as a failure per item, not as a throw.
  if (hashes.length > 0 && res.every((r) => r.status === "failure")) throw new Error("bridge unreachable");
  const out: Record<string, boolean> = {};
  res.forEach((r, i) => {
    if (r.status === "success") out[hashes[i]] = r.result as boolean;
  });
  return out;
}

/** Live check: which of these are ready to finish right now (the bridge's own readiness check passes). */
export async function checkReady(cfg: ChainCfg, items: { hash: Hex; prover: Address }[]): Promise<Record<string, boolean>> {
  if (items.length === 0) return {};
  const res = await eth.multicall({
    allowFailure: true,
    contracts: items.map((e) => ({ address: cfg.portal, abi: portalAbi, functionName: "checkWithdrawal", args: [e.hash, e.prover] }) as const),
  });
  const out: Record<string, boolean> = {};
  // Only a real revert means "not ready". A network failure leaves the answer unknown.
  res.forEach((r, i) => {
    if (r.status === "success") out[items[i].hash] = true;
    else if (isRevert(r.error)) out[items[i].hash] = false;
  });
  if (Object.keys(out).length === 0) throw new Error("bridge unreachable");
  return out;
}

/** Turns revert data (Error(string)) from a Blocked or NotYet event into plain text. */
export function reasonText(reason?: Hex): string | null {
  if (!reason || reason === "0x") return null;
  try {
    if (reason.startsWith("0x08c379a0")) {
      const [msg] = decodeAbiParameters([{ type: "string" }], `0x${reason.slice(10)}` as Hex);
      return msg;
    }
  } catch {
    /* not a string revert */
  }
  return null;
}
