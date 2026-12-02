// Scans the Base Sepolia portal on Sepolia for withdrawals that were proven but never finalized.
// Usage: node scripts/stuck.mjs [days=14]
// Writes public/stuck.json. Uses public RPCs only, no keys.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const PORTAL = "0x49f53e41452C74589E85cA1677426Ba426459e85";
const PROVEN = "0x67a6208cfcc0801d50f6cbe764733f4fddf66ac0b04442061a8a8c0cb6b63f62"; // WithdrawalProven
const FINALIZED = "0xdb5c7652857aa163daadd670e116628fb42e869d8ac4251ef8971d9e5727df1b"; // WithdrawalFinalized
const RPCS = ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"];
const DAYS = Number(process.argv[2] ?? 14);
const CHUNK = 5000;
const BLOCK_SECONDS = 12;

async function rpc(method, params) {
  let last;
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = RPCS[attempt % RPCS.length];
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: AbortSignal.timeout(30_000),
      });
      const j = await r.json();
      if (j.error) throw new Error(JSON.stringify(j.error));
      return j.result;
    } catch (e) {
      last = e;
      await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
    }
  }
  throw last;
}

const head = parseInt(await rpc("eth_blockNumber", []), 16);
const start = head - Math.floor((DAYS * 86400) / BLOCK_SECONDS);
const ranges = [];
for (let from = start; from <= head; from += CHUNK) ranges.push([from, Math.min(from + CHUNK - 1, head)]);

const logs = [];
for (let i = 0; i < ranges.length; i += 4) {
  const batch = await Promise.all(
    ranges.slice(i, i + 4).map(([a, b]) =>
      rpc("eth_getLogs", [{ address: PORTAL, fromBlock: "0x" + a.toString(16), toBlock: "0x" + b.toString(16), topics: [[PROVEN, FINALIZED]] }]),
    ),
  );
  logs.push(...batch.flat());
}

const proven = new Map();
const finalized = new Set();
for (const l of logs) {
  const hash = l.topics[1];
  if (l.topics[0] === PROVEN) {
    if (!proven.has(hash)) proven.set(hash, { proveTx: l.transactionHash, block: parseInt(l.blockNumber, 16) });
  } else finalized.add(hash);
}

const open = [...proven].filter(([h]) => !finalized.has(h));
const blockTimes = new Map();
for (const [, v] of open) {
  if (!blockTimes.has(v.block)) {
    const b = await rpc("eth_getBlockByNumber", ["0x" + v.block.toString(16), false]);
    blockTimes.set(v.block, parseInt(b.timestamp, 16));
  }
}

const entries = open
  .map(([hash, v]) => ({ hash, proveTx: v.proveTx, provedAt: blockTimes.get(v.block) }))
  .sort((a, b) => a.provedAt - b.provedAt);

const out = { generatedAt: Math.floor(Date.now() / 1000), days: DAYS, entries };
const file = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "stuck.json");
writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
console.log(`scanned ${logs.length} logs over ${DAYS} days: ${proven.size} proven, ${finalized.size} finalized, ${entries.length} stuck -> ${file}`);
