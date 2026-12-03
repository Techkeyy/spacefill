import { useEffect, useMemo, useState, type ReactNode } from "react";
import { EXPLORERS } from "./config";
import { appLink, fmtAge, short, shortAddr, txUrl } from "./util";
import { Link } from "./router";
import type { Landing, LoopState } from "./landing-data";

type Lane = "l2" | "eth" | "lasna";
type Stage = { id: string; lane: Lane; title: string; sub: string; detail: string };

const STAGES: Stage[] = [
  { id: "mp", lane: "l2", title: "MessagePassed", sub: "withdrawal starts", detail: "The withdrawal starts on the L2 (Base or Unichain). The L2 message passer emits MessagePassed." },
  { id: "pv", lane: "eth", title: "WithdrawalProven", sub: "the step you do", detail: "The owner proves it on Ethereum. The bridge portal emits WithdrawalProven. This is the one step Spacefill does not do." },
  { id: "rx", lane: "lasna", title: "react() + cron", sub: "SpacefillReactive", detail: "SpacefillReactive on Reactive Lasna hears both events in react(), then a cron tick finds the jobs that are due and asks for a callback. The Desk asks the bridge whether it is ready." },
  { id: "cb", lane: "eth", title: "callback", sub: "SpacefillDesk", detail: "The Reactive callback proxy calls SpacefillDesk on Sepolia." },
  { id: "fz", lane: "eth", title: "finalize", sub: "portal pays owner", detail: "The Desk calls finalizeWithdrawalTransactionExternalProof on the portal. The funds go from the bridge straight to the owner." },
  { id: "wf", lane: "lasna", title: "WithdrawalFinalized", sub: "job closes", detail: "The portal emits WithdrawalFinalized. SpacefillReactive hears it and closes the job." },
];

const COL = (i: number) => 222 + i * 160;
const ROW: Record<Lane, number> = { l2: 62, eth: 160, lasna: 258 };
const W = 148;
const H = 58;
const EDGES: [number, number][] = [
  [0, 2],
  [1, 2],
  [2, 3],
  [3, 4],
  [4, 5],
];

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

function useSequence(count: number) {
  const [reduced] = useState(reducedMotion);
  const [paused, setPaused] = useState(false);
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (reduced || paused) return;
    // Light each stage in turn, hold on the last one, then start again.
    const t = setInterval(() => setStep((s) => (s + 1) % (count + 3)), 1250);
    return () => clearInterval(t);
  }, [reduced, paused, count]);
  const active = reduced ? count - 1 : Math.min(step, count - 1);
  return { active, lit: reduced ? count : Math.min(step + 1, count), paused, setPaused, reduced, jump: (i: number) => { setPaused(true); setStep(i); } };
}

type Evidence = { label: string; href: string }[];

function evidenceFor(landing: Landing | null): Evidence[] {
  const none: Evidence = [];
  if (!landing) return STAGES.map(() => none);
  const l = landing.lasna;
  const lasna = (h?: string, label = "Lasna transaction") => (h ? [{ label, href: txUrl("lasna", h) }] : []);
  return [
    none,
    landing.proveTx
      ? [{ label: "Prove transaction", href: txUrl("sepolia", landing.proveTx) }]
      : none,
    [...lasna(l.tracked ?? l.scheduled, "react() transaction"), ...lasna(l.dispatched, "cron callback request")],
    [{ label: "Desk Landed transaction", href: txUrl("sepolia", landing.landedTx) }],
    [{ label: "Same transaction: WithdrawalFinalized", href: txUrl("sepolia", landing.landedTx) }],
    lasna(l.closed, "Closed transaction"),
  ];
}

export function ReactiveLoop({ state }: { state: LoopState }) {
  const seq = useSequence(STAGES.length);
  const landing = state.k === "ready" ? state.landing : null;
  const evidence = useMemo(() => evidenceFor(landing), [landing]);
  const now = Math.floor(Date.now() / 1000);

  return (
    <section id="loop" className="sec loop" aria-labelledby="loop-h">
      <div className="wrap">
        <p className="eyebrow">The reactive loop</p>
        <h2 id="loop-h" className="sec-title">One contract that listens, and one that finishes.</h2>
        <p className="sec-lede">
          No bot and no server. Reactive Network watches both chains, waits out the safety window, then calls the Desk back.
        </p>

        <div className="loop-caption" role="status">
          {state.k === "loading" && <span className="muted">Reading the newest landing from the chain...</span>}
          {state.k === "none" && <span className="muted">Showing the mechanism. No landing could be read from the chain right now.</span>}
          {landing && (
            <span>
              <span className="live-dot" aria-hidden="true" /> Replaying a real landing: <strong className="num">{landing.amount}</strong> on{" "}
              {landing.cfg.name} for {landing.to ? <code>{shortAddr(landing.to)}</code> : "the owner"}, finished {fmtAge(now - landing.landedAt)} ago.{" "}
              <Link to={appLink(landing.proveTx ?? landing.hash)}>Open it in the app</Link>
            </span>
          )}
          <button className="btn small ghost" onClick={() => seq.setPaused(!seq.paused)} hidden={seq.reduced} aria-pressed={seq.paused}>
            {seq.paused ? "Play animation" : "Pause animation"}
          </button>
        </div>

        <div className="loop-board">
          <svg className="loop-svg" viewBox="0 0 1120 320" role="img" aria-labelledby="lp-t lp-d">
            <title id="lp-t">The Spacefill reactive loop</title>
            <desc id="lp-d">
              MessagePassed on the L2 and WithdrawalProven on Ethereum are both heard by SpacefillReactive on Reactive Lasna. After a cron tick it
              sends a callback to SpacefillDesk on Sepolia, which finalizes the withdrawal on the portal. WithdrawalFinalized then closes the job.
            </desc>
            <defs>
              <marker id="lp-arrow-off" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0 0 L10 5 L0 10 z" className="lp-head" />
              </marker>
              <marker id="lp-arrow-on" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M0 0 L10 5 L0 10 z" className="lp-head on" />
              </marker>
            </defs>
            {(["l2", "eth", "lasna"] as Lane[]).map((lane) => (
              <g key={lane}>
                <rect x="6" y={ROW[lane] - 40} width="1108" height="80" rx="10" className="lp-lane" />
                <text x="20" y={ROW[lane] - 20} className="lp-lane-label">
                  {lane === "l2" ? "BASE / UNICHAIN" : lane === "eth" ? "SEPOLIA" : "REACTIVE LASNA"}
                </text>
              </g>
            ))}
            {EDGES.map(([a, b]) => {
              const ax = COL(a) + W / 2;
              const bx = COL(b) - W / 2;
              const ay = ROW[STAGES[a].lane];
              const by = ROW[STAGES[b].lane];
              const mx = (ax + bx) / 2;
              const on = seq.lit > b;
              return (
                <path
                  key={`${a}-${b}`}
                  d={`M${ax} ${ay} C${mx} ${ay} ${mx} ${by} ${bx} ${by}`}
                  className={`lp-edge${on ? " on" : ""}`}
                  pathLength="100"
                  markerEnd={`url(#lp-arrow-${on ? "on" : "off"})`}
                />
              );
            })}
            {STAGES.map((s, i) => {
              const on = seq.lit > i;
              const cur = seq.active === i && !seq.reduced;
              const x = COL(i) - W / 2;
              const y = ROW[s.lane] - H / 2;
              return (
                <g key={s.id} className={`lp-node${on ? " on" : ""}${cur ? " cur" : ""}`}>
                  <rect x={x} y={y} width={W} height={H} rx="9" />
                  <text x={x + 10} y={y + 25} className="lp-title">{s.title}</text>
                  <text x={x + 10} y={y + 43} className="lp-sub">{s.sub}</text>
                </g>
              );
            })}
          </svg>

          <ol className="loop-list">
            {STAGES.map((s, i) => {
              const on = seq.lit > i;
              const cur = seq.active === i && !seq.reduced;
              return (
                <li key={s.id} className={`${on ? "on" : ""}${cur ? " cur" : ""}`}>
                  <button className="loop-pick" onClick={() => seq.jump(i)} aria-label={`Show stage ${i + 1}: ${s.title}`}>
                    <span className="loop-n num">{i + 1}</span>
                  </button>
                  <div>
                    <p className="loop-t">
                      <code>{s.title}</code> <span className="muted">on {s.lane === "l2" ? (landing ? landing.cfg.name : "the L2") : s.lane === "eth" ? "Sepolia" : "Lasna"}</span>
                    </p>
                    <p className="loop-d">{s.detail}</p>
                    {evidence[i].length > 0 && (
                      <p className="loop-ev">
                        {evidence[i].map((e, j) => (
                          <ExtLink key={j} href={e.href}>
                            {e.label}
                          </ExtLink>
                        ))}
                      </p>
                    )}
                    {i === 0 && landing && (
                      <p className="loop-ev muted">Withdrawal ID <code title={landing.hash}>{short(landing.hash, 8, 6)}</code></p>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <p className="muted small">
          Contract names and events are the real ones. Links appear only for transactions read from the chain for the landing above; a stage with no link
          means that transaction could not be found.{" "}
          <a href={`${EXPLORERS.lasna}`} target="_blank" rel="noreferrer">Reactive explorer</a>
        </p>
      </div>
    </section>
  );
}

export const ExtLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="ev" href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);
