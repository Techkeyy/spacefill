import { useCallback, useEffect, useState } from "react";
import { formatEther, parseEther, type Hex } from "viem";
import { eth } from "./chain";
import { DESK_ADDRESS, POLL_MS } from "./config";
import { readPool, type Pool } from "./desk";
import { addrUrl, short, txUrl } from "./util";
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
    <section aria-labelledby="pool-h" className="block">
      <h2 id="pool-h">Gas pool</h2>
      <p className="lede">Pays the gas for finishing withdrawals. Anyone can top it up.</p>
      {!DESK_ADDRESS ? (
        <NotDeployed what="The pool balance" />
      ) : err && !pool ? (
        <p className="error">Could not read the pool right now.</p>
      ) : !pool ? (
        <p className="muted">Reading the pool...</p>
      ) : (
        <>
          <p className="big num">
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
