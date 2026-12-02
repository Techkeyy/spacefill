import { useCallback, useEffect, useState } from "react";
import { DESK_ADDRESS, DESK_DEPLOY_BLOCK, POLL_MS } from "./config";
import { checkFinalized, checkReady, loadStuck, scanDesk, statsOf, type DeskScan, type DeskStats, type StuckEntry, type StuckFile } from "./desk";

export type DeskData = { scan: DeskScan | null; stats: DeskStats | null; error: boolean };

/** All Desk events since deploy, read from Ethereum Sepolia, refreshed every minute. */
export function useDesk(): DeskData {
  const [scan, setScan] = useState<DeskScan | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(async () => {
    try {
      setScan(await scanDesk());
      setError(false);
    } catch {
      setError(true);
    }
  }, []);
  useEffect(() => {
    if (!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null) return;
    void load();
    const t = setInterval(load, POLL_MS * 4);
    return () => clearInterval(t);
  }, [load]);
  return { scan, stats: scan ? statsOf(scan.events) : null, error };
}

export type StuckData = {
  file: StuckFile | null;
  open: StuckEntry[] | null; // null while the live check is running
  ready: Record<string, boolean> | null;
  error: string | null;
};

/** The snapshot, then a live finalized check and a live readiness check against the bridge. */
export function useStuck(): StuckData {
  const [file, setFile] = useState<StuckFile | null>(null);
  const [open, setOpen] = useState<StuckEntry[] | null>(null);
  const [ready, setReady] = useState<Record<string, boolean> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const f = await loadStuck();
        if (off) return;
        setFile(f);
        const live = await checkFinalized(f.entries.map((e) => e.hash));
        if (off) return;
        const still = f.entries.filter((e) => live[e.hash] === false);
        setOpen(still);
        try {
          const r = await checkReady(still.filter((e) => e.prover).map((e) => ({ hash: e.hash, prover: e.prover! })));
          if (!off) setReady(r);
        } catch {
          /* readiness badges just stay hidden */
        }
      } catch {
        if (!off) setError("Could not load the list of stuck withdrawals.");
      }
    })();
    return () => {
      off = true;
    };
  }, []);
  return { file, open, ready, error };
}
