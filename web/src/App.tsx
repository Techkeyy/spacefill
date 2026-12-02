import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Hex } from "viem";
import Journey from "./Journey";
import { PoolPanel } from "./Panels";
import { FeedPanel, Footer, HowItWorks, Limits, ProofLedger, Rail, StuckPanel } from "./Sections";
import { useDesk, useStuck } from "./data";
import { DESK_ADDRESS, POLL_MS, REACTIVE_ADDRESS } from "./config";
import { isHash } from "./util";
import { describe, findAdopted, findLanded, findProveTx, readStatus, resolveInput, UserError, type Landed, type Meaning, type Resolved, type Status } from "./withdrawal";

const readParam = () => new URLSearchParams(window.location.search).get("w")?.trim() ?? "";

function useQueryParam() {
  const [w, setW] = useState(readParam);
  useEffect(() => {
    const on = () => setW(readParam());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  const go = useCallback((next: string) => {
    const url = next ? `?w=${next}` : window.location.pathname;
    window.history.pushState({}, "", url);
    setW(next);
  }, []);
  return [w, go] as const;
}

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
      const s = await readStatus(r.wtx, r.hash);
      if (resolvedRef.current !== r) return;
      setStatus(s);
      setStatusError(null);
      if (linksFor.current !== r.hash) {
        linksFor.current = r.hash;
        if (r.origin.kind === "prove") setProveTx(r.origin.txHash);
        else if (s.provenAt) findProveTx(r.hash, s.provenAt).then((t) => resolvedRef.current === r && setProveTx(t)).catch(() => undefined);
        findAdopted(r.hash).then((t) => resolvedRef.current === r && setAdoptedTx(t)).catch(() => undefined);
      }
      if (s.finalized && !finalizedRef.current) {
        finalizedRef.current = true;
        findLanded(r.hash, s.provenAt)
          .then((l) => resolvedRef.current === r && setLanded(l))
          .catch(() => undefined)
          .finally(() => resolvedRef.current === r && setLandedLooked(true));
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
        describe(r.wtx).then((m) => !off && setMeaning(m));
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

  // Poll until it lands.
  useEffect(() => {
    if (load.k !== "ready" || status?.finalized) return;
    const t = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(t);
  }, [load.k, status?.finalized, refresh]);

  return { load, meaning, status, statusError, landed, landedLooked, proveTx, adoptedTx, refresh };
}

export default function App() {
  const [w, go] = useQueryParam();
  const [text, setText] = useState(w);
  useEffect(() => setText(w), [w]);
  const wd = useWithdrawal(w);
  const desk = useDesk();
  const stuck = useStuck();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(text.trim());
  };

  const deployed = !!DESK_ADDRESS && !!REACTIVE_ADDRESS;
  const showing = wd.load.k === "ready" || wd.load.k === "resolving";

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <div className="wrap">
          <a className="brand" href="/" onClick={(e) => { e.preventDefault(); go(""); setText(""); }}>
            <span className="mark" aria-hidden="true" />
            Spacefill
          </a>
          <span className="net">Testnet: Base Sepolia to Ethereum Sepolia</span>
          <a className="gh" href="https://github.com/Techkeyy/spacefill" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
      </header>

      <main id="main" className="wrap">
        <section className="hero" aria-labelledby="h1">
          <div className="hero-copy">
            <h1 id="h1">Spacefill finishes the last step of your Base withdrawal.</h1>
            <p className="lede">
              Withdrawals from Base need a final step that people forget, so the funds sit in the bridge. Spacefill finishes it for you, paid
              straight from the bridge to the owner.
            </p>

            {!deployed && (
              <p className="notice" role="status">
                Spacefill is not deployed yet. You can already look up any withdrawal and read its true status. Rescue, the gas pool and recent
                activity switch on after deploy.
              </p>
            )}

            <form className="finder" onSubmit={submit}>
              <label htmlFor="w">Paste a withdrawal</label>
              <div className="row">
                <input
                  id="w"
                  name="w"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="0x... transaction hash"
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
                The Base Sepolia withdrawal or the Sepolia prove transaction both work. The link is shareable, so you can send it to the person
                who is waiting.
              </p>
            </form>
          </div>
          <ProofLedger desk={desk} stuck={stuck} />
        </section>

        {wd.load.k === "error" && (
          <p className="error box" role="alert">
            {wd.load.msg}
          </p>
        )}
        {wd.load.k === "resolving" && (
          <p className="muted box" role="status">
            Reading the transaction from Base Sepolia and Ethereum Sepolia...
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
            onChanged={wd.refresh}
          />
        )}

        {!showing && <Rail />}

        <StuckPanel stuck={stuck} />
        <FeedPanel desk={desk} />
        <HowItWorks />
        <div className="grid">
          <PoolPanel />
          <Limits />
        </div>
      </main>
      <Footer />
    </>
  );
}
