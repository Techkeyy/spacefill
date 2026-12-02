import json, sys, urllib.request, time
from concurrent.futures import ThreadPoolExecutor

RPCS = sys.argv[1].split(",")
PORTAL = sys.argv[2]
DAYS = int(sys.argv[3])
BLOCK_SECS = 12
PROVEN = "0x67a6208cfcc0801d50f6cbe764733f4fddf66ac0b04442061a8a8c0cb6b63f62"
FINAL = "0xdb5c7652857aa163daadd670e116628fb42e869d8ac4251ef8971d9e5727df1b"
CHUNK = int(sys.argv[4]) if len(sys.argv) > 4 else 5000

def rpc(method, params, i=0):
    for attempt in range(6):
        url = RPCS[(i + attempt) % len(RPCS)]
        try:
            req = urllib.request.Request(url, data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                         headers={"Content-Type": "application/json", "User-Agent": "curl/8"})
            r = json.load(urllib.request.urlopen(req, timeout=40))
            if "error" in r:
                raise RuntimeError(r["error"])
            return r["result"]
        except Exception as e:
            err = e
            time.sleep(1 + attempt)
    raise err

head = int(rpc("eth_blockNumber", []), 16)
start = head - DAYS * 86400 // BLOCK_SECS
ranges = [(b, min(b + CHUNK - 1, head)) for b in range(start, head + 1, CHUNK)]

def fetch(idx_rng):
    idx, (a, b) = idx_rng
    return rpc("eth_getLogs", [{"address": PORTAL, "fromBlock": hex(a), "toBlock": hex(b), "topics": [[PROVEN, FINAL]]}], idx)

logs = []
with ThreadPoolExecutor(6) as ex:
    for res in ex.map(fetch, enumerate(ranges)):
        logs += res

proven, final = {}, set()
for l in logs:
    h = l["topics"][1]
    if l["topics"][0] == PROVEN:
        proven.setdefault(h, (int(l["blockNumber"], 16), "0x" + l["topics"][2][26:], "0x" + l["topics"][3][26:], l["transactionHash"]))
    else:
        final.add(h)

ts_head = head
stuck = {h: v for h, v in proven.items() if h not in final}
old = {h: v for h, v in stuck.items() if (head - v[0]) * BLOCK_SECS > 3 * 86400}
print(json.dumps({"head": head, "days": DAYS, "proven": len(proven), "finalized_in_window": len(final),
                  "proven_not_finalized": len(stuck), "proven_not_finalized_older_3d": len(old)}))
with open(sys.argv[5] if len(sys.argv) > 5 else "stuck.json", "w") as f:
    json.dump({h: v for h, v in old.items()}, f)
