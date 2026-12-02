import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatEther, type Hex } from "viem";
import { eth } from "./chain";
import { BRIDGE_DOCS, DESK_ADDRESS, GAME_SETTLE_SECONDS, REACTIVE_ADDRESS } from "./config";
import { addrUrl, fmtDuration, fmtTime, short, txUrl } from "./util";
import { adopt, hasWallet, WalletError } from "./wallet";
import type { Landed, Meaning, Resolved, Status } from "./withdrawal";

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

const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

const Addr = ({ a }: { a: string }) => (
  <Ext href={addrUrl("sepolia", a)}>
    <code>{short(a, 8, 6)}</code>
  </Ext>
);

type Props = {
  resolved: Resolved;
  meaning: Meaning | null;
  status: Status | null;
  statusError: string | null;
  landed: Landed | null;
  landedLooked: boolean;
  proveTx: Hex | null;
  adoptedTx: Hex | null;
  onChanged: () => void;
};

export default function Journey({ resolved, meaning, status, statusError, landed, landedLooked, proveTx, adoptedTx, onChanged }: Props) {
  const { wtx, hash, origin } = resolved;
  const s = status;
  const deployed = !!DESK_ADDRESS && !!REACTIVE_ADDRESS;
  const job = s?.job ?? null;
  const scheduled = job?.status === 2;
  const closed = job?.status === 3;
  const rescueAllowed = !!s && deployed && s.proven && !s.finalized && s.inScope && !scheduled && !closed;
  const now = Math.floor(Date.now() / 1000);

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
      headline = us ? "Finished by Spacefill" : "Landed";
      sub = us
        ? "Nobody had to come back for it. The funds were paid out to the recipient by the bridge."
        : "The funds were paid out to the recipient by the bridge.";
      tone = "ok";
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
      sub = scheduled ? "Spacefill has it scheduled and will finish it as soon as the bridge allows." : "Nothing to do right now.";
    } else if (s.ready === true) {
      if (scheduled) {
        headline = "Ready, Spacefill is finishing it";
        sub = "It usually lands within a few minutes. This page updates by itself.";
      } else if (rescueAllowed) {
        headline = "Ready, and nobody has finished it";
        sub = "Rescue it and Spacefill finishes it for the owner.";
        tone = "act";
      } else {
        headline = "Ready to finish";
        sub = deployed ? "Spacefill will pick it up." : "Spacefill is not deployed yet, so it cannot be rescued here.";
      }
    } else {
      headline = "Proven";
      sub = "Could not check the safety window just now. Trying again shortly.";
    }
  }

  return (
    <section aria-labelledby="journey-h" className="journey">
      <div className={`summary ${tone}`} role="status" aria-live="polite">
        <h2 id="journey-h">{headline}</h2>
        <p>{sub}</p>
        {s && rescueAllowed && <Rescue resolved={resolved} onChanged={onChanged} />}
        {s && !s.proven && (
          <p className="actions">
            <a className="btn primary" href={BRIDGE_DOCS} target="_blank" rel="noreferrer">
              Open the Base bridge to prove it
            </a>
          </p>
        )}
      </div>

      <ol className="steps">
        <Step state="done" title="Started on Base">
          <p>
            {meaning ? <Meaningful m={meaning} wtx={wtx} /> : "Reading what this withdrawal does..."}
          </p>
          <p className="muted">
            {origin.kind === "l2" ? (
              <>
                Base Sepolia block {origin.block.toString()}, {fmtTime(origin.time)}.{" "}
                <Ext href={txUrl("baseSepolia", origin.txHash)}>View on Base</Ext>
              </>
            ) : (
              "Opened from the prove transaction, so the original Base transaction is not shown."
            )}
          </p>
          <p className="muted">
            Withdrawal ID <code title={hash}>{short(hash, 10, 8)}</code>
          </p>
        </Step>

        <ProvenStep s={s} proveTx={proveTx} now={now} />
        <WindowStep s={s} now={now} />

        <Step state={stepSpacefill(s, deployed)} title="Spacefill" ours>
          {!deployed && <p>Spacefill is not deployed yet, so nothing is tracking this withdrawal.</p>}
          {s && !s.inScope && (
            <p>
              Spacefill skips this one. It only finishes standard bridge messages (up to 768 bytes) and plain ETH of at
              least 0.001 ETH sent to ordinary wallets. Finishing other kinds at the wrong moment can lose them, and tiny
              amounts would cost more to finish than they are worth.
            </p>
          )}
          {deployed && s?.inScope && <SpacefillText s={s} />}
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
                  {landed.success ? "Paid out to the recipient." : "Finished, but the bridge message is waiting to be replayed."}{" "}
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
          Read live from Ethereum Sepolia at {fmtTime(s.checkedAt)}.{s.finalized ? "" : " Checking again every 15 seconds."}
        </p>
      )}
    </section>
  );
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
  return (
    <>
      A bridge message to the Base bridge on Ethereum, carrying {formatEther(wtx.value)} ETH. Its contents could not be read.
    </>
  );
}

function ProvenStep({ s, proveTx, now }: { s: Status | null; proveTx: Hex | null; now: number }) {
  if (!s) return <Step state="todo" title="Proven on Ethereum"><p className="muted">Checking...</p></Step>;
  if (!s.proven) {
    return (
      <Step state="warn" title="Not proven yet">
        <p>Proving is the one step you still do yourself.</p>
        <p className="muted">
          Use the official Base bridge to prove it. <Ext href={BRIDGE_DOCS}>Open the bridge</Ext>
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
        {s.proofCount} proof{s.proofCount === 1 ? "" : "s"} on record.{" "}
        {proveTx && <Ext href={txUrl("sepolia", proveTx)}>View the prove transaction</Ext>}
      </p>
    </Step>
  );
}

function WindowStep({ s, now }: { s: Status | null; now: number }) {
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
      <Step state="done" title="Ready to finish">
        <p>The bridge confirms this withdrawal can be finished now.</p>
      </Step>
    );
  }
  const created = s.game?.createdAt;
  const est = created ? created + GAME_SETTLE_SECONDS : null;
  return (
    <Step state={s.checkError ? "warn" : "current"} title="Not ready yet">
      {s.checkError ? (
        <p>Could not check the bridge just now. Trying again shortly.</p>
      ) : (
        <>
          <p>The bridge is still waiting for the checkpoint behind this proof to settle.</p>
          {est && (
            <p>
              Estimated ready {fmtTime(est)}
              {est > now ? ` (in about ${fmtDuration(est - now)})` : ", which has passed. The bridge has not confirmed yet"}.
            </p>
          )}
          <p className="muted">This is an estimate. Base Sepolia checkpoints currently settle about 5 days after they are posted.</p>
        </>
      )}
    </Step>
  );
}

function stepSpacefill(s: Status | null, deployed: boolean): StepState {
  if (!s || !deployed) return "todo";
  if (s.finalized) return "done";
  if (!s.inScope) return "warn";
  if (s.job?.status === 2) return "current";
  if (s.job?.status === 3) return "warn";
  return "todo";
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
    return (
      <p>
        Scheduled for {fmtTime(j.readyAt)}.{j.attempts > 0 ? ` Attempts so far: ${j.attempts}.` : " No attempts yet."}
      </p>
    );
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
      const tx = await adopt(resolved.wtx);
      if (!alive.current) return;
      setSt({ k: "sent", tx });
      await eth.waitForTransactionReceipt({ hash: tx });
      if (!alive.current) return;
      setSt({ k: "adopted", tx });
      onChanged();
    } catch (e) {
      const we = e instanceof WalletError ? e : new WalletError("Something went wrong while waiting for the transaction. Check the explorer, then try again.");
      if (alive.current) setSt({ k: "error", msg: we.message, cancelled: we.cancelled });
    }
  }

  if (st.k === "adopted") {
    return (
      <div className="rescue" role="status">
        <p>
          <strong>Spacefill picked it up.</strong> It usually lands within a few minutes once ready.{" "}
          <Ext href={txUrl("sepolia", st.tx)}>View your transaction</Ext>
        </p>
      </div>
    );
  }
  const busy = st.k === "wallet" || st.k === "sent";
  return (
    <div className="rescue">
      {st.k === "idle" && (
        <p className="muted">Your wallet will ask you to send one small Sepolia transaction. Spacefill pays to finish the withdrawal.</p>
      )}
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
