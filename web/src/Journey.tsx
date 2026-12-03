import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatEther, type Hex } from "viem";
import { reactive } from "./chain";
import type { FeedItem } from "./desk";
import { reasonText } from "./desk";
import { adopt, confirmed, hasWallet, WalletError } from "./wallet";
import { Addr, ChainBadge, Ext } from "./ui";
import { fmtAge, fmtClock, fmtDuration, fmtTime, l2TxUrl, short, txUrl } from "./util";
import type { Landed, Meaning, Resolved, Status } from "./withdrawal";

/** Wall clock in unix seconds, ticking once a second. */
export function useNow(): number {
  const [n, setN] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setN(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return n;
}

type StepState = "done" | "current" | "todo" | "warn";

function Step({ state, title, children, ours }: { state: StepState; title: string; children?: ReactNode; ours?: boolean }) {
  const label = { done: "Done", current: "In progress", todo: "Not yet", warn: "Needs attention" }[state];
  return (
    <li className={`step ${state}${ours ? " ours" : ""}`}>
      <span className="marker" aria-hidden="true" />
      <div className="step-body">
        <h3>
          {title} <span className="sr-only">({label})</span>
        </h3>
        <div className="step-detail">{children}</div>
      </div>
    </li>
  );
}

type Props = {
  resolved: Resolved;
  meaning: Meaning | null;
  status: Status | null;
  statusError: string | null;
  landed: Landed | null;
  landedLooked: boolean;
  proveTx: Hex | null;
  adoptedTx: Hex | null;
  lastDesk: FeedItem | null;
  onChanged: () => void;
};

export default function Journey({ resolved, meaning, status, statusError, landed, landedLooked, proveTx, adoptedTx, lastDesk, onChanged }: Props) {
  const { cfg, wtx, hash, origin } = resolved;
  const s = status;
  const now = useNow();
  const job = s?.job ?? null;
  const scheduled = job?.status === 2;
  const closed = job?.status === 3;
  const rescueAllowed = !!s && s.proven && !s.finalized && s.inScope && !s.jobError && !scheduled && !closed;

  // Headline: one sentence that says where this withdrawal stands.
  let headline = "Checking the chain";
  let sub = "Reading the bridge directly. No server in between.";
  let tone: "ok" | "wait" | "act" | "bad" = "wait";
  if (statusError) {
    headline = "Could not read the chain";
    sub = statusError;
    tone = "bad";
  } else if (s) {
    if (s.finalized) {
      const us = !!landed?.bySpacefill;
      const undelivered = s.delivered === false || landed?.success === false;
      headline = us ? "Finished by Spacefill" : "Landed";
      sub = undelivered
        ? "The bridge finished it, but the recipient's side did not accept the message. It is waiting to be replayed on the bridge."
        : us
          ? "Nobody had to come back for it. The bridge paid the funds out to the recipient."
          : "The bridge paid the funds out to the recipient.";
      tone = undelivered ? "act" : "ok";
    } else if (!s.proven) {
      headline = "Not proven yet";
      sub = "Proving is the one step you still do yourself. Spacefill takes it from there.";
      tone = "act";
    } else if (!s.inScope) {
      headline = "Waiting, and you finish it yourself";
      sub = "Spacefill does not finish this kind of withdrawal automatically.";
      tone = "act";
    } else if (s.ready === false) {
      headline = "Waiting for the bridge safety window";
      sub = scheduled
        ? "Spacefill has it scheduled and will finish it once the bridge allows."
        : rescueAllowed
          ? "Not ready yet. You can queue it now, and Spacefill finishes it once the bridge allows."
          : "Nothing to do right now.";
    } else if (s.ready === true) {
      if (scheduled) {
        headline = "Ready, Spacefill is finishing it";
        sub = "Nothing more to do. Its next attempt is shown below, and this page updates by itself.";
      } else if (rescueAllowed) {
        headline = "Ready, and nobody has finished it";
        sub = "Rescue it and Spacefill finishes it for the owner.";
        tone = "act";
      } else {
        headline = "Ready to finish";
        sub = "Spacefill will pick it up.";
      }
    } else {
      headline = "Proven";
      sub = "Could not check the safety window just now. Trying again shortly.";
    }
  }

  const stage = journeyStage(s);

  return (
    <section aria-labelledby="journey-h" className="journey">
      <div className={`summary ${tone}`} role="status" aria-live="polite">
        <div className="summary-top">
          <ChainBadge chain={cfg} />
          {meaning && <span className="summary-amt num">{meaning.amount ?? "Bridge message"}</span>}
        </div>
        <h2 id="journey-h">{headline}</h2>
        <p>{sub}</p>
        {s && rescueAllowed && <Rescue resolved={resolved} onChanged={onChanged} />}
        {s && !s.proven && (
          <p className="actions">
            <Ext href={cfg.bridgeUrl} className="btn primary">
              Open the {cfg.label} bridge to prove it
            </Ext>
          </p>
        )}
      </div>

      <ol className="steps">
        <Step state="done" title={`Started on ${cfg.label}`}>
          <p>{meaning ? <Meaningful m={meaning} wtx={wtx} /> : "Reading what this withdrawal does..."}</p>
          <p className="muted">
            {origin.kind === "l2" ? (
              <>
                {cfg.name} block {origin.block.toString()}, {fmtTime(origin.time)}. <Ext href={l2TxUrl(cfg.key, origin.txHash)}>View on {cfg.label}</Ext>
              </>
            ) : origin.kind === "prove" ? (
              `Opened from the prove transaction, so the original ${cfg.label} transaction is not shown.`
            ) : (
              `Opened from its withdrawal ID, as recorded when it was rescued. The original ${cfg.label} transaction is not shown.`
            )}
          </p>
          <p className="muted">
            Withdrawal ID <code title={hash}>{short(hash, 10, 8)}</code>
          </p>
        </Step>

        <ProvenStep s={s} proveTx={proveTx} now={now} cfgLabel={cfg.label} bridgeUrl={cfg.bridgeUrl} />
        <WindowStep s={s} now={now} cfgKey={cfg.key} current={stage === "window"} />

        <Step state={stepSpacefill(s)} title="Spacefill" ours>
          {s && !s.inScope && (
            <p>
              Spacefill skips this one. It only finishes standard bridge messages (up to 768 bytes) and plain ETH of at least 0.001 ETH sent to
              ordinary wallets. Finishing other kinds at the wrong moment can lose them, and tiny amounts would cost more to finish than they are worth.
            </p>
          )}
          {s?.inScope && <SpacefillText s={s} />}
          {lastDesk && (lastDesk.kind === "Blocked" || lastDesk.kind === "NotYet") && !s?.finalized && (
            <p className="muted">
              Last callback: {lastDesk.kind === "Blocked" ? "blocked" : "tried a little early"}
              {reasonText(lastDesk.reason) ? ` (${reasonText(lastDesk.reason)})` : ""}. <Ext href={txUrl("sepolia", lastDesk.txHash)}>View it</Ext>
            </p>
          )}
          {adoptedTx && (
            <p className="muted">
              Rescue requested. <Ext href={txUrl("sepolia", adoptedTx)}>View the rescue transaction</Ext>
            </p>
          )}
          {!s && <p className="muted">Checking...</p>}
        </Step>

        <Step state={s?.finalized ? "done" : "todo"} title="Landed" ours={!!landed?.bySpacefill}>
          {s?.finalized ? (
            landed ? (
              <>
                <p>
                  {landed.success && s.delivered !== false ? "Paid out to the recipient." : "Finished, but the bridge message is waiting to be replayed."}{" "}
                  {landed.bySpacefill ? <strong className="credit">Finished by Spacefill.</strong> : "Someone else finished it."}
                </p>
                <p className="muted">
                  Ethereum block {landed.block.toString()}.{" "}
                  <Ext href={txUrl("sepolia", landed.txHash)}>
                    {landed.bySpacefill ? "View the Spacefill Desk transaction (Landed)" : "View the finishing transaction"}
                  </Ext>
                </p>
              </>
            ) : landedLooked ? (
              <p>The bridge reports it as finished. The finishing transaction is too old to find quickly, so it is not linked here.</p>
            ) : (
              <p className="muted">Finding the finishing transaction...</p>
            )
          ) : (
            <p className="muted">Shown here only once the bridge itself reports it as finished.</p>
          )}
        </Step>
      </ol>
      {s && (
        <p className="muted foot">
          Read live from Ethereum Sepolia.{s.finalized ? "" : " Checking again every 15 seconds."}
        </p>
      )}
    </section>
  );
}

type Stage = "proof" | "window" | "spacefill" | "done" | null;
function journeyStage(s: Status | null): Stage {
  if (!s) return null;
  if (s.finalized) return "done";
  if (!s.proven) return "proof";
  if (s.ready === false) return "window";
  return "spacefill";
}

function Meaningful({ m, wtx }: { m: Meaning; wtx: { value: bigint; target: string } }) {
  if (m.kind === "eth" || m.kind === "erc20") {
    return (
      <>
        <strong>{m.amount}</strong> from <Addr a={m.from!} /> to <Addr a={m.to} />
        {m.kind === "erc20" && m.token && (
          <>
            {" "}
            (token <Addr a={m.token} />)
          </>
        )}
      </>
    );
  }
  if (m.kind === "plain") {
    return (
      <>
        <strong>{m.amount}</strong> sent straight to <Addr a={m.to} />
      </>
    );
  }
  return <>A bridge message to the bridge on Ethereum, carrying {formatEther(wtx.value)} ETH. Its contents could not be read.</>;
}

function ProvenStep({ s, proveTx, now, cfgLabel, bridgeUrl }: { s: Status | null; proveTx: Hex | null; now: number; cfgLabel: string; bridgeUrl: string }) {
  if (!s)
    return (
      <Step state="todo" title="Proven on Ethereum">
        <p className="muted">Checking...</p>
      </Step>
    );
  if (!s.proven) {
    return (
      <Step state="warn" title="Not proven yet">
        <p>Proving is the one step you still do yourself.</p>
        <p className="muted">
          Use the official {cfgLabel} bridge to prove it. <Ext href={bridgeUrl}>Open the bridge</Ext>
        </p>
      </Step>
    );
  }
  return (
    <Step state="done" title="Proven on Ethereum">
      <p>
        {s.provenAt ? `Proven ${fmtTime(s.provenAt)} (${fmtDuration(now - s.provenAt)} ago)` : "Proven"}
        {s.prover && (
          <>
            {" "}
            by <Addr a={s.prover} />
          </>
        )}
        .
      </p>
      <p className="muted">
        {s.proofCount} proof{s.proofCount === 1 ? "" : "s"} on record. {proveTx && <Ext href={txUrl("sepolia", proveTx)}>View the prove transaction</Ext>}
      </p>
    </Step>
  );
}

function WindowStep({ s, now, cfgKey, current }: { s: Status | null; now: number; cfgKey: "base" | "unichain"; current: boolean }) {
  if (!s || !s.proven) {
    return (
      <Step state="todo" title="Bridge safety window">
        <p className="muted">Starts once the withdrawal is proven.</p>
      </Step>
    );
  }
  if (s.finalized) {
    return (
      <Step state="done" title="Bridge safety window">
        <p>Cleared.</p>
      </Step>
    );
  }
  if (s.ready === true) {
    return (
      <Step state="done" title="Safety window cleared">
        <p>The bridge confirms this withdrawal can be finished now.</p>
      </Step>
    );
  }
  const est = s.estReady;
  const left = est ? est - now : null;
  return (
    <Step state={s.checkError ? "warn" : current ? "current" : "todo"} title="Bridge safety window">
      {s.checkError ? (
        <p>Could not check the bridge just now. Trying again shortly.</p>
      ) : (
        <>
          <p>The bridge is still waiting for the checkpoint behind this proof to settle.</p>
          {est && left != null && (
            <p className="countdown" aria-live="off">
              {left > 0 ? (
                <>
                  <span className="clock num">{fmtClock(left)}</span> <span className="muted">until the estimated ready time, {fmtTime(est)}</span>
                </>
              ) : (
                <>
                  Estimated ready time was {fmtTime(est)}. <span className="muted">It has passed, but the bridge has not confirmed yet.</span>
                </>
              )}
            </p>
          )}
          <p className="muted">
            Estimate only. {cfgKey === "base" ? "Base Sepolia checkpoints settle about 120 hours after they are posted." : "Unichain Sepolia needs the proof to mature for 7 days and its checkpoint about 3.5 days."}{" "}
            The bridge's own readiness check decides, and this page asks it every 15 seconds.
          </p>
        </>
      )}
    </Step>
  );
}

function stepSpacefill(s: Status | null): StepState {
  if (!s) return "todo";
  if (s.finalized) return "done";
  if (!s.inScope) return "warn";
  if (s.job?.status === 2) return "current";
  if (s.job?.status === 3) return "warn";
  return "todo";
}

// The reactive contract wakes on Cron1000: an event on every Lasna block whose number is a multiple of 1000.
const CRON_BLOCKS = 1000;

/** When the last cron tick ran and how far apart ticks are, measured from Lasna's own block times. */
function useCron(): { last: number; period: number } | null {
  const [cron, setCron] = useState<{ last: number; period: number } | null>(null);
  useEffect(() => {
    let on = true;
    const load = async () => {
      try {
        const head = await reactive.getBlockNumber();
        const tick = head - (head % BigInt(CRON_BLOCKS));
        const [a, b] = await Promise.all([tick - BigInt(CRON_BLOCKS), tick].map((n) => reactive.getBlock({ blockNumber: n })));
        if (on) setCron({ last: Number(b.timestamp), period: Number(b.timestamp - a.timestamp) });
      } catch {
        // Keep the last reading. The schedule line below still shows.
      }
    };
    void load();
    const t = setInterval(load, 30_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, []);
  return cron;
}

function NextCheck({ readyAt, attempts, bridgeReady }: { readyAt: number; attempts: number; bridgeReady: boolean }) {
  const now = useNow();
  const cron = useCron();
  const tries = attempts > 0 ? `Attempts so far: ${attempts}.` : "No attempts yet.";
  if (!cron || cron.period <= 0) {
    return (
      <p>
        Scheduled for {fmtTime(readyAt)}. {tries}
      </p>
    );
  }
  // First tick that is both in the future and not before the job is due.
  const due = readyAt;
  let next = cron.last + cron.period;
  while (next < due) next += cron.period;
  const left = next - now;
  const justRan = bridgeReady && left > 0 && now - cron.last < 120 && cron.last >= due;
  return (
    <>
      <p className="est">
        {left < -240 ? (
          "Could not read Reactive's latest check just now. Trying again shortly."
        ) : left <= 0 || justRan ? (
          bridgeReady ? "Reactive's check is running. The finish usually lands about a minute later." : "Reactive's check is running."
        ) : (
          <>
            <span className="clock num">{fmtClock(left)}</span> <span className="muted">until Reactive next checks this one, about {fmtTime(next)}</span>
          </>
        )}
      </p>
      <p className="muted">
        Spacefill has this one queued. {tries} {bridgeReady ? "The bridge is ready, so the next check should finish it." : "If the bridge is not ready by then, it tries again later. Retries are at most 6 hours apart."}
      </p>
    </>
  );
}

function SpacefillText({ s }: { s: Status }) {
  if (s.jobError) return <p>Could not read Spacefill's job list right now. Trying again shortly.</p>;
  const j = s.job;
  if (!j || j.status === 0) {
    return (
      <p>
        {s.proven && !s.finalized
          ? "Not tracked. Spacefill has not seen this withdrawal, so nobody is finishing it. You can rescue it above."
          : "Not tracked yet."}
      </p>
    );
  }
  if (j.status === 1) return <p>Tracking. Spacefill has seen the withdrawal and is waiting for it to be proven.</p>;
  if (j.status === 2) {
    return <NextCheck readyAt={j.readyAt} attempts={j.attempts} bridgeReady={s.ready === true} />;
  }
  if (s.finalized) return <p>Closed. The withdrawal was finished.</p>;
  return <p>Closed. Spacefill does not finish this one, so you can finish it yourself on the bridge.</p>;
}

// ---------- Rescue ----------

type RescueState =
  | { k: "idle" }
  | { k: "wallet" }
  | { k: "sent"; tx: Hex }
  | { k: "adopted"; tx: Hex }
  | { k: "error"; msg: string; cancelled: boolean };

function Rescue({ resolved, onChanged }: { resolved: Resolved; onChanged: () => void }) {
  const [st, setSt] = useState<RescueState>({ k: "idle" });
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  async function go() {
    setSt({ k: "wallet" });
    try {
      const tx = await adopt(resolved.cfg, resolved.wtx);
      if (!alive.current) return;
      setSt({ k: "sent", tx });
      await confirmed(tx);
      if (!alive.current) return;
      setSt({ k: "adopted", tx });
      onChanged();
    } catch (e) {
      const we = e instanceof WalletError ? e : new WalletError("Something went wrong. Check your wallet, then try again.");
      if (alive.current) setSt({ k: "error", msg: we.message, cancelled: we.cancelled });
    }
  }

  if (st.k === "adopted") {
    return (
      <div className="rescue" role="status">
        <p>
          <strong>Spacefill picked it up.</strong> Reactive tries it at its next check, about every 18 minutes.{" "}
          <Ext href={txUrl("sepolia", st.tx)}>View your transaction</Ext>
        </p>
      </div>
    );
  }
  const busy = st.k === "wallet" || st.k === "sent";
  return (
    <div className="rescue">
      {st.k === "idle" && <p className="muted">Your wallet will ask you to send one small Sepolia transaction to the {resolved.cfg.label} Desk. Spacefill pays to finish the withdrawal.</p>}
      {st.k === "wallet" && <p role="status">Waiting for your wallet. Confirm the transaction there.</p>}
      {st.k === "sent" && (
        <p role="status">
          Submitted. Waiting for Ethereum to confirm. <Ext href={txUrl("sepolia", st.tx)}>View transaction</Ext>
        </p>
      )}
      {st.k === "error" && (
        <p role="alert" className={st.cancelled ? "muted" : "error"}>
          {st.msg}
        </p>
      )}
      <p className="actions">
        <button className="btn primary" onClick={go} disabled={busy}>
          {busy ? "Working..." : st.k === "error" ? "Try the rescue again" : "Rescue this withdrawal"}
        </button>
      </p>
      {!hasWallet() && <p className="muted">No wallet detected in this browser. Install one such as MetaMask to rescue.</p>}
    </div>
  );
}
