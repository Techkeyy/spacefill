import type { ReactNode } from "react";
import { CHAINS, type ChainCfg, type ChainKey } from "./config";
import { addrUrl, short } from "./util";

export const Ext = ({ href, children, className }: { href: string; children: ReactNode; className?: string }) => (
  <a href={href} target="_blank" rel="noreferrer" className={className}>
    {children}
  </a>
);

export const Addr = ({ a }: { a: string }) => (
  <Ext href={addrUrl("sepolia", a)}>
    <code>{short(a, 8, 6)}</code>
  </Ext>
);

/** Which chain a withdrawal belongs to. Always text, never color alone. */
export function ChainBadge({ chain }: { chain: ChainKey | ChainCfg }) {
  const cfg = typeof chain === "string" ? CHAINS[chain] : chain;
  return (
    <span className={`chain-badge ${cfg.key}`}>
      <span className="chain-mark" aria-hidden="true" />
      {cfg.name}
    </span>
  );
}

export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="7" className="lm-bg" />
      <path d="M9 22V10h14" className="lm-path" />
      <circle cx="23" cy="22" r="3" className="lm-dot" />
    </svg>
  );
}
