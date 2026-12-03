import { useCallback, useEffect, useState } from "react";
import { CHAIN_LIST, POLL_MS, type ChainCfg, type ChainKey } from "./config";
import { checkFinalized, checkReady, loadStuck, scanDeskCached, statsOf, type DeskScan, type DeskStats, type StuckEntry, type StuckFile } from "./desk";

export type DeskData = { scan: DeskScan | null; stats: DeskStats | null; error: boolean };

/** All Desk events of one chain since deploy, read from Ethereum Sepolia, refreshed every minute. */
export function useDesk(cfg: ChainCfg): DeskData {
  const [scan, setScan] = useState<DeskScan | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      setScan(await scanDeskCached(cfg, 30_000));
      setError(false);
    } catch {
      setError(true);
    }
  }, [cfg]);
  useEffect(() => {
    void load();
    const t = setInterval(load, POLL_MS * 4);
    return () => clearInterval(t);
  }, [load]);
  return { scan, stats: scan ? statsOf(scan.events) : null, error };
}

/** Both chains at once. */
export function useDesks(): Record<ChainKey, DeskData> {
  const base = useDesk(CHAIN_LIST[0]);
  const unichain = useDesk(CHAIN_LIST[1]);
  return { base, unichain };
}

export type StuckData = {
  file: StuckFile | null;
  open: StuckEntry[] | null; // null while the live check is running
  ready: Record<string, boolean> | null;
  error: string | null;
};

/** The snapshot, then a live finalized check and a live readiness check against the bridge. */
export function useStuck(cfg: ChainCfg): StuckData {
  const [file, setFile] = useState<StuckFile | null>(null);
  const [open, setOpen] = useState<StuckEntry[] | null>(null);
  const [ready, setReady] = useState<Record<string, boolean> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    setFile(null);
    setOpen(null);
    setReady(null);
    setError(null);
    (async () => {
      try {
        const f = await loadStuck(cfg);
        if (off) return;
        setFile(f);
        const live = await checkFinalized(cfg, f.entries.map((e) => e.hash));
        if (off) return;
        const still = f.entries.filter((e) => live[e.hash] === false);
        setOpen(still);
        try {
          const r = await checkReady(cfg, still.filter((e) => e.prover).map((e) => ({ hash: e.hash, prover: e.prover! })));
          if (!off) setReady(r);
        } catch {
          /* readiness badges just stay hidden */
        }
      } catch {
        if (!off) setError(`Could not load the list of stuck withdrawals on ${cfg.name}.`);
      }
    })();
    return () => {
      off = true;
    };
  }, [cfg]);
  return { file, open, ready, error };
}
