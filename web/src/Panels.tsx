import { useCallback, useEffect, useState } from "react";
import { formatEther, parseEther, type Hex } from "viem";
import { eth } from "./chain";
import { DESK_ADDRESS, DESK_DEPLOY_BLOCK, POLL_MS } from "./config";
import { checkFinalized, loadStuck, readFeed, readPool, type FeedItem, type Pool, type StuckFile } from "./desk";
import { addrUrl, fmtTime, short, txUrl } from "./util";
import { topUp, WalletError } from "./wallet";

export const openLink = (w: string) => `?w=${w}`;

const NotDeployed = ({ what }: { what: string }) => (
  <p className="muted">Not deployed yet. {what} will appear here once Spacefill goes live on Sepolia.</p>
);

// ---------- Sponsor pool ----------

export function PoolPanel() {
  const [pool, setPool] = useState<Pool | null>(null);
  const [err, setErr] = useState(false);
  const [amount, setAmount] = useState("0.01");
  const [st, setSt] = useState<{ k: "idle" | "wallet" | "sent" | "done" | "error"; msg?: string; tx?: Hex }>({ k: "idle" });

  const load = useCallback(async () => {
    try {
      setPool(await readPool());
      setErr(false);
    } catch {
      setErr(true);
    }
  }, []);

  useEffect(() => {
    if (!DESK_ADDRESS) return;
    void load();
    const t = setInterval(load, POLL_MS * 2);
    return () => clearInterval(t);
  }, [load]);

  let wei: bigint | null = null;
  try {
    wei = parseEther(amount || "0");
    if (wei <= 0n) wei = null;
  } catch {
    wei = null;
  }

  async function go() {
    if (!wei) return;
    setSt({ k: "wallet" });
    try {
      const tx = await topUp(wei);
      setSt({ k: "sent", tx });
      await eth.waitForTransactionReceipt({ hash: tx });
      setSt({ k: "done", tx });
      void load();
    } catch (e) {
      setSt({ k: "error", msg: e instanceof WalletError ? e.message : "The top up did not go through. Nothing was sent." });
    }
  }

  return (
    <section aria-labelledby="pool-h" className="panel">
      <h2 id="pool-h">Sponsor pool</h2>
      <p className="lede">Pays the gas to finish withdrawals. Anyone can top it up.</p>
      {!DESK_ADDRESS ? (
        <NotDeployed what="The pool balance" />
      ) : err && !pool ? (
        <p className="error">Could not read the pool right now.</p>
      ) : !pool ? (
        <p className="muted">Reading the pool...</p>
      ) : (
        <>
          <p className="big">
            {Number(formatEther(pool.balance)).toLocaleString(undefined, { maximumFractionDigits: 4 })} <span>ETH</span>
          </p>
          {pool.debt > 0n && (
            <p className="warn" role="status">
              Paused: the pool ran dry. Jobs wait and resume after a top-up.
            </p>
          )}
          <p className="muted">
            Desk <a href={addrUrl("sepolia", DESK_ADDRESS)} target="_blank" rel="noreferrer"><code>{short(DESK_ADDRESS)}</code></a>
          </p>
          <div className="topup">
            <label htmlFor="amt">Top up (Sepolia ETH)</label>
            <div className="row">
              <input id="amt" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!wei} />
              <button className="btn" onClick={go} disabled={!wei || st.k === "wallet" || st.k === "sent"}>
                {st.k === "wallet" ? "Confirm in wallet" : st.k === "sent" ? "Confirming..." : "Top up"}
              </button>
            </div>
            {!wei && <p className="error">Enter an amount above zero, like 0.01.</p>}
            {st.k === "done" && st.tx && (
              <p role="status">
                Added to the pool. <a href={txUrl("sepolia", st.tx)} target="_blank" rel="noreferrer">View transaction</a>
              </p>
            )}
            {st.k === "error" && <p role="alert" className="error">{st.msg}</p>}
          </div>
        </>
      )}
    </section>
  );
}

// ---------- Live feed ----------

const feedText: Record<FeedItem["kind"], string> = {
  Adopted: "Rescued by a visitor",
  Landed: "Landed by Spacefill",
  Blocked: "Blocked by the recipient's wallet",
  NotYet: "Tried too early, will retry",
};

export function FeedPanel() {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [err, setErr] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await readFeed());
      setErr(false);
    } catch {
      setErr(true);
    }
  }, []);

  useEffect(() => {
    if (!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null) return;
    void load();
    const t = setInterval(load, POLL_MS * 4);
    return () => clearInterval(t);
  }, [load]);

  return (
    <section aria-labelledby="feed-h" className="panel wide">
      <h2 id="feed-h">Recent activity</h2>
      {!DESK_ADDRESS || DESK_DEPLOY_BLOCK == null ? (
        <NotDeployed what="Recent rescues and landings" />
      ) : err && !items ? (
        <p className="error">Could not read recent activity right now. It will retry.</p>
      ) : !items ? (
        <p className="muted">Reading recent activity...</p>
      ) : items.length === 0 ? (
        <p className="muted">Nothing yet in roughly the last week. Rescues and landings appear here as they happen.</p>
      ) : (
        <ul className="feed">
          {items.map((i) => (
            <li key={`${i.txHash}-${i.logIndex}`}>
              <span className={`tag ${i.kind}`}>{feedText[i.kind]}</span>
              <a href={openLink(i.hash)} title={i.hash}>
                <code>{short(i.hash, 10, 6)}</code>
              </a>
              {i.value != null && i.value > 0n && <span className="muted">{formatEther(i.value)} ETH</span>}
              {i.kind === "Landed" && i.delivered === false && (
                <span className="warn">Finished, but the bridge message is waiting to be replayed</span>
              )}
              <a className="muted" href={txUrl("sepolia", i.txHash)} target="_blank" rel="noreferrer">
                transaction
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- Stuck right now ----------

export function StuckPanel() {
  const [file, setFile] = useState<StuckFile | null>(null);
  const [live, setLive] = useState<Record<string, boolean> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let off = false;
    (async () => {
      try {
        const f = await loadStuck();
        if (off) return;
        setFile(f);
        const map = await checkFinalized(f.entries.map((e) => e.hash));
        if (!off) setLive(map);
      } catch {
        if (!off) setErr("Could not load the list of stuck withdrawals.");
      }
    })();
    return () => {
      off = true;
    };
  }, []);

  const open = file && live ? file.entries.filter((e) => live[e.hash] === false) : [];
  const shown = all ? open : open.slice(0, 8);

  return (
    <section aria-labelledby="stuck-h" className="panel wide">
      <h2 id="stuck-h">Stuck right now</h2>
      <p className="lede">Proven withdrawals on Base Sepolia that nobody has finished. Open one to see its status and rescue it.</p>
      {err ? (
        <p className="error">{err}</p>
      ) : !file ? (
        <p className="muted">Loading the snapshot...</p>
      ) : !live ? (
        <p className="muted">Checking each withdrawal live...</p>
      ) : open.length === 0 ? (
        <p className="muted">Everything in the snapshot has been finished. Nothing is stuck there right now.</p>
      ) : (
        <>
          <ul className="feed">
            {shown.map((e) => (
              <li key={e.hash}>
                <a href={openLink(e.proveTx)} title={e.hash}>
                  <code>{short(e.hash, 10, 6)}</code>
                </a>
                <span className="muted">proven {fmtTime(e.provedAt)}</span>
                <a className="btn small" href={openLink(e.proveTx)}>
                  Open
                </a>
              </li>
            ))}
          </ul>
          {open.length > shown.length && (
            <button className="btn" onClick={() => setAll(true)}>
              Show all {open.length}
            </button>
          )}
          <p className="muted">
            Snapshot from {fmtTime(file.generatedAt)} covering the last {file.days} days. Whether each one is finished is checked live now.
          </p>
        </>
      )}
    </section>
  );
}
