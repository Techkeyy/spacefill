import { useEffect, useState } from "react";
import { formatEther, type Hex } from "viem";
import { CHAINS, type ChainKey } from "./config";
import type { DeskData } from "./data";
import type { FeedItem } from "./desk";
import { blockTime } from "./landing-data";
import { trimNum } from "./util";
import { describe, type Meaning } from "./withdrawal";

export type Row = {
  key: string;
  chain: ChainKey;
  kind: FeedItem["kind"];
  hash: Hex;
  txHash: Hex;
  block: bigint;
  delivered?: boolean;
  reason?: Hex;
  amount: string;
  to?: string;
  at: number; // unix seconds, 0 when unknown
  after?: number; // seconds between the rescue request and the landing
  /** True when the app can open this withdrawal by its ID (the Desk saw its Adopted event). */
  openable: boolean;
};

const meaningCache = new Map<string, Meaning>();

type Opts = { kinds: FeedItem["kind"][]; limit: number; chain?: ChainKey | "all"; collapse?: boolean };

/**
 * Turns Desk events from both chains into display rows: amount and recipient from the Adopted tuple,
 * times from block timestamps. With `collapse`, a withdrawal that has landed shows only its Landed row.
 */
export function useFeed(desks: Record<ChainKey, DeskData>, opts: Opts): { rows: Row[] | null; error: boolean } {
  const [rows, setRows] = useState<Row[] | null>(null);
  const b = desks.base.scan?.events;
  const u = desks.unichain.scan?.events;
  const { kinds, limit, chain = "all", collapse = true } = opts;
  const error = chain === "all" ? desks.base.error && desks.unichain.error : desks[chain].error;
  const kindsKey = kinds.join(",");

  useEffect(() => {
    // Never show "nothing here" for a chain whose events have not been read yet.
    if (chain === "all" ? !b && !u : !(chain === "base" ? b : u)) {
      setRows(null);
      return;
    }
    let off = false;
    (async () => {
      const keys: ChainKey[] = chain === "all" ? ["base", "unichain"] : [chain];
      const events: Record<ChainKey, FeedItem[]> = { base: b ?? [], unichain: u ?? [] };
      const adopted = new Map<string, FeedItem>();
      const landed = new Set<string>();
      for (const k of ["base", "unichain"] as ChainKey[]) {
        for (const e of [...events[k]].reverse()) if (e.kind === "Adopted" && !adopted.has(e.hash)) adopted.set(e.hash, e);
        for (const e of events[k]) if (e.kind === "Landed" && e.delivered !== false) landed.add(e.hash);
      }
      const merged = keys.flatMap((k) => events[k]).sort((x, y) => (x.block === y.block ? y.logIndex - x.logIndex : Number(y.block - x.block)));
      const picked: FeedItem[] = [];
      const seen = new Set<string>();
      for (const e of merged) {
        if (!kinds.includes(e.kind)) continue;
        if (collapse && e.kind !== "Landed" && landed.has(e.hash)) continue;
        // Retries repeat every tick, so only the latest Blocked or NotYet per withdrawal is shown.
        const k = collapse || e.kind === "Blocked" || e.kind === "NotYet" ? `${e.kind}-${e.hash}` : `${e.txHash}-${e.logIndex}`;
        if (seen.has(k)) continue;
        seen.add(k);
        picked.push(e);
        if (picked.length >= limit) break;
      }
      const out: Row[] = await Promise.all(
        picked.map(async (item) => {
          const a = adopted.get(item.hash);
          let meaning = meaningCache.get(item.hash);
          if (!meaning && a?.wtx) {
            try {
              meaning = await describe(CHAINS[a.chain], a.wtx);
              meaningCache.set(item.hash, meaning);
            } catch {
              /* fall back to the raw value */
            }
          }
          const raw = item.value ?? a?.wtx?.value ?? 0n;
          const amount = meaning?.amount ?? `${trimNum(formatEther(raw))} ETH`;
          let at = 0;
          let after: number | undefined;
          try {
            at = await blockTime(item.block);
            if (item.kind === "Landed" && a) after = Math.max(0, at - (await blockTime(a.block)));
          } catch {
            /* times are optional */
          }
          return {
            key: `${item.txHash}-${item.logIndex}`,
            chain: item.chain,
            kind: item.kind,
            hash: item.hash,
            txHash: item.txHash,
            block: item.block,
            delivered: item.delivered,
            reason: item.reason,
            amount,
            to: meaning?.to ?? a?.wtx?.target,
            at,
            after,
            openable: !!a,
          };
        }),
      );
      if (!off) setRows(out);
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [b, u, kindsKey, limit, chain, collapse]);

  return { rows, error };
}
