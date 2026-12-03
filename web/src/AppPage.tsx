import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Hex } from "viem";
import Journey from "./Journey";
import { PoolPanel } from "./Panels";
import { CHAIN_LIST, CHAINS, POLL_MS, type ChainKey } from "./config";
import { useDesks, useStuck, type DeskData } from "./data";
import { reasonText, type FeedItem, type StuckEntry } from "./desk";
import { useFeed } from "./feed";
import { Link, navigate, useLocation } from "./router";
import { ChainBadge, Ext } from "./ui";
import { appLink, fmtAge, fmtAmount, fmtDuration, fmtTime, isHash, short, shortAddr, txUrl } from "./util";
import { describe, findAdopted, findLanded, findProveTx, readStatus, resolveInput, UserError, type Landed, type Meaning, type Resolved, type Status } from "./withdrawal";

type Tab = "check" | "stuck" | "activity";
const TABS: { id: Tab; label: string }[] = [
  { id: "check", label: "Check a withdrawal" },
  { id: "stuck", label: "Stuck right now" },
  { id: "activity", label: "Activity" },
];
const asTab = (v: string | null): Tab => (v === "stuck" || v === "activity" ? v : "check");

// ---------- Look up one withdrawal ----------

type Load =
  | { k: "idle" }
  | { k: "resolving" }
  | { k: "error"; msg: string }
  | { k: "ready"; resolved: Resolved };

function useWithdrawal(w: string) {
  const [load, setLoad] = useState<Load>({ k: "idle" });
  const [meaning, setMeaning] = useState<Meaning | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [landed, setLanded] = useState<Landed | null>(null);
  const [landedLooked, setLandedLooked] = useState(false);
  const [proveTx, setProveTx] = useState<Hex | null>(null);
  const [adoptedTx, setAdoptedTx] = useState<Hex | null>(null);
  const linksFor = useRef<string | null>(null);
  const resolvedRef = useRef<Resolved | null>(null);
  const finalizedRef = useRef(false);

  const refresh = useCallback(async () => {
    const r = resolvedRef.current;
    if (!r) return;
    try {
      const s = await readStatus(r.cfg, r.wtx, r.hash);
      if (resolvedRef.current !== r) return;
      setStatus(s);
      setStatusError(null);
      if (linksFor.current !== r.hash) {
        linksFor.current = r.hash;
        if (r.origin.kind === "prove") setProveTx(r.origin.txHash);
        else if (s.provenAt) findProveTx(r.cfg, r.hash, s.provenAt).then((t) => resolvedRef.current === r && setProveTx(t)).catch(() => undefined);
        findAdopted(r.cfg, r.hash).then((t) => resolvedRef.current === r && setAdoptedTx(t)).catch(() => undefined);
      }
      if (s.finalized && !finalizedRef.current) {
        finalizedRef.current = true;
        findLanded(r.cfg, r.hash, s.provenAt)
          .then((l) => {
            if (resolvedRef.current !== r) return;
            setLanded(l);
            setLandedLooked(true);
          })
          .catch(() => {
            if (resolvedRef.current === r) finalizedRef.current = false; // try again on the next poll
          });
      }
    } catch {
      if (resolvedRef.current === r) setStatusError("The Ethereum Sepolia nodes did not answer. Trying again shortly.");
    }
  }, []);

  // Resolve the pasted hash into a withdrawal.
  useEffect(() => {
    resolvedRef.current = null;
    finalizedRef.current = false;
    setMeaning(null);
    setStatus(null);
    setStatusError(null);
    setLanded(null);
    setLandedLooked(false);
    setProveTx(null);
    setAdoptedTx(null);
    linksFor.current = null;
    if (!w) {
      setLoad({ k: "idle" });
      return;
    }
    if (!isHash(w)) {
      setLoad({ k: "error", msg: "That is not a transaction hash. It should start with 0x followed by 64 characters." });
      return;
    }
    let off = false;
    setLoad({ k: "resolving" });
    resolveInput(w as Hex)
      .then((r) => {
        if (off) return;
        resolvedRef.current = r;
        setLoad({ k: "ready", resolved: r });
        describe(r.cfg, r.wtx).then((m) => !off && setMeaning(m));
        void refresh();
      })
      .catch((e: unknown) => {
        if (off) return;
        setLoad({ k: "error", msg: e instanceof UserError ? e.message : e instanceof Error ? e.message : "Something went wrong." });
      });
    return () => {
      off = true;
    };
  }, [w, refresh]);

  // Poll every 15 seconds until it lands.
  useEffect(() => {
    if (load.k !== "ready" || status?.finalized && landedLooked) return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [load.k, status?.finalized, landedLooked, refresh]);

  // After the user's own rescue, look the rescue transaction up again.
  const changed = useCallback(() => {
    linksFor.current = null;
    void refresh();
  }, [refresh]);

  return { load, meaning, status, statusError, landed, landedLooked, proveTx, adoptedTx, changed };
}

// ---------- The page ----------

export default function AppPage() {
  const loc = useLocation();
  const w = loc.params.get("w")?.trim() ?? "";
  const tab = asTab(loc.params.get("tab"));
  const desks = useDesks();

  const setTab = (t: Tab) => navigate(t === "check" ? appLink(w || undefined) : appLink(undefined, t));
  const onKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length].id;
    setTab(next);
    requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
  };

  return (
    <main id="main" className="app wrap">
      <div className="app-head">
        <p className="eyebrow">The app</p>
        <h1 className="app-title">Where is your withdrawal?</h1>
      </div>
      <div className="tabs" role="tablist" aria-label="App sections">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            className={`tab${tab === t.id ? " on" : ""}`}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKey(e, i)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="tabpanel">
        {tab === "check" && <CheckTab w={w} desks={desks} />}
        {tab === "stuck" && <StuckTab />}
        {tab === "activity" && <ActivityTab desks={desks} />}
      </div>
    </main>
  );
}

// ---------- Tab 1: check ----------

/** Real examples. The Base landed one is the first rescue; the waiting one is our own withdrawal that finishes in a few days. */
const EXAMPLES: { id: string; chain: ChainKey; title: string; note: string; w: string }[] = [
  {
    id: "landed",
    chain: "base",
    title: "A landed rescue",
    note: "A stranger's 2 ETH withdrawal that Spacefill finished.",
    w: "0x816177ce49fe3d867ebab8cd226f96c89995c3e086169c6b2c8f548d23c3fbac",
  },
  {
    id: "waiting",
    chain: "base",
    title: "Waiting for its window",
    note: "An automatic one with a live countdown. Nobody rescued it.",
    w: "0x4659daf3efd8bd39fea4b046cb607a42abfcedb1b36b458669ac2bd346494f3c",
  },
  {
    id: "unichain",
    chain: "unichain",
    title: "A Unichain rescue",
    note: "Opened by its withdrawal ID, as the Unichain Desk recorded it.",
    w: "0xde2527d37d8ffeb9acc322c8d5bd6d3aac5132dae35e13a5b90825acd083edc2",
  },
];

function CheckTab({ w, desks }: { w: string; desks: Record<ChainKey, DeskData> }) {
  const [text, setText] = useState(w);
  useEffect(() => setText(w), [w]);
  const wd = useWithdrawal(w);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(appLink(text.trim() || undefined));
  };

  let lastDesk: FeedItem | null = null;
  if (wd.load.k === "ready") {
    const r = wd.load.resolved;
    lastDesk = desks[r.cfg.key].scan?.events.find((e) => e.hash === r.hash && e.kind !== "Adopted") ?? null;
  }

  return (
    <>
      <form className="finder" onSubmit={submit}>
        <label htmlFor="w">Paste a withdrawal transaction</label>
        <div className="row">
          <input
            id="w"
            name="w"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="0x... a withdrawal or prove transaction hash"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-describedby="w-help"
          />
          <button className="btn primary" type="submit" disabled={wd.load.k === "resolving" || !text.trim()}>
            {wd.load.k === "resolving" ? "Looking it up..." : "Check status"}
          </button>
        </div>
        <p id="w-help" className="muted">
          The chain is found for you. Paste the L2 transaction from Base Sepolia or Unichain Sepolia, or the prove transaction on Sepolia. The link is
          shareable.
        </p>
      </form>

      {wd.load.k === "error" && (
        <p className="error box" role="alert">
          {wd.load.msg}
        </p>
      )}
      {wd.load.k === "resolving" && (
        <p className="muted box" role="status">
          Looking on Base Sepolia, Unichain Sepolia and Sepolia...
        </p>
      )}
      {wd.load.k === "ready" && (
        <Journey
          resolved={wd.load.resolved}
          meaning={wd.meaning}
          status={wd.status}
          statusError={wd.statusError}
          landed={wd.landed}
          landedLooked={wd.landedLooked}
          proveTx={wd.proveTx}
          adoptedTx={wd.adoptedTx}
          lastDesk={lastDesk}
          onChanged={wd.changed}
        />
      )}
      {(wd.load.k === "idle" || wd.load.k === "error") && <Examples />}
    </>
  );
}

function Examples() {
  return (
    <section className="examples" aria-labelledby="ex-h">
      <h2 id="ex-h" className="eyebrow">No withdrawal to hand? Try a real one</h2>
      <ul className="ex-grid">
        {EXAMPLES.map((e) => (
          <li key={e.id}>
            <Link to={appLink(e.w)} className="ex-card">
              <ChainBadge chain={e.chain} />
              <span className="ex-title">{e.title}</span>
              <span className="ex-note">{e.note}</span>
              <span className="ex-go">Open it</span>
            </Link>
          </li>
        ))}
      </ul>
      <p className="muted small">
        Or see all <Link to="/app?tab=stuck">stuck withdrawals</Link>, many of which can be rescued right now.
      </p>
    </section>
  );
}

// ---------- Tab 2: stuck right now ----------

type StuckRow = StuckEntry & { chain: ChainKey };
const TOP = 10;

function StuckTab() {
  const base = useStuck(CHAINS.base);
  const uni = useStuck(CHAINS.unichain);
  const [filter, setFilter] = useState<"all" | ChainKey>("all");
  const [all, setAll] = useState(false);
  const [byAge, setByAge] = useState(false);
  const nowS = Math.floor(Date.now() / 1000);

  const sources = { base, unichain: uni };
  const keys: ChainKey[] = filter === "all" ? ["base", "unichain"] : [filter];
  const loading = keys.some((k) => !sources[k].open && !sources[k].error);
  const errors = keys.filter((k) => sources[k].error);
  const rows: StuckRow[] = keys.flatMap((k) => (sources[k].open ?? []).map((e) => ({ ...e, chain: k })));
  const isReady = (r: StuckRow) => sources[r.chain].ready?.[r.hash];
  rows.sort((a, b) => {
    const q = Number(isReady(b) === true) - Number(isReady(a) === true);
    if (q) return q; // the ones that can be finished now come first
    if (byAge) return a.provedAt - b.provedAt;
    const d = BigInt(b.wei ?? "0") - BigInt(a.wei ?? "0");
    return d > 0n ? 1 : d < 0n ? -1 : a.provedAt - b.provedAt;
  });
  const shown = all ? rows : rows.slice(0, TOP);
  const readyCount = rows.filter((r) => isReady(r) === true).length;
  const readyKnown = keys.every((k) => sources[k].ready || sources[k].error);
  const snapshot = Math.min(...keys.map((k) => sources[k].file?.generatedAt ?? Infinity));

  return (
    <section aria-labelledby="stuck-h">
      <div className="block-head">
        <h2 id="stuck-h">Proven, and waiting for someone to finish them</h2>
        <div className="seg" role="group" aria-label="Filter by chain">
          {(["all", "base", "unichain"] as const).map((f) => (
            <button key={f} className={`seg-b${filter === f ? " on" : ""}`} aria-pressed={filter === f} onClick={() => { setFilter(f); setAll(false); }}>
              {f === "all" ? "Both" : CHAINS[f].label}
            </button>
          ))}
        </div>
      </div>
      <p className="lede">
        {!loading && rows.length > 0 && readyKnown && (
          <>
            <strong><span className="num">{readyCount}</span> can be finished right now, and nobody has.</strong> Another{" "}
            <span className="num">{rows.length - readyCount}</span> are still inside the bridge's normal waiting period.{" "}
          </>
        )}
        Open one to see where it stands.
      </p>
      {errors.map((k) => (
        <p key={k} className="error" role="alert">{sources[k].error}</p>
      ))}
      {loading && errors.length < keys.length ? (
        <p className="muted" role="status">Checking each one against its bridge, live...</p>
      ) : rows.length === 0 ? errors.length > 0 ? null : (
        <p className="muted">Everything in the snapshot has been finished. Nothing is stuck there right now.</p>
      ) : (
        <>
          <div className="sort">
            <button className="linkish" onClick={() => setByAge((v) => !v)}>
              {byAge ? "Oldest first. Sort by amount" : "Largest first. Sort by oldest"}
            </button>
          </div>
          <ul className="stuck">
            {shown.map((e) => {
              const ready = isReady(e);
              const amt = e.amount ? `${fmtAmount(e.amount)} ${e.symbol ?? ""}`.trim() : "Bridge message";
              return (
                <li key={`${e.chain}-${e.hash}`}>
                  <Link className="stuck-row" to={appLink(e.proveTx)} aria-label={`Open the ${amt} withdrawal on ${CHAINS[e.chain].name}`}>
                    <span className="amt num">{amt}</span>
                    <ChainBadge chain={e.chain} />
                    <span className="to">
                      to <code>{e.to ? shortAddr(e.to) : short(e.hash, 6, 4)}</code>
                    </span>
                    <span className="age">{ready === false ? `proven ${fmtAge(nowS - e.provedAt)} ago, not ready yet` : `stuck ${fmtAge(nowS - e.provedAt)}`}</span>
                    {ready === true && <span className="ready">Ready to rescue</span>}
                    <span className="btn small go" aria-hidden="true">Open</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {rows.length > shown.length && (
            <button className="btn" onClick={() => setAll(true)}>
              Show all {rows.length}
            </button>
          )}
          <p className="muted note">
            Snapshot of proofs from the last {base.file?.days ?? uni.file?.days ?? 14} days{Number.isFinite(snapshot) && <>, taken {fmtTime(snapshot)}</>}. Whether each one is still unfinished, and whether the bridge says it is
            ready, is checked live in your browser right now.
          </p>
        </>
      )}
    </section>
  );
}

// ---------- Tab 3: activity ----------

function ActivityTab({ desks }: { desks: Record<ChainKey, DeskData> }) {
  const [filter, setFilter] = useState<"all" | ChainKey>("all");
  const { rows, error } = useFeed(desks, { kinds: ["Adopted", "Landed", "Blocked", "NotYet"], limit: 30, chain: filter, collapse: false });
  const nowS = Math.floor(Date.now() / 1000);
  const pools = filter === "all" ? CHAIN_LIST : [CHAINS[filter]];

  return (
    <>
      <section aria-labelledby="feed-h">
        <div className="block-head">
          <h2 id="feed-h">Desk activity, newest first</h2>
          <div className="seg" role="group" aria-label="Filter by chain">
            {(["all", "base", "unichain"] as const).map((f) => (
              <button key={f} className={`seg-b${filter === f ? " on" : ""}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {f === "all" ? "Both" : CHAINS[f].label}
              </button>
            ))}
          </div>
        </div>
        {error && !rows ? (
          <p className="error" role="alert">Could not read recent activity right now. It will retry.</p>
        ) : !rows ? (
          <p className="muted" role="status">Reading the Desks' events from Ethereum Sepolia...</p>
        ) : rows.length === 0 ? (
          <p className="muted">Nothing yet on this chain. When someone rescues a withdrawal, or Spacefill finishes one, it appears here within a minute.</p>
        ) : (
          <ul className="feed">
            {rows.map((r) => {
              const why = reasonText(r.reason);
              return (
                <li key={r.key} className={`feed-row ${r.kind}`}>
                  <p className="main">
                    <ChainBadge chain={r.chain} />{" "}
                    {r.kind === "Landed" && r.delivered !== false && (
                      <>
                        <strong>Spacefill finished {r.amount}</strong> for {r.to ? <code title={r.to}>{shortAddr(r.to)}</code> : "the owner"}
                      </>
                    )}
                    {r.kind === "Landed" && r.delivered === false && (
                      <>
                        <strong>Spacefill finished {r.amount}</strong>, and the bridge message is waiting to be replayed
                      </>
                    )}
                    {r.kind === "Adopted" && (
                      <>
                        <strong>Rescue requested for {r.amount}</strong>
                        {r.to && (
                          <>
                            {" "}
                            for <code title={r.to}>{shortAddr(r.to)}</code>
                          </>
                        )}
                      </>
                    )}
                    {r.kind === "Blocked" && <strong>The latest finish attempt was blocked{why ? `: ${why}` : ""}. It is retried later.</strong>}
                    {r.kind === "NotYet" && <strong>The latest attempt was a little early and the bridge said not yet. It retries on a later tick.</strong>}
                  </p>
                  <p className="meta">
                    {r.at ? `${fmtAge(nowS - r.at)} ago · ` : ""}
                    {r.kind === "Landed" && r.after != null && <>{fmtDuration(r.after)} after the rescue request · </>}
                    {r.openable ? (
                      <Link to={appLink(r.hash)}>
                        <code title={r.hash}>{short(r.hash, 8, 4)}</code>
                      </Link>
                    ) : (
                      <code title={r.hash}>{short(r.hash, 8, 4)}</code>
                    )}
                    {" · "}
                    <Ext href={txUrl("sepolia", r.txHash)}>transaction</Ext>
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section aria-labelledby="pools-h" className="pools">
        <h2 id="pools-h">Sponsor pools</h2>
        <p className="lede">Each Desk pays gas for finishing withdrawals from its own balance. Anyone can top one up.</p>
        <div className="pool-grid">
          {pools.map((c) => (
            <PoolPanel key={c.key} cfg={c} />
          ))}
        </div>
      </section>
    </>
  );
}
