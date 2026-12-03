import type { Address } from "viem";

export type ChainKey = "base" | "unichain";

export type ChainCfg = {
  key: ChainKey;
  name: string; // "Base Sepolia"
  label: string; // "Base"
  l2Id: number;
  portal: Address; // OptimismPortal on Sepolia
  l1Messenger: Address; // L1CrossDomainMessenger on Sepolia
  desk: Address;
  reactive: Address; // on Lasna
  deskDeployBlock: bigint;
  l2Rpcs: string[];
  explorer: string; // the L2 explorer
  bridgeUrl: string; // where a person proves a withdrawal
  stuckFile: string;
};

// Shared facts. Sepolia is the L1 for both chains.
export const CALLBACK_PROXY: Address = "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4";
export const L2_MESSAGE_PASSER: Address = "0x4200000000000000000000000000000000000016";
export const L2_MESSENGER: Address = "0x4200000000000000000000000000000000000007";

export const SEPOLIA_ID = 11155111;
export const LASNA_ID = 5318007;

export const CHAINS: Record<ChainKey, ChainCfg> = {
  base: {
    key: "base",
    name: "Base Sepolia",
    label: "Base",
    l2Id: 84532,
    portal: "0x49f53e41452C74589E85cA1677426Ba426459e85",
    l1Messenger: "0xC34855F4De64F1840e5686e64278da901e261f20",
    desk: "0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB",
    reactive: "0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F",
    deskDeployBlock: 12259036n,
    l2Rpcs: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"],
    explorer: "https://sepolia.basescan.org",
    bridgeUrl: "https://superbridge.app/base-sepolia",
    stuckFile: "/stuck-base.json",
  },
  unichain: {
    key: "unichain",
    name: "Unichain Sepolia",
    label: "Unichain",
    l2Id: 1301,
    portal: "0x0d83dab629f0e0F9d36c0Cbc89B69a489f0751bD",
    l1Messenger: "0x448A37330A60494E666F6DD60aD48d930AEbA381",
    desk: "0x90aFacd82E5D1D8671fd0831710430B1e2627153",
    reactive: "0xa110f023eb33341F0c9f626d5C52d6fB968BF123",
    deskDeployBlock: 12261874n,
    l2Rpcs: ["https://sepolia.unichain.org", "https://unichain-sepolia-rpc.publicnode.com"],
    explorer: "https://sepolia.uniscan.xyz",
    bridgeUrl: "https://superbridge.app/unichain-sepolia",
    stuckFile: "/stuck-unichain.json",
  },
};

export const CHAIN_LIST: ChainCfg[] = [CHAINS.base, CHAINS.unichain];

export const RPCS = {
  sepolia: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"],
  lasna: ["https://lasna-rpc.rnk.dev/"],
};

export const EXPLORERS = {
  sepolia: "https://sepolia.etherscan.io",
  lasna: "https://lasna.reactscan.net",
};

export const REPO = "https://github.com/Techkeyy/spacefill";
export const README_PROOF = `${REPO}#the-proof-five-transactions-one-strangers-withdrawal`;

export const POLL_MS = 15_000;

/**
 * Estimated time the bridge allows the finish. Only an estimate: the portal's own
 * checkWithdrawal (an eth_call) is the truth and always wins.
 *  Base Sepolia: the dispute game resolves about 120 h after it is created.
 *  Unichain Sepolia: proofs mature after 7 days (604800 s) and the game needs about 3.5 days.
 */
export function estimateReady(key: ChainKey, provenAt: number | undefined, gameCreatedAt: number | undefined): number | null {
  if (!gameCreatedAt) return null;
  if (key === "base") return gameCreatedAt + 120 * 3600;
  const mature = (provenAt ?? 0) + 604_800;
  return Math.max(mature, gameCreatedAt + 3.5 * 86_400);
}
