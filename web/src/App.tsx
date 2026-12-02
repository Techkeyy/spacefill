import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { Hex } from "viem";
import Journey from "./Journey";
import { FeedPanel, PoolPanel, StuckPanel } from "./Panels";
import { DESK_ADDRESS, POLL_MS, REACTIVE_ADDRESS } from "./config";
import { isHash } from "./util";
import { describe, findLanded, readStatus, resolveInput, UserError, type Landed, type Meaning, type Resolved, type Status } from "./withdrawal";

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

  return { load, meaning, status, statusError, landed, landedLooked, refresh };
}

export default function App() {
  const [w, go] = useQueryParam();
  const [text, setText] = useState(w);
  useEffect(() => setText(w), [w]);
  const wd = useWithdrawal(w);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    go(text.trim());
  };

  const deployed = !!DESK_ADDRESS && !!REACTIVE_ADDRESS;

  return (
    <>
      <header className="top">
        <div className="wrap">
          <a className="brand" href="/" onClick={(e) => { e.preventDefault(); go(""); setText(""); }}>
            Spacefill
          </a>
          <span className="net">Testnet: Base Sepolia to Ethereum Sepolia</span>
        </div>
      </header>

      <main className="wrap">
        <section className="intro" aria-labelledby="h1">
          <h1 id="h1">Spacefill finishes forgotten Base withdrawals for you.</h1>
          <p className="lede">
            Reactive Network watches the bridge and finishes the last step when it is ready. No signup, no server. Funds go
            straight from the bridge to the owner.
          </p>
        </section>

        {!deployed && (
          <p className="notice" role="status">
            Spacefill is not deployed yet. You can already look up any withdrawal and read its true status. Rescue, the
            sponsor pool and recent activity switch on after deploy.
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
              placeholder="0x... (Base Sepolia withdrawal transaction, or the Sepolia prove transaction)"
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
            Either transaction hash works. The link is shareable, so you can send it to the person who is waiting.
          </p>
        </form>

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
            onChanged={wd.refresh}
          />
        )}

        {wd.load.k !== "ready" && wd.load.k !== "resolving" && (
          <section className="how" aria-labelledby="how-h">
            <h2 id="how-h">How a withdrawal gets stuck</h2>
            <ol>
              <li>You start a withdrawal on Base.</li>
              <li>You prove it on Ethereum. This step stays yours.</li>
              <li>You wait for the bridge safety window.</li>
              <li>Someone has to press finish. People forget, and the funds sit in the bridge. Spacefill presses it.</li>
            </ol>
          </section>
        )}

        <div className="grid">
          <StuckPanel />
          <PoolPanel />
          <FeedPanel />
        </div>

        <section className="limits" aria-labelledby="no-h">
          <h2 id="no-h">What it does not do</h2>
          <ul>
            <li>It does not prove withdrawals. Proving stays with you, on the official bridge.</li>
            <li>It skips kinds it cannot finish safely. Only standard bridge messages up to 1 KB, and plain ETH of at least 0.001 ETH to ordinary wallets, are finished automatically.</li>
            <li>It is a testnet product for now. Nothing here touches real money.</li>
          </ul>
        </section>
      </main>
    </>
  );
}
