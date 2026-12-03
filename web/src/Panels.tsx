import { useCallback, useEffect, useState } from "react";
import { formatEther, parseEther, type Hex } from "viem";
import { eth } from "./chain";
import { POLL_MS, type ChainCfg } from "./config";
import { readPool, type Pool } from "./desk";
import { ChainBadge, Ext } from "./ui";
import { addrUrl, short, txUrl } from "./util";
import { topUp, WalletError } from "./wallet";

/** The sponsor pool of one Desk: balance, debt and a top up. */
export function PoolPanel({ cfg }: { cfg: ChainCfg }) {
  const [pool, setPool] = useState<Pool | null>(null);
  const [err, setErr] = useState(false);
  const [amount, setAmount] = useState("0.01");
  const [st, setSt] = useState<{ k: "idle" | "wallet" | "sent" | "done" | "error"; msg?: string; tx?: Hex }>({ k: "idle" });

  const load = useCallback(async () => {
    try {
      setPool(await readPool(cfg));
      setErr(false);
    } catch {
      setErr(true);
    }
  }, [cfg]);

  useEffect(() => {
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
      const tx = await topUp(cfg, wei);
      setSt({ k: "sent", tx });
      await eth.waitForTransactionReceipt({ hash: tx });
      setSt({ k: "done", tx });
      void load();
    } catch (e) {
      setSt({ k: "error", msg: e instanceof WalletError ? e.message : "The top up did not go through. Nothing was sent." });
    }
  }

  const id = `amt-${cfg.key}`;
  return (
    <section aria-labelledby={`pool-${cfg.key}`} className="pool">
      <div className="pool-head">
        <h3 id={`pool-${cfg.key}`}>Gas pool</h3>
        <ChainBadge chain={cfg} />
      </div>
      {err && !pool ? (
        <p className="error">Could not read the pool right now.</p>
      ) : !pool ? (
        <p className="muted">Reading the pool...</p>
      ) : (
        <>
          <p className="big num">
            {Number(formatEther(pool.balance)).toLocaleString(undefined, { maximumFractionDigits: 4 })} <span>ETH</span>
          </p>
          <p className="muted">
            Debt to the callback proxy: <span className="num">{Number(formatEther(pool.debt)).toLocaleString(undefined, { maximumFractionDigits: 6 })}</span> ETH
          </p>
          {pool.debt > 0n && (
            <p className="warn" role="status">
              Paused: the pool ran dry. Jobs wait and resume after a top-up.
            </p>
          )}
        </>
      )}
      <p className="muted">
        Desk <Ext href={addrUrl("sepolia", cfg.desk)}><code>{short(cfg.desk)}</code></Ext>. Pays the gas for finishing withdrawals. Anyone can top it up.
      </p>
      <div className="topup">
        <label htmlFor={id}>Top up (Sepolia ETH)</label>
        <div className="row">
          <input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!wei} />
          <button className="btn" onClick={go} disabled={!wei || st.k === "wallet" || st.k === "sent"}>
            {st.k === "wallet" ? "Confirm in wallet" : st.k === "sent" ? "Confirming..." : "Top up"}
          </button>
        </div>
        {!wei && <p className="error">Enter an amount above zero, like 0.01.</p>}
        {st.k === "done" && st.tx && (
          <p role="status">
            Added to the pool. <Ext href={txUrl("sepolia", st.tx)}>View transaction</Ext>
          </p>
        )}
        {st.k === "error" && <p role="alert" className="error">{st.msg}</p>}
      </div>
    </section>
  );
}
