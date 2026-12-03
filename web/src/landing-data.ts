import { useEffect, useState } from "react";
import { formatEther, type Hex } from "viem";
import { trimNum } from "./util";
import { eth, reactive, reactiveEvents } from "./chain";
import { CHAINS, type ChainCfg, type ChainKey } from "./config";
import type { DeskData } from "./data";
import type { FeedItem } from "./desk";
import { describe, findProveTx } from "./withdrawal";
import { portalAbi } from "./chain";

export type Landing = {
  cfg: ChainCfg;
  hash: Hex;
  amount: string;
  to?: string;
  landedTx: Hex;
  landedAt: number;
  adoptedTx?: Hex;
  proveTx?: Hex;
  /** Reactive Lasna transactions found for this exact withdrawal. Any of them can be missing. */
  lasna: { tracked?: Hex; scheduled?: Hex; dispatched?: Hex; closed?: Hex };
};

const landingCache = new Map<string, Landing>();
const BLOCK_SECONDS_LASNA = 1.086; // measured from block timestamps
const CHUNK = 9_999;
const MAX_CHUNKS = 12;

const tsCache = new Map<string, number>();
export async function blockTime(n: bigint): Promise<number> {
  const k = n.toString();
  const c = tsCache.get(k);
  if (c) return c;
  const b = await eth.getBlock({ blockNumber: n });
  tsCache.set(k, Number(b.timestamp));
  return Number(b.timestamp);
}

/** Reads the Reactive contract's events for one withdrawal from Lasna, in a window around the known times. */
async function findLasna(cfg: ChainCfg, hash: Hex, fromTs: number, toTs: number): Promise<Landing["lasna"]> {
  const head = await reactive.getBlock();
  const hn = Number(head.number);
  const ht = Number(head.timestamp);
  const est = (ts: number) => hn - Math.round((ht - ts) / BLOCK_SECONDS_LASNA);
  const from = Math.max(0, est(fromTs) - 4000);
  const to = Math.min(hn, est(toTs) + 4000);
  const ranges: [number, number][] = [];
  for (let a = from; a <= to; a += CHUNK) ranges.push([a, Math.min(a + CHUNK - 1, to)]);
  if (ranges.length > MAX_CHUNKS) return {};
  const out: Landing["lasna"] = {};
  for (let i = 0; i < ranges.length; i += 4) {
    const parts = await Promise.all(
      ranges.slice(i, i + 4).map(([a, b]) =>
        reactive.getLogs({ address: cfg.reactive, events: reactiveEvents, fromBlock: BigInt(a), toBlock: BigInt(b) }),
      ),
    );
    for (const l of parts.flat()) {
      if ((l.args as { hash?: Hex }).hash !== hash) continue;
      const t = l.transactionHash;
      if (l.eventName === "Tracked" && !out.tracked) out.tracked = t;
      if (l.eventName === "Scheduled") out.scheduled = t; // the latest schedule wins
      if (l.eventName === "Dispatched") out.dispatched = t; // the last dispatch is the one that landed
      if (l.eventName === "Closed") out.closed = t;
    }
  }
  return out;
}

/** The newest delivered Landed event across both Desks, with every real transaction that belongs to it. */
export async function buildLanding(events: Record<ChainKey, FeedItem[]>): Promise<Landing | null> {
  let best: FeedItem | null = null;
  for (const k of Object.keys(events) as ChainKey[]) {
    for (const e of events[k]) {
      if (e.kind !== "Landed" || e.delivered === false) continue;
      if (!best || e.block > best.block) best = e;
    }
  }
  if (!best) return null;
  const cached = landingCache.get(best.txHash);
  if (cached) return cached;
  const cfg = CHAINS[best.chain];
  const adopted = events[best.chain].find((e) => e.kind === "Adopted" && e.hash === best!.hash);
  const landedAt = await blockTime(best.block);
  let amount = `${trimNum(formatEther(best.value ?? 0n))} ETH`;
  let to: string | undefined = best.target;
  if (adopted?.wtx) {
    try {
      const m = await describe(cfg, adopted.wtx);
      amount = m.amount ?? amount;
      to = m.to;
    } catch {
      /* keep the ETH value */
    }
  }
  const landing: Landing = { cfg, hash: best.hash, amount, to, landedTx: best.txHash, landedAt, adoptedTx: adopted?.txHash, lasna: {} };

  // The prove tx and the Lasna transactions are looked up live; each is optional.
  const adoptedAt = adopted ? await blockTime(adopted.block).catch(() => landedAt - 3600) : landedAt - 3600;
  try {
    const n = await eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "numProofSubmitters", args: [best.hash] });
    if (n > 0n) {
      const prover = await eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "proofSubmitters", args: [best.hash, n - 1n] });
      const [, ts] = await eth.readContract({ address: cfg.portal, abi: portalAbi, functionName: "provenWithdrawals", args: [best.hash, prover] });
      landing.proveTx = (await findProveTx(cfg, best.hash, Number(ts))) ?? undefined;
    }
  } catch {
    /* no prove link */
  }
  try {
    landing.lasna = await findLasna(cfg, best.hash, adoptedAt - 300, landedAt + 600);
  } catch {
    /* no Lasna links */
  }
  landingCache.set(best.txHash, landing);
  return landing;
}

export type LoopState = { k: "loading" } | { k: "none" } | { k: "ready"; landing: Landing };

/** Drives the Reactive loop diagram from the newest real landing. Falls back to the static diagram. */
export function useLanding(desks: Record<ChainKey, DeskData>): LoopState {
  const [st, setSt] = useState<LoopState>({ k: "loading" });
  const b = desks.base.scan?.events;
  const u = desks.unichain.scan?.events;
  const errored = desks.base.error && desks.unichain.error;
  useEffect(() => {
    if (!b && !u) {
      if (errored) setSt({ k: "none" });
      return;
    }
    if (!b || !u) {
      // wait for both, unless one side is failing
      if (!(desks.base.error || desks.unichain.error)) return;
    }
    let off = false;
    buildLanding({ base: b ?? [], unichain: u ?? [] })
      .then((l) => !off && setSt(l ? { k: "ready", landing: l } : { k: "none" }))
      .catch(() => !off && setSt({ k: "none" }));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b, u, errored]);
  return st;
}
