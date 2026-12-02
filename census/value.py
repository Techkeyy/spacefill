import json, sys, urllib.request, time
from concurrent.futures import ThreadPoolExecutor

RPC = sys.argv[1]
PORTAL = sys.argv[2]
stuck = json.load(open(sys.argv[3]))
PROVE_SEL = "4870496f"
CHECK_SEL = "71c1566e"  # checkWithdrawal(bytes32,address)
L2_BRIDGE = "0x4200000000000000000000000000000000000010"
FINALIZE_BRIDGE_ETH = "1635f5fd"  # finalizeBridgeETH(address,address,uint256,bytes)
FINALIZE_BRIDGE_ERC20 = "0166a07a"  # finalizeBridgeERC20(address,address,address,address,uint256,bytes)

def rpc(method, params):
    for a in range(6):
        try:
            req = urllib.request.Request(RPC, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                         headers={"Content-Type": "application/json", "User-Agent": "curl/8"})
            r = json.load(urllib.request.urlopen(req, timeout=40))
            return r
        except Exception as e:
            time.sleep(1 + a)
    return {"error": "net"}

def word(hexs, i):
    return hexs[i * 64:(i + 1) * 64]

def one(item):
    h, (blk, frm, to, txh) = item
    tx = rpc("eth_getTransactionByHash", [txh]).get("result") or {}
    inp = (tx.get("input") or "")[2:]
    out = {"hash": h, "block": blk, "from": frm, "to": to, "prover": tx.get("from"), "eth": None, "kind": "?", "finalizable": None}
    if inp.startswith(PROVE_SEL):
        body = inp[8:]
        off = int(word(body, 0), 16) // 32  # offset of tuple
        t = body[off * 64:]
        nonce, sender, target, value, gas = (int(word(t, 0), 16), "0x" + word(t, 1)[24:], "0x" + word(t, 2)[24:], int(word(t, 3), 16), int(word(t, 4), 16))
        doff = int(word(t, 5), 16) // 32
        dlen = int(word(t, doff), 16)
        data = t[(doff + 1) * 64:(doff + 1) * 64 + dlen * 2]
        out["eth"] = value / 1e18
        out["kind"] = "eth" if value > 0 else "msg"
        # ERC20 withdrawals: L1StandardBridge.finalizeBridgeERC20 inside relayMessage payload
        if FINALIZE_BRIDGE_ERC20 in data:
            i = data.index(FINALIZE_BRIDGE_ERC20) + 8
            out["kind"] = "erc20"
            out["l1token"] = "0x" + data[i:i + 64][24:]
            out["amount_raw"] = int(data[i + 4 * 64:i + 5 * 64], 16)
    if out["prover"]:
        calldata = "0x" + CHECK_SEL + h[2:] + out["prover"][2:].rjust(64, "0")
        r = rpc("eth_call", [{"to": PORTAL, "data": calldata}, "latest"])
        out["finalizable"] = "error" not in r
        if "error" in r:
            out["why"] = str(r["error"].get("message") if isinstance(r["error"], dict) else r["error"])[:80]
    return out

with ThreadPoolExecutor(4) as ex:
    res = list(ex.map(one, stuck.items()))
json.dump(res, open(sys.argv[4], "w"), indent=1)
fin = [r for r in res if r["finalizable"]]
print("total", len(res), "finalizable_now", len(fin))
print("eth_all", round(sum(r["eth"] or 0 for r in res), 4), "eth_finalizable", round(sum(r["eth"] or 0 for r in fin), 4))
from collections import Counter
print("kinds", Counter(r["kind"] for r in res), "kinds_fin", Counter(r["kind"] for r in fin))
print("why", Counter(r.get("why") for r in res if not r["finalizable"]).most_common(6))
tok = Counter()
for r in fin:
    if r["kind"] == "erc20":
        tok[r["l1token"]] += r["amount_raw"]
print("erc20_fin", tok.most_common(8))
