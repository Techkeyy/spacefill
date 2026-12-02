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
};

const CHUNK = 2000n;
const MAX_CHUNKS = 30; // about 60k blocks, roughly 8 days
const WANT = 25;

/** Newest first. Scans backward from the head in small ranges and stops once it has enough or reaches the deploy block. */
export async function readFeed(): Promise<FeedItem[]> {
  if (!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null) throw new Error("not deployed");
  const head = await eth.getBlockNumber();
  const items: FeedItem[] = [];
  let to = head;
  for (let i = 0; i < MAX_CHUNKS && to >= DESK_DEPLOY_BLOCK && items.length < WANT; i += 4) {
    const batch: [bigint, bigint][] = [];
    for (let j = 0; j < 4 && to >= DESK_DEPLOY_BLOCK; j++) {
      const from = to - CHUNK + 1n > DESK_DEPLOY_BLOCK ? to - CHUNK + 1n : DESK_DEPLOY_BLOCK;
      batch.push([from, to]);
      to = from - 1n;
    }
    const results = await Promise.all(
      batch.map(([fromBlock, toBlock]) => eth.getLogs({ address: DESK_ADDRESS!, events: deskEvents, fromBlock, toBlock })),
    );
    for (const logs of results) {
      for (const l of logs) {
        items.push({
          kind: l.eventName,
          hash: l.args.hash as Hex,
          txHash: l.transactionHash,
          block: l.blockNumber,
          logIndex: l.logIndex,
          target: "target" in l.args ? (l.args.target as Address) : undefined,
          value: "value" in l.args ? (l.args.value as bigint) : undefined,
          delivered: "delivered" in l.args ? (l.args.delivered as boolean) : undefined,
        });
      }
    }
  }
  items.sort((a, b) => (a.block === b.block ? b.logIndex - a.logIndex : Number(b.block - a.block)));
  return items.slice(0, WANT);
}

// ---------- Stuck right now ----------

export type StuckEntry = { hash: Hex; proveTx: Hex; provedAt: number };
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
