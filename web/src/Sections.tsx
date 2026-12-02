import { useEffect, useState } from "react";
import { formatEther } from "viem";
import { eth } from "./chain";
import type { DeskData, StuckData } from "./data";
import { DESK_ADDRESS, DESK_DEPLOY_BLOCK, EXPLORERS, REACTIVE_ADDRESS } from "./config";
import type { FeedItem } from "./desk";
import { openLink } from "./Panels";
import { addrUrl, fmtAge, fmtAmount, fmtDuration, short, shortAddr, txUrl } from "./util";
import { describe, type Meaning } from "./withdrawal";

/** The first live rescue: a stranger's 2 ETH withdrawal, opened through its prove transaction. */
export const FIRST_RESCUE = "0x816177ce49fe3d867ebab8cd226f96c89995c3e086169c6b2c8f548d23c3fbac";

// ---------- Proof above the fold ----------

export function ProofLedger({ desk, stuck }: { desk: DeskData; stuck: StuckData }) {
  const deployed = !!DESK_ADDRESS && DESK_DEPLOY_BLOCK != null;
  const st = desk.stats;
  const m = stuck.open?.length;
  return (
    <aside className="ledger" aria-label="Live numbers, read from the chain">
      <dl>
        <div className="stat">
          <dt>Finished by Spacefill</dt>
          <dd>
            {!deployed ? (
              <span className="muted">Not live yet</span>
            ) : st ? (
              <>
                <span className="big num">{st.count}</span> withdrawal{st.count === 1 ? "" : "s"}
                <span className="sep" aria-hidden="true" />
                <span className="big num">{Number(formatEther(st.wei)).toLocaleString(undefined, { maximumFractionDigits: 4 })}</span> ETH
                delivered
              </>
            ) : desk.error ? (
              <span className="error">Could not read Ethereum Sepolia. Retrying.</span>
            ) : (
              <span className="muted">Reading the Desk's events...</span>
            )}
          </dd>
        </div>
        <div className="stat">
          <dt>Stuck right now on Base Sepolia</dt>
          <dd>
            {stuck.error ? (
              <span className="error">{stuck.error}</span>
            ) : m != null ? (
              <>
                <span className="big num">{m}</span> proven but unfinished
              </>
            ) : (
              <span className="muted">Checking each one against the bridge...</span>
            )}
          </dd>
        </div>
      </dl>
      <p className="first">
        <a href={openLink(FIRST_RESCUE)}>See the first live rescue: a stranger's 2 ETH withdrawal, rescued with one click and finished by Spacefill</a>
      </p>
    </aside>
  );
}

// ---------- The signature: the last gap, filled ----------

export function Rail() {
  const stations = ["Withdraw on Base", "Prove on Ethereum", "Wait out the safety window", "Finish on Ethereum", "Funds land"];
  return (
    <section className="rail-wrap" aria-labelledby="rail-h">
      <h2 id="rail-h">Where withdrawals stop, and where Spacefill starts</h2>
      <ol className="rail">
        {stations.map((s, i) => (
          <li key={s} className={i < 3 ? "mine" : "ours"}>
            <span className="dot" aria-hidden="true" />
            <span className="station">{s}</span>
            <span className="who">{i < 3 ? "You" : "Spacefill"}</span>
          </li>
        ))}
      </ol>
      <p className="lede">The last two steps are where funds get forgotten. Spacefill is the part that does not forget.</p>
    </section>
  );
}

// ---------- Live feed ----------

const tsCache = new Map<string, number>();
const meaningCache = new Map<string, Meaning>();

async function blockTime(n: bigint): Promise<number> {
  const k = n.toString();
  const c = tsCache.get(k);
  if (c) return c;
  const b = await eth.getBlock({ blockNumber: n });
  tsCache.set(k, Number(b.timestamp));
  return Number(b.timestamp);
}

type Row = { key: string; item: FeedItem; amount: string; to?: string; after?: number; at: number };

export function FeedPanel({ desk }: { desk: DeskData }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const events = desk.scan?.events;

  useEffect(() => {
    if (!events) return;
    let off = false;
    (async () => {
      const adopted = new Map<string, FeedItem>();
      for (const e of [...events].reverse()) if (e.kind === "Adopted" && !adopted.has(e.hash)) adopted.set(e.hash, e);
      const landedHashes = new Set(events.filter((e) => e.kind === "Landed").map((e) => e.hash));
      const picked: FeedItem[] = [];
      const seen = new Set<string>();
      for (const e of events) {
        if (e.kind !== "Landed" && landedHashes.has(e.hash)) continue;
        const k = `${e.kind}-${e.hash}`;
        if (seen.has(k)) continue;
        seen.add(k);
        picked.push(e);
        if (picked.length >= 12) break;
      }
      const out: Row[] = await Promise.all(
        picked.map(async (item) => {
          const a = adopted.get(item.hash);
          let meaning = meaningCache.get(item.hash);
          if (!meaning && a?.wtx) {
            try {
              meaning = await describe(a.wtx);
              meaningCache.set(item.hash, meaning);
            } catch {
              /* fall back to the raw value */
            }
          }
          const raw = item.value ?? a?.wtx?.value ?? 0n;
          const amount = meaning?.amount ?? `${formatEther(raw)} ETH`;
          let at = 0;
          let after: number | undefined;
          try {
            at = await blockTime(item.block);
            if (item.kind === "Landed" && a) after = Math.max(0, at - (await blockTime(a.block)));
          } catch {
            /* times are optional */
          }
          return { key: `${item.txHash}-${item.logIndex}`, item, amount, to: meaning?.to ?? a?.wtx?.target, after, at };
        }),
      );
      if (!off) setRows(out);
    })();
    return () => {
      off = true;
    };
  }, [events]);

  const now = Math.floor(Date.now() / 1000);
  return (
    <section aria-labelledby="feed-h" className="block">
      <h2 id="feed-h">Rescues and finishes, newest first</h2>
      {!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null ? (
        <p className="muted">Not deployed yet. Rescues and finishes will appear here once Spacefill goes live.</p>
      ) : desk.error && !events ? (
        <p className="error">Could not read recent activity right now. It will retry.</p>
      ) : !rows ? (
        <p className="muted">Reading the Desk's events from Ethereum Sepolia...</p>
      ) : rows.length === 0 ? (
        <p className="muted">Nothing yet. When someone rescues a withdrawal, or Spacefill finishes one, it appears here within a minute.</p>
      ) : (
        <ul className="feed">
          {rows.map((r) => (
            <li key={r.key} className={`feed-row ${r.item.kind}`}>
              <p className="main">
                {r.item.kind === "Landed" && r.item.delivered !== false && (
                  <>
                    <strong>Spacefill finished {r.amount}</strong> for {r.to ? <code title={r.to}>{shortAddr(r.to)}</code> : "the owner"}
                  </>
                )}
                {r.item.kind === "Landed" && r.item.delivered === false && (
                  <>
                    <strong>Spacefill finished {r.amount}</strong>, and the bridge message is waiting to be replayed
                  </>
                )}
                {r.item.kind === "Adopted" && (
                  <>
                    <strong>Rescue requested for {r.amount}</strong>
                    {r.to && (
                      <>
                        {" "}
                        for <code title={r.to}>{shortAddr(r.to)}</code>
                      </>
                    )}
                    , waiting to be finished
                  </>
                )}
                {r.item.kind === "Blocked" && <strong>The recipient's wallet refused the payout, so Spacefill stopped.</strong>}
                {r.item.kind === "NotYet" && <strong>Tried a little early. It will retry on the next tick.</strong>}
              </p>
              <p className="meta">
                {r.item.kind === "Landed" && (
                  <>{r.after != null ? `${fmtDuration(r.after)} after the rescue was requested` : "Finished without a rescue request"} · </>
                )}
                {r.at ? `${fmtAge(now - r.at)} ago · ` : ""}
                <a href={openLink(r.item.hash)}>
                  <code title={r.item.hash}>{short(r.item.hash, 8, 4)}</code>
                </a>
                {" · "}
                <a href={txUrl("sepolia", r.item.txHash)} target="_blank" rel="noreferrer">
                  transaction
                </a>
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Stuck right now ----------

const TOP = 8;

export function StuckPanel({ stuck }: { stuck: StuckData }) {
  const [all, setAll] = useState(false);
  const [byAge, setByAge] = useState(false);
  const { file, open, ready, error } = stuck;
  const now = Math.floor(Date.now() / 1000);

  const sorted = open
    ? [...open].sort((a, b) => {
        if (byAge) return a.provedAt - b.provedAt;
        const d = BigInt(b.wei ?? "0") - BigInt(a.wei ?? "0");
        return d > 0n ? 1 : d < 0n ? -1 : a.provedAt - b.provedAt;
      })
    : [];
  const shown = all ? sorted : sorted.slice(0, TOP);

  return (
    <section aria-labelledby="stuck-h" className="block">
      <div className="block-head">
        <h2 id="stuck-h">Stuck right now</h2>
        {open && open.length > 1 && (
          <button className="linkish" onClick={() => setByAge((v) => !v)}>
            {byAge ? "Oldest first. Sort by amount" : "Largest first. Sort by oldest"}
          </button>
        )}
      </div>
      <p className="lede">Withdrawals on Base Sepolia that were proven and then forgotten. Open one to see where it stands and rescue it.</p>
      {error ? (
        <p className="error">{error}</p>
      ) : !file ? (
        <p className="muted">Loading the snapshot...</p>
      ) : !open ? (
        <p className="muted">Checking each one against the bridge, live...</p>
      ) : open.length === 0 ? (
        <p className="muted">Everything in the snapshot has been finished. Nothing is stuck there right now.</p>
      ) : (
        <>
          <ul className="stuck">
            {shown.map((e) => {
              const isReady = ready?.[e.hash];
              const amt = e.amount ? `${fmtAmount(e.amount)} ${e.symbol ?? ""}`.trim() : "Bridge message";
              return (
                <li key={e.hash}>
                  <a className="stuck-row" href={openLink(e.proveTx)} aria-label={`Open the withdrawal of ${amt}`}>
                    <span className="amt num">{amt}</span>
                    <span className="to">
                      to <code>{e.to ? shortAddr(e.to) : short(e.hash, 6, 4)}</code>
                    </span>
                    <span className="age">
                      {isReady === false ? `proven ${fmtAge(now - e.provedAt)} ago, not ready yet` : `stuck ${fmtAge(now - e.provedAt)}`}
                    </span>
                    {isReady === true && <span className="ready">Ready to rescue</span>}
                    <span className="btn small go" aria-hidden="true">
                      Open
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
          {sorted.length > shown.length && (
            <button className="btn" onClick={() => setAll(true)}>
              Show all {sorted.length}
            </button>
          )}
          <p className="muted note">
            Snapshot of proofs from the last {file.days} days on Base Sepolia. Whether each one is still unfinished, and whether the bridge says it
            is ready, is checked live in your browser right now.
          </p>
        </>
      )}
    </section>
  );
}

// ---------- How it works ----------

export function HowItWorks() {
  return (
    <section className="how" aria-labelledby="how-h">
      <h2 id="how-h">How it works</h2>
      <div className="how-grid">
        <ol className="how-steps">
          <li>
            <h3>You withdraw and prove it</h3>
            <p>The official bridge steps stay yours: start on Base, prove on Ethereum. Nothing to sign up for.</p>
          </li>
          <li>
            <h3>Reactive watches the bridge</h3>
            <p>Reactive Network sees the proof and tracks when the safety window ends. No server, no bot to run.</p>
          </li>
          <li>
            <h3>The Desk finishes it</h3>
            <p>When the bridge allows it, the Desk completes the withdrawal. Funds go from the bridge straight to the owner.</p>
          </li>
        </ol>
        <svg className="diagram" viewBox="0 0 360 450" role="img" aria-labelledby="dg-t dg-d">
          <title id="dg-t">How Spacefill finishes a withdrawal</title>
          <desc id="dg-d">
            A withdrawal starts on Base Sepolia and is proven on the Ethereum bridge. Reactive Network watches both chains. When the
            bridge allows it, the Spacefill Desk finishes the withdrawal and the funds reach the owner's wallet.
          </desc>
          <defs>
            <marker id="ah" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" className="dg-head" />
            </marker>
            <marker id="ahf" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" className="dg-head-fill" />
            </marker>
          </defs>
          <rect x="225" y="10" width="130" height="310" rx="10" className="dg-watch" />
          <text x="290" y="150" textAnchor="middle" className="dg-t1">Reactive</text>
          <text x="290" y="172" textAnchor="middle" className="dg-t1">Network</text>
          <text x="290" y="198" textAnchor="middle" className="dg-t2">watching both</text>
          <text x="290" y="218" textAnchor="middle" className="dg-t2">chains</text>
          <path d="M225 45 H192" className="dg-dash" markerEnd="url(#ah)" />
          <path d="M225 165 H192" className="dg-dash" markerEnd="url(#ah)" />
          <path d="M225 285 H192" className="dg-fill-line" markerEnd="url(#ahf)" />
          <rect x="10" y="10" width="180" height="70" rx="8" className="dg-box" />
          <text x="22" y="40" className="dg-t1">Base Sepolia</text>
          <text x="22" y="62" className="dg-t2">Withdrawal starts</text>
          <path d="M100 80 V126" className="dg-line" markerEnd="url(#ah)" />
          <rect x="10" y="130" width="180" height="70" rx="8" className="dg-box" />
          <text x="22" y="160" className="dg-t1">Ethereum bridge</text>
          <text x="22" y="182" className="dg-t2">Proven, then waits</text>
          <path d="M100 200 V246" className="dg-fill-line" markerEnd="url(#ahf)" />
          <rect x="10" y="250" width="180" height="70" rx="8" className="dg-desk" />
          <text x="22" y="280" className="dg-t1 dg-on">Spacefill Desk</text>
          <text x="22" y="302" className="dg-t2 dg-on">Finishes it</text>
          <path d="M100 320 V366" className="dg-fill-line" markerEnd="url(#ahf)" />
          <rect x="10" y="370" width="180" height="70" rx="8" className="dg-box" />
          <text x="22" y="400" className="dg-t1">Owner's wallet</text>
          <text x="22" y="422" className="dg-t2">Funds arrive</text>
        </svg>
      </div>
    </section>
  );
}

export function Limits() {
  return (
    <section className="limits" aria-labelledby="no-h">
      <h2 id="no-h">What it does not do</h2>
      <ul>
        <li>It does not prove withdrawals. Proving stays with you, on the official bridge.</li>
        <li>
          It skips kinds it cannot finish safely. Only standard bridge messages up to 768 bytes, and plain ETH of at least 0.001 ETH to ordinary
          wallets, are finished automatically.
        </li>
        <li>It is a testnet product for now. Nothing here touches real money.</li>
      </ul>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="foot-site">
      <div className="wrap">
        <ul className="addrs">
          {DESK_ADDRESS && (
            <li>
              <span>Desk on Ethereum Sepolia</span>
              <a href={addrUrl("sepolia", DESK_ADDRESS)} target="_blank" rel="noreferrer">
                <code>{DESK_ADDRESS}</code>
              </a>
            </li>
          )}
          {REACTIVE_ADDRESS && (
            <li>
              <span>Reactive contract on Lasna</span>
              <a href={`${EXPLORERS.lasna}/address/${REACTIVE_ADDRESS}`} target="_blank" rel="noreferrer">
                <code>{REACTIVE_ADDRESS}</code>
              </a>
            </li>
          )}
          <li>
            <span>Source code</span>
            <a href="https://github.com/Techkeyy/spacefill" target="_blank" rel="noreferrer">
              github.com/Techkeyy/spacefill
            </a>
          </li>
        </ul>
        <p className="muted census">
          Why this exists: a census of Base mainnet from August to November 2026 found 712 withdrawals proven but still unfinished after more
          than 3 days, with a median wait of 39 days. Every number on this page is read from the chain in your browser, with no server in
          between.
        </p>
      </div>
    </footer>
  );
}
