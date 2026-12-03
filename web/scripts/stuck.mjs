// Scans an OP-stack portal on Sepolia for withdrawals that were proven but not finalized.
// Usage: node scripts/stuck.mjs [base|unichain|all] [days=14]
// Writes public/stuck-base.json and public/stuck-unichain.json. Uses public RPCs only, no keys.
import { writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { decodeFunctionData, formatEther, formatUnits, parseAbi } from "viem";

const CHAINS = {
  base: { portal: "0x49f53e41452C74589E85cA1677426Ba426459e85", messenger: "0xc34855f4de64f1840e5686e64278da901e261f20" },
  unichain: { portal: "0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD", messenger: "0x448a37330a60494e666f6dd60ad48d930aeba381" },
};
const NAME = process.argv[2] ?? "all";
if (NAME === "all") {
  for (const n of Object.keys(CHAINS)) execFileSync(process.execPath, [fileURLToPath(import.meta.url), n, process.argv[3] ?? "14"], { stdio: "inherit" });
  process.exit(0);
}
if (!CHAINS[NAME]) throw new Error("chain must be base, unichain or all");
const PORTAL = CHAINS[NAME].portal;
const PROVEN = "0x67a6208cfcc0801d50f6cbe764733f4fddf66ac0b04442061a8a8c0cb6b63f62"; // WithdrawalProven
const FINALIZED = "0xdb5c7652857aa163daadd670e116628fb42e869d8ac4251ef8971d9e5727df1b"; // WithdrawalFinalized
const RPCS = ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"];
const DAYS = Number(process.argv[3] ?? 14);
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

// Decode what each withdrawal is from its prove transaction calldata (the tuple is inside).
const abi = parseAbi([
  "function proveWithdrawalTransaction((uint256 nonce, address sender, address target, uint256 value, uint256 gasLimit, bytes data) _tx, uint256 _disputeGameIndex, (bytes32 version, bytes32 stateRoot, bytes32 messagePasserStorageRoot, bytes32 latestBlockhash) _outputRootProof, bytes[] _withdrawalProof)",
  "function relayMessage(uint256 _nonce, address _sender, address _target, uint256 _value, uint256 _minGasLimit, bytes _message)",
  "function finalizeBridgeETH(address _from, address _to, uint256 _amount, bytes _extraData)",
  "function finalizeBridgeERC20(address _localToken, address _remoteToken, address _from, address _to, uint256 _amount, bytes _extraData)",
]);
const MESSENGER = CHAINS[NAME].messenger;
const tokenCache = new Map();
async function tokenInfo(addr) {
  if (tokenCache.has(addr)) return tokenCache.get(addr);
  let info = null;
  try {
    const sym = await rpc("eth_call", [{ to: addr, data: "0x95d89b41" }, "latest"]);
    const dec = await rpc("eth_call", [{ to: addr, data: "0x313ce567" }, "latest"]);
    // symbol(): dynamic string (or bytes32 for old tokens)
    const hex = sym.slice(2);
    let symbol = "";
    if (hex.length >= 128) {
      const len = parseInt(hex.slice(64, 128), 16);
      symbol = Buffer.from(hex.slice(128, 128 + len * 2), "hex").toString("utf8");
    } else if (hex.length === 64) symbol = Buffer.from(hex, "hex").toString("utf8").replace(/\u0000+$/, "");
    if (symbol && /^[ -~]{1,12}$/.test(symbol)) info = { symbol, decimals: parseInt(dec, 16) };
  } catch {
    /* unknown token */
  }
  tokenCache.set(addr, info);
  return info;
}

async function describeEntry(proveTx) {
  const tx = await rpc("eth_getTransactionByHash", [proveTx]);
  const base = { prover: tx.from };
  try {
    const d = decodeFunctionData({ abi, data: tx.input });
    const w = d.args[0];
    base.sender = w.sender;
    if (w.target.toLowerCase() === MESSENGER) {
      const relay = decodeFunctionData({ abi, data: w.data });
      const inner = decodeFunctionData({ abi, data: relay.args[5] });
      if (inner.functionName === "finalizeBridgeETH") {
        const [from, to, amount] = inner.args;
        return { ...base, kind: "eth", to, from, amount: formatEther(amount), wei: amount.toString(), symbol: "ETH" };
      }
      if (inner.functionName === "finalizeBridgeERC20") {
        const [token, , from, to, amount] = inner.args;
        const ti = await tokenInfo(token);
        if (ti) return { ...base, kind: "erc20", to, from, token, amount: formatUnits(amount, ti.decimals), wei: "0", symbol: ti.symbol };
        return { ...base, kind: "bridge-message", to, from, token };
      }
      return { ...base, kind: "bridge-message", to: w.target };
    }
    return { ...base, kind: "plain", to: w.target, amount: formatEther(w.value), wei: w.value.toString(), symbol: "ETH" };
  } catch {
    return { ...base, kind: "bridge-message" };
  }
}

const entries = [];
for (const [hash, v] of open) {
  entries.push({ hash, proveTx: v.proveTx, provedAt: blockTimes.get(v.block), ...(await describeEntry(v.proveTx)) });
}
entries.sort((a, b) => a.provedAt - b.provedAt);

const out = { generatedAt: Math.floor(Date.now() / 1000), days: DAYS, entries };
const file = join(dirname(fileURLToPath(import.meta.url)), "..", "public", `stuck-${NAME}.json`);
writeFileSync(file, JSON.stringify(out, null, 1) + "\n");
console.log(`${NAME}: scanned ${logs.length} logs over ${DAYS} days: ${proven.size} proven, ${finalized.size} finalized, ${entries.length} stuck -> ${file}`);
