import { parseAbiItem, type Address, type Hex } from "viem";
import { eth, portalAbi, proxyAbi } from "./chain";
import { CALLBACK_PROXY, DESK_ADDRESS, DESK_DEPLOY_BLOCK, PORTAL } from "./config";

export type Pool = { balance: bigint; debt: bigint };

export async function readPool(): Promise<Pool> {
  if (!DESK_ADDRESS) throw new Error("not deployed");
  const [balance, debt] = await Promise.all([
    eth.getBalance({ address: DESK_ADDRESS }),
    eth.readContract({ address: CALLBACK_PROXY, abi: proxyAbi, functionName: "debt", args: [DESK_ADDRESS] }),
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
  kind: "Adopted" | "Landed" | "Blocked" | "NotYet";
  hash: Hex;
  txHash: Hex;
  block: bigint;
  logIndex: number;
  target?: Address;
  value?: bigint;
  delivered?: boolean;
  /** Present on Adopted events: the full withdrawal tuple, so the page can say who gets what. */
  wtx?: { nonce: bigint; sender: Address; target: Address; value: bigint; gasLimit: bigint; data: Hex };
};

const CHUNK = 5000n;
const MAX_CHUNKS = 80; // about 400k blocks, roughly 55 days

export type DeskScan = { events: FeedItem[]; complete: boolean };

/** Every Desk event since the deploy block, newest first. Scans in a few parallel ranges. */
export async function scanDesk(): Promise<DeskScan> {
  if (!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null) throw new Error("not deployed");
  const head = await eth.getBlockNumber();
  const ranges: [bigint, bigint][] = [];
  for (let from = DESK_DEPLOY_BLOCK; from <= head && ranges.length < MAX_CHUNKS; from += CHUNK) {
    ranges.push([from, from + CHUNK - 1n > head ? head : from + CHUNK - 1n]);
  }
  const items: FeedItem[] = [];
  for (let i = 0; i < ranges.length; i += 4) {
    const results = await Promise.all(
      ranges.slice(i, i + 4).map(([fromBlock, toBlock]) => eth.getLogs({ address: DESK_ADDRESS!, events: deskEvents, fromBlock, toBlock })),
    );
    for (const logs of results) {
      for (const l of logs) {
        const a = l.args as Record<string, unknown>;
        items.push({
          kind: l.eventName,
          hash: a.hash as Hex,
          txHash: l.transactionHash,
          block: l.blockNumber,
          logIndex: l.logIndex,
          target: a.target as Address | undefined,
          value: a.value as bigint | undefined,
          delivered: a.delivered as boolean | undefined,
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
  return { events: items, complete: ranges.length < MAX_CHUNKS };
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

export async function loadStuck(): Promise<StuckFile> {
  const r = await fetch("/stuck.json", { cache: "no-cache" });
  if (!r.ok) throw new Error("snapshot missing");
  return (await r.json()) as StuckFile;
}

/** Live check: which snapshot entries are still unfinalized right now. Returns a map hash -> finalized. */
export async function checkFinalized(hashes: Hex[]): Promise<Record<string, boolean>> {
  const res = await eth.multicall({
    allowFailure: true,
    contracts: hashes.map((h) => ({ address: PORTAL, abi: portalAbi, functionName: "finalizedWithdrawals", args: [h] }) as const),
  });
  const out: Record<string, boolean> = {};
  res.forEach((r, i) => {
    if (r.status === "success") out[hashes[i]] = r.result as boolean;
  });
  return out;
}

/** Live check: which of these are ready to finish right now (the bridge's own readiness check passes). */
export async function checkReady(items: { hash: Hex; prover: Address }[]): Promise<Record<string, boolean>> {
  if (items.length === 0) return {};
  const res = await eth.multicall({
    allowFailure: true,
    contracts: items.map((e) => ({ address: PORTAL, abi: portalAbi, functionName: "checkWithdrawal", args: [e.hash, e.prover] }) as const),
  });
  const out: Record<string, boolean> = {};
  res.forEach((r, i) => {
    out[items[i].hash] = r.status === "success";
  });
  return out;
}
