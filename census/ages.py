"""Ages of stuck withdrawals from a stuck.py output, using real block timestamps.
Usage: python census/ages.py <rpc> census/base_main.json [snapshot_unix_time]
"""
import json, sys, subprocess, time
rpc, path = sys.argv[1], sys.argv[2]
snap = int(sys.argv[3]) if len(sys.argv) > 3 else int(time.time())
blocks = sorted(v[0] for v in json.load(open(path)).values())
def ts(n):
    return int(subprocess.run(["cast", "block", str(n), "-f", "timestamp", "--rpc-url", rpc], capture_output=True, text=True).stdout.strip())
med, old = blocks[len(blocks) // 2], blocks[0]
print(f"stuck: {len(blocks)}  median age: {(snap - ts(med)) / 86400:.1f} days  oldest: {(snap - ts(old)) / 86400:.1f} days")
