import type { Address } from "viem";

// Fill these after deploy. While they are null the page shows a "not deployed yet" state.
export const DESK_ADDRESS: Address | null = "0x0df8B4C33b88dfB65d1cc62F70198Ee83BA406bB";
export const REACTIVE_ADDRESS: Address | null = "0x7C358BFE8F1AC4E4d2F89F62383BBcE13BDa0A0F";
export const DESK_DEPLOY_BLOCK: bigint | null = 12259036n;

// Fixed facts (see orders/01-contracts.md).
export const PORTAL: Address = "0x49f53e41452C74589E85cA1677426Ba426459e85";
export const L1_MESSENGER: Address = "0xC34855F4De64F1840e5686e64278da901e261f20";
export const L2_MESSAGE_PASSER: Address = "0x4200000000000000000000000000000000000016";
export const CALLBACK_PROXY: Address = "0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4";

export const SEPOLIA_ID = 11155111;
export const BASE_SEPOLIA_ID = 84532;
export const LASNA_ID = 5318007;

export const RPCS = {
  sepolia: ["https://ethereum-sepolia-rpc.publicnode.com", "https://sepolia.gateway.tenderly.co"],
  baseSepolia: ["https://sepolia.base.org", "https://base-sepolia-rpc.publicnode.com"],
  lasna: ["https://lasna-rpc.rnk.dev/"],
};

export const EXPLORERS = {
  sepolia: "https://sepolia.etherscan.io",
  baseSepolia: "https://sepolia.basescan.org",
  lasna: "https://lasna.reactscan.net",
};

export const POLL_MS = 15_000;
// Base Sepolia dispute games currently resolve about 120 hours after creation.
export const GAME_SETTLE_SECONDS = 120 * 3600;

export const BRIDGE_DOCS = "https://superbridge.app/base-sepolia";
