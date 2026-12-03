import { formatEther } from "viem";
import { Art1, Art2, Art3, Art4, HeroArt } from "./Art";
import { ReactiveLoop } from "./Loop";
import { SectionLink } from "./Shell";
import { CHAIN_LIST, README_PROOF, REPO } from "./config";
import { useDesks, useStuck } from "./data";
import { useFeed, type Row } from "./feed";
import { useLanding } from "./landing-data";
import { useReveal } from "./reveal";
import { Link } from "./router";
import { ChainBadge, Ext } from "./ui";
import { appLink, fmtAge, fmtEth, shortAddr, short, txUrl } from "./util";

const CENSUS = `${REPO}/tree/main/census`;

export default function Landing() {
  const desks = useDesks();
  const loop = useLanding(desks);
  useReveal();
  return (
    <main id="main">
      <Hero />
      <LiveStrip desks={desks} />
      <Problem />
      <How />
      <ReactiveLoop state={loop} />
      <Proof desks={desks} />
      <BuiltOn />
      <Limits />
    </main>
  );
}

// ---------- 1. Hero ----------

function Hero() {
  return (
    <section className="hero" aria-labelledby="h1">
      <div className="wrap hero-grid">
        <div className="hero-copy">
          <p className="eyebrow">Base and Unichain withdrawals</p>
          <h1 id="h1">
            Prove it once. <br />
            <span className="hl">Spacefill</span> <br />
            lands it.
          </h1>
          <p className="lede">
            A withdrawal to Ethereum ends with a step people forget, so the funds sit in the bridge. Spacefill comes back for it and pays the owner
            straight from the bridge.
          </p>
          <div className="cta-row">
            <Link to="/app" className="btn primary">
              Open the app
            </Link>
            <SectionLink id="proof">
              <span className="btn ghost">See live rescues</span>
            </SectionLink>
          </div>
        </div>
        <div className="hero-art-wrap">
          <HeroArt />
        </div>
      </div>
    </section>
  );
}

// ---------- 2. Live strip ----------

function LiveStrip({ desks }: { desks: ReturnType<typeof useDesks> }) {
  const { rows, error } = useFeed(desks, { kinds: ["Adopted", "Landed"], limit: 6 });
  const stuckBase = useStuck(CHAIN_LIST[0]);
  const stuckUni = useStuck(CHAIN_LIST[1]);
  const total = { count: 0, wei: 0n };
  let have = 0;
  for (const k of ["base", "unichain"] as const) {
    const st = desks[k].stats;
    if (st) {
      have++;
      total.count += st.count;
      total.wei += st.wei;
    }
  }
  const nowS = Math.floor(Date.now() / 1000);
  return (
    <section className="strip" aria-label="Live from the chain">
      <div className="wrap">
        <div className="strip-head">
          <p className="eyebrow">
            <span className="live-dot" aria-hidden="true" /> Live, read from the chain in your browser
          </p>
          <dl className="strip-stats">
            <div>
              <dt>Finished by Spacefill</dt>
              <dd className="num">
                {have === 2 ? (
                  <>
                    {total.count} <span className="unit">withdrawals</span>, {fmtEth(total.wei)} <span className="unit">ETH</span>
                  </>
                ) : (
                  <span className="muted">Reading...</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Ready, and nobody finished them</dt>
              <dd className="num">
                {stuckBase.ready && stuckUni.ready ? (
                  <>
                    {[stuckBase.ready, stuckUni.ready].flatMap((r) => Object.values(r)).filter(Boolean).length} <span className="unit">across both chains</span>
                  </>
                ) : stuckBase.error || stuckUni.error ? (
                  <span className="muted">Unavailable</span>
                ) : (
                  <span className="muted">Checking...</span>
                )}
              </dd>
            </div>
          </dl>
        </div>
        {error && !rows ? (
          <p className="error" role="alert">Could not read the Desks right now. It will retry.</p>
        ) : !rows ? (
          <p className="muted" role="status">Reading the latest events...</p>
        ) : rows.length === 0 ? (
          <p className="muted">No events yet. The first rescue or landing will show up here within a minute.</p>
        ) : (
          <ul className="strip-list">
            {rows.map((r) => (
              <li key={r.key}>
                <StripItem r={r} nowS={nowS} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function StripItem({ r, nowS }: { r: Row; nowS: number }) {
  const label = r.kind === "Landed" ? "Landed" : "Rescue requested";
  const inner = (
    <>
      <span className="si-top">
        <ChainBadge chain={r.chain} />
        <span className={`si-kind ${r.kind}`}>{label}</span>
      </span>
      <span className="si-amt num">{r.amount}</span>
      <span className="si-meta">{r.at ? `${fmtAge(nowS - r.at)} ago` : "recently"}</span>
    </>
  );
  return r.openable ? (
    <Link to={appLink(r.hash)} className="strip-item" aria-label={`${label}, ${r.amount} on ${r.chain}. Open in the app`}>
      {inner}
    </Link>
  ) : (
    <Ext href={txUrl("sepolia", r.txHash)} className="strip-item">
      {inner}
    </Ext>
  );
}

// ---------- 3. The problem ----------

function Problem() {
  return (
    <section className="sec problem" aria-labelledby="problem-h">
      <div className="wrap">
        <p className="eyebrow">The problem</p>
        <h2 id="problem-h" className="sec-big">
          Proven withdrawals sit unfinished, because the last step needs the owner to come back.
        </h2>
        <ul className="facts">
          <li>
            <span className="fact-n num">712</span>
            <span className="fact-t">withdrawals on Base mainnet were proven more than 3 days ago and are still not finalized.</span>
          </li>
          <li>
            <span className="fact-n num">39 days</span>
            <span className="fact-t">is how long the median one has waited, computed from block timestamps.</span>
          </li>
          <li>
            <span className="fact-n num">16 of 40</span>
            <span className="fact-t">withdrawals in a random sample simulate a successful finalize. The money is just sitting there.</span>
          </li>
        </ul>
        <p className="answer">
          Spacefill is the part that comes back: it watches the bridge, waits out the safety window and finishes the withdrawal for you.
        </p>
        <p className="muted small">
          Census of Base mainnet withdrawals from August to November 2026, snapshot taken 2 December 2026 and kept in the repo. <Ext href={CENSUS}>Scripts and data</Ext>
        </p>
      </div>
    </section>
  );
}

// ---------- 4. How it works ----------

const STEPS = [
  { art: <Art1 />, n: "01", t: "Withdraw", d: "Start the withdrawal on Base or Unichain, with any wallet or bridge page." },
  { art: <Art2 />, n: "02", t: "Prove", d: "Prove it on Ethereum. This is the one step you still do." },
  { art: <Art3 />, n: "03", t: "Reactive waits", d: "Reactive Network watches the bridge and waits out the safety window for you." },
  { art: <Art4 />, n: "04", t: "It lands", d: "The Desk finishes it. Funds go from the bridge straight to the owner." },
];

function How() {
  return (
    <section id="how" className="sec how" aria-labelledby="how-h">
      <div className="wrap">
        <p className="eyebrow">How it works</p>
        <h2 id="how-h" className="sec-title">Four steps, and you only do two.</h2>
        <ol className="cards">
          {STEPS.map((s) => (
            <li key={s.n} className="card">
              {s.art}
              <p className="card-n num">{s.n}</p>
              <h3>{s.t}</h3>
              <p>{s.d}</p>
            </li>
          ))}
        </ol>
        <p className="rescue-note">
          <strong>Already stuck?</strong> Paste an old proven withdrawal into the app and press Rescue. One small transaction tells the Desk about it,
          and the same loop finishes it.
        </p>
      </div>
    </section>
  );
}

// ---------- 6. Live proof ----------

function Proof({ desks }: { desks: ReturnType<typeof useDesks> }) {
  const { rows, error } = useFeed(desks, { kinds: ["Landed"], limit: 14, collapse: true });
  const landed = rows?.filter((r) => r.delivered !== false) ?? null;
  const nowS = Math.floor(Date.now() / 1000);
  return (
    <section id="proof" className="sec proof" aria-labelledby="proof-h">
      <div className="wrap">
        <p className="eyebrow">Live proof</p>
        <h2 id="proof-h" className="sec-title">Real withdrawals, finished and paid out.</h2>
        <p className="sec-lede">
          Each row is a Landed event from a Desk contract, read live from Sepolia. Every rescue here was for a stranger. Our own two small test withdrawals, 0.002 and 0.003 ETH, join the list when they land. Anyone can send the one rescue call, and after it no key of ours is involved.
        </p>
        {error && !rows ? (
          <p className="error" role="alert">Could not read the Desks right now. It will retry.</p>
        ) : !landed ? (
          <p className="muted" role="status">Reading Landed events from both chains...</p>
        ) : landed.length === 0 ? (
          <p className="muted">Nothing has landed yet. The first one will appear here as soon as it does.</p>
        ) : (
          <div className="table-wrap">
            <table className="proof-table">
              <thead>
                <tr>
                  <th scope="col">Amount</th>
                  <th scope="col">Chain</th>
                  <th scope="col">Recipient</th>
                  <th scope="col">Landed</th>
                  <th scope="col">Landed transaction</th>
                </tr>
              </thead>
              <tbody>
                {landed.map((r) => (
                  <tr key={r.key}>
                    <td className="num amt" data-label="Amount">{r.amount}</td>
                    <td data-label="Chain"><ChainBadge chain={r.chain} /></td>
                    <td data-label="Recipient">{r.to ? <code title={r.to}>{shortAddr(r.to)}</code> : "the owner"}</td>
                    <td data-label="Landed" className="muted">{r.at ? `${fmtAge(nowS - r.at)} ago` : ""}</td>
                    <td data-label="Transaction">
                      <Ext href={txUrl("sepolia", r.txHash)}>
                        <code>{short(r.txHash, 8, 6)}</code>
                      </Ext>
                      {r.openable && (
                        <>
                          {" "}
                          <Link to={appLink(r.hash)} className="small">Open</Link>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="proof-links">
          <Ext href={README_PROOF}>Read the full five-transaction proof in the README</Ext>
          <Link to="/app?tab=activity">All Desk activity</Link>
        </p>
        <p className="muted small">
          Total across both chains so far: {sumLine(desks)}.
        </p>
      </div>
    </section>
  );
}

function sumLine(desks: ReturnType<typeof useDesks>) {
  const a = desks.base.stats;
  const b = desks.unichain.stats;
  if (!a || !b) return "reading...";
  return `${a.count + b.count} landed, ${Number(formatEther(a.wei + b.wei)).toLocaleString(undefined, { maximumFractionDigits: 4 })} ETH`;
}

// ---------- 7. Built on ----------

function BuiltOn() {
  return (
    <section className="sec built" aria-labelledby="built-h">
      <div className="wrap">
        <p className="eyebrow">Built on</p>
        <h2 id="built-h" className="sec-title">Two pieces of plumbing.</h2>
        <div className="built-grid">
          <article>
            <h3>Reactive Network</h3>
            <p>Omni callbacks, a cron tick and the Lasna network. One contract listens to two chains and calls the Desk back when the bridge allows it.</p>
          </article>
          <article>
            <h3>OP Stack bridges</h3>
            <p>
              Base Sepolia and Unichain Sepolia today. Any OP-stack chain is a deploy setting: the same contracts, with different constructor arguments
              only.
            </p>
          </article>
        </div>
      </div>
    </section>
  );
}

// ---------- 8. What it does not do ----------

function Limits() {
  return (
    <section className="sec limits" aria-labelledby="limits-h">
      <div className="wrap">
        <p className="eyebrow">What it does not do</p>
        <h2 id="limits-h" className="sec-title">Kept honest.</h2>
        <ul className="limit-list">
          <li>The prove step stays yours. Spacefill finishes withdrawals after they are proven.</li>
          <li>
            Other kinds are skipped on purpose. Only bridge messages and plain ETH of at least 0.001 to ordinary wallets are finished, because finishing
            anything else at the wrong moment can lose the funds.
          </li>
          <li>It is testnet only. Nothing here touches real money.</li>
        </ul>
      </div>
    </section>
  );
}
