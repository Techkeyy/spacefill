import { CHAINS, EXPLORERS, type ChainKey } from "./config";

export const short = (s: string, a = 8, b = 6) => (s.length > a + b + 3 ? `${s.slice(0, a)}...${s.slice(-b)}` : s);
export const txUrl = (chain: keyof typeof EXPLORERS, h: string) => `${EXPLORERS[chain]}/tx/${h}`;
export const addrUrl = (chain: keyof typeof EXPLORERS, a: string) => `${EXPLORERS[chain]}/address/${a}`;
export const l2TxUrl = (key: ChainKey, h: string) => `${CHAINS[key].explorer}/tx/${h}`;

/** Link into the app. */
export const appLink = (w?: string, tab?: string) => {
  const p = new URLSearchParams();
  if (tab) p.set("tab", tab);
  if (w) p.set("w", w);
  const q = p.toString();
  return q ? `/app?${q}` : "/app";
};

export const fmtTime = (unixSeconds: number) =>
  new Date(unixSeconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

export function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} day${d === 1 ? "" : "s"} ${h} h`;
  if (h > 0) return `${h} h ${m} min`;
  return `${Math.max(1, m)} min`;
}

export const isHash = (s: string) => /^0x[0-9a-fA-F]{64}$/.test(s);

export const shortAddr = (a: string) => `${a.slice(0, 6)}...${a.slice(-4)}`;

/** One unit, for ages: "19 days", "5 h", "12 min". */
export function fmtAge(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const d = Math.floor(s / 86400);
  if (d >= 1) return `${d} day${d === 1 ? "" : "s"}`;
  const h = Math.floor(s / 3600);
  if (h >= 1) return `${h} h`;
  return `${Math.max(1, Math.floor(s / 60))} min`;
}

export const fmtAmount = (decimalString: string) =>
  Number(decimalString).toLocaleString(undefined, { maximumSignificantDigits: 4 });

/** ETH from wei, trimmed: 2, 50, 0.0004. */
export function fmtEth(wei: bigint): string {
  const n = Number(wei) / 1e18;
  return n.toLocaleString(undefined, { maximumSignificantDigits: 4 });
}

/** m:ss, h:mm:ss or "2d 4h 05m 09s" for a live countdown. */
export function fmtClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  if (d > 0) return `${d}d ${p(h)}h ${p(m)}m ${p(sec)}s`;
  if (h > 0) return `${h}h ${p(m)}m ${p(sec)}s`;
  return `${m}m ${p(sec)}s`;
}

/** A decimal string trimmed for display: "119.99999475" becomes "120". */
export const trimNum = (decimalString: string) => Number(decimalString).toLocaleString(undefined, { maximumSignificantDigits: 6 });

/** True when a contract call reverted, false for network trouble. */
function walkNames(e: unknown, names: string[]): boolean {
  const walk = (e as { walk?: (f: (x: unknown) => boolean) => unknown })?.walk;
  return !!walk?.call(e, (x) => names.includes((x as { name?: string })?.name ?? ""));
}

export const isRevert = (e: unknown) => walkNames(e, ["ContractFunctionRevertedError", "ContractFunctionZeroDataError"]);
