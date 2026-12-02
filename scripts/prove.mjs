// Prove Base Sepolia withdrawals on Sepolia (OP-stack prove step). Run: node scripts/prove.mjs
// Needs PRIVATE_KEY in env or ../.env. Never prints the key.
import fs from 'node:fs';
import { createPublicClient, createWalletClient, http, fallback, parseAbi, keccak256, encodeAbiParameters, concat, pad, toHex, parseAbiParameters } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia, baseSepolia } from 'viem/chains';
import { getWithdrawals } from 'viem/op-stack';

if (!process.env.PRIVATE_KEY) {
  const envPath = new URL('../.env', import.meta.url);
  for (const l of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = l.match(/^\s*PRIVATE_KEY\s*=\s*(.*)$/);
    if (m) process.env.PRIVATE_KEY = m[1].trim().replace(/^["']|["']$/g, '');
  }
}
let pk = process.env.PRIVATE_KEY;
if (!pk.startsWith('0x')) pk = '0x' + pk;
const account = privateKeyToAccount(pk);

const l1 = createPublicClient({ chain: sepolia, transport: fallback([http('https://sepolia.gateway.tenderly.co'), http('https://ethereum-sepolia-rpc.publicnode.com')]) });
const l2 = createPublicClient({ chain: baseSepolia, transport: fallback([http('https://sepolia.base.org', { timeout: 90000, retryCount: 5 }), http('https://base-sepolia-rpc.publicnode.com')], { rank: false }) });
const wallet = createWalletClient({ account, chain: sepolia, transport: http('https://ethereum-sepolia-rpc.publicnode.com') });

const PORTAL = '0x49f53e41452C74589E85cA1677426Ba426459e85';
const FACTORY = '0xd6E6dBf4F7EA0ac412fD8b65ED297e64BB7a06E1';
const MP = '0x4200000000000000000000000000000000000016';
const TXS = [
  '0xa9219057611d904b285cd975f9b354eeaabdad57e5de14a2461a1bb5f421e88d',
  '0x4dc8579caf205d66d382e9d944d00ffcb3d133bd1cc893b2989fab407b62949c',
];
const portalAbi = parseAbi([
  'function respectedGameType() view returns (uint32)',
  'function numProofSubmitters(bytes32) view returns (uint256)',
  'function proveWithdrawalTransaction((uint256 nonce,address sender,address target,uint256 value,uint256 gasLimit,bytes data) _tx,uint256 _disputeGameIndex,(bytes32 version,bytes32 stateRoot,bytes32 messagePasserStorageRoot,bytes32 latestBlockhash) _outputRootProof,bytes[] _withdrawalProof)',
]);
const factoryAbi = parseAbi([
  'function gameCount() view returns (uint256)',
  'function gameAtIndex(uint256) view returns (uint32 gameType,uint64 timestamp,address proxy)',
]);
const gameAbi = parseAbi(['function l2SequenceNumber() view returns (uint256)', 'function rootClaim() view returns (bytes32)']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const items = [];
for (const hash of TXS) {
  const receipt = await l2.getTransactionReceipt({ hash });
  const [w] = getWithdrawals(receipt);
  items.push({ hash, block: receipt.blockNumber, w });
  console.log('withdrawal', w.withdrawalHash, 'L2 block', receipt.blockNumber);
}
const needBlock = items.reduce((m, i) => (i.block > m ? i.block : m), 0n);
const rtype = await l1.readContract({ address: PORTAL, abi: portalAbi, functionName: 'respectedGameType' });

async function findGame() {
  const count = await l1.readContract({ address: FACTORY, abi: factoryAbi, functionName: 'gameCount' });
  for (let i = count - 1n; i >= 0n && i > count - 400n; i--) {
    const [gameType, timestamp, proxy] = await l1.readContract({ address: FACTORY, abi: factoryAbi, functionName: 'gameAtIndex', args: [i] });
    if (gameType !== rtype) continue;
    const l2bn = await l1.readContract({ address: proxy, abi: gameAbi, functionName: 'l2SequenceNumber' });
    if (l2bn >= needBlock) {
      const rootClaim = await l1.readContract({ address: proxy, abi: gameAbi, functionName: 'rootClaim' });
      return { index: i, proxy, timestamp, l2bn, rootClaim };
    }
    console.log('latest game', i.toString(), 'covers L2 block', l2bn.toString(), 'need', needBlock.toString());
    return null; // latest game of respected type doesn't cover yet
  }
  return null;
}

let game = null;
for (let t = 0; t <= 45; t++) {
  game = await findGame();
  if (game) break;
  console.log(new Date().toISOString(), 'no covering game yet; waiting 2 min');
  await sleep(120000);
}
if (!game) { console.error('timed out waiting for a covering game'); process.exit(2); }
console.log('game', game.index.toString(), game.proxy, 'l2Block', game.l2bn.toString(), 'createdAt', new Date(Number(game.timestamp) * 1000).toISOString());

const blockHex = toHex(game.l2bn);
const block = await l2.request({ method: 'eth_getBlockByNumber', params: [blockHex, false] });
const mpProof = await l2.request({ method: 'eth_getProof', params: [MP, [], blockHex] });
const outputRootProof = {
  version: pad('0x00', { size: 32 }),
  stateRoot: block.stateRoot,
  messagePasserStorageRoot: mpProof.storageHash,
  latestBlockhash: block.hash,
};
const computed = keccak256(concat([outputRootProof.version, outputRootProof.stateRoot, outputRootProof.messagePasserStorageRoot, outputRootProof.latestBlockhash]));
if (computed.toLowerCase() !== game.rootClaim.toLowerCase()) { console.error('output root mismatch', computed, game.rootClaim); process.exit(3); }
console.log('output root matches rootClaim', computed);

const results = [];
for (const it of items) {
  const { w } = it;
  const before = await l1.readContract({ address: PORTAL, abi: portalAbi, functionName: 'numProofSubmitters', args: [w.withdrawalHash] });
  if (before > 0n) { console.log('already proven', w.withdrawalHash); results.push({ hash: w.withdrawalHash, already: true, n: before }); continue; }
  const slot = keccak256(encodeAbiParameters(parseAbiParameters('bytes32, uint256'), [w.withdrawalHash, 0n]));
  const sp = await l2.request({ method: 'eth_getProof', params: [MP, [slot], blockHex] });
  if (sp.storageProof[0].value !== '0x1') { console.error('storage slot not set', w.withdrawalHash, sp.storageProof[0].value); process.exit(4); }
  const tx = { nonce: w.nonce, sender: w.sender, target: w.target, value: w.value, gasLimit: w.gasLimit, data: w.data };
  const args = [tx, game.index, outputRootProof, sp.storageProof[0].proof];
  await l1.simulateContract({ account, address: PORTAL, abi: portalAbi, functionName: 'proveWithdrawalTransaction', args });
  const txHash = await wallet.writeContract({ address: PORTAL, abi: portalAbi, functionName: 'proveWithdrawalTransaction', args });
  console.log('prove tx', txHash);
  const rc = await l1.waitForTransactionReceipt({ hash: txHash });
  const n = await l1.readContract({ address: PORTAL, abi: portalAbi, functionName: 'numProofSubmitters', args: [w.withdrawalHash] });
  console.log('status', rc.status, 'numProofSubmitters', n.toString());
  results.push({ hash: w.withdrawalHash, txHash, status: rc.status, n });
}
console.log(JSON.stringify({ game: { index: game.index.toString(), proxy: game.proxy, createdAt: Number(game.timestamp) }, results }, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2));
