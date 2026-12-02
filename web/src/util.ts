import { EXPLORERS } from "./config";

export const short = (s: string, a = 8, b = 6) => (s.length > a + b + 3 ? `${s.slice(0, a)}...${s.slice(-b)}` : s);
export const txUrl = (chain: keyof typeof EXPLORERS, h: string) => `${EXPLORERS[chain]}/tx/${h}`;
export const addrUrl = (chain: keyof typeof EXPLORERS, a: string) => `${EXPLORERS[chain]}/address/${a}`;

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

export const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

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
