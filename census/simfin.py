import json, sys, subprocess
from collections import Counter

RPC, PORTAL, VAL, BASE = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
SIG_PROVE = "proveWithdrawalTransaction((uint256,address,address,uint256,uint256,bytes),uint256,(bytes32,bytes32,bytes32,bytes32),bytes[])"
SIG_FIN = "finalizeWithdrawalTransactionExternalProof((uint256,address,address,uint256,uint256,bytes),address)"
base = json.load(open(BASE))
rows = [r for r in json.load(open(VAL)) if r["finalizable"]]

def sh(*a):
    p = subprocess.run(list(a), capture_output=True, text=True, timeout=60)
    return p.returncode, (p.stdout + p.stderr).strip()

out = []
for r in rows:
    txh = base[r["hash"]][3]
    rc, inp = sh("cast", "tx", txh, "input", "--rpc-url", RPC)
    rc, dec = sh("cast", "calldata-decode", SIG_PROVE, inp)
    if rc != 0:
        out.append((r, "undecodable")); continue
    t = dec.splitlines()[0]
    # strip cast's scientific annotations like " [1e18]"
    import re
    t = re.sub(r" \[[^\]]*\]", "", t)
    rc, res = sh("cast", "call", PORTAL, SIG_FIN, t, r["prover"], "--from", "0x000000000000000000000000000000000000dEaD", "--rpc-url", RPC)
    status = "OK" if rc == 0 else ("revert " + res.split("data:")[-1].strip()[:14] if "data:" in res else "err " + res[-60:])
    gas = None
    if rc == 0:
        rc2, g = sh("cast", "estimate", PORTAL, SIG_FIN, t, r["prover"], "--from", "0x000000000000000000000000000000000000dEaD", "--rpc-url", RPC)
        gas = g.split()[0] if rc2 == 0 else None
    out.append((r, status, gas))
    print(round(r["eth"] or 0, 4), r["kind"], status, gas, flush=True)

ok = [o for o in out if len(o) > 1 and o[1] == "OK"]
print("finalizable_by_check", len(rows), "finalize_sim_ok", len(ok), "eth_ok", round(sum(o[0]["eth"] or 0 for o in ok), 4))
print(Counter(o[1] for o in out))
