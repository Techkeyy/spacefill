import { createWalletClient, custom, type Address, type EIP1193Provider, type Hex } from "viem";
import { sepolia } from "viem/chains";
import { deskAbi, eth } from "./chain";
import { DESK_ADDRESS, SEPOLIA_ID, RPCS } from "./config";
import type { WTx } from "./withdrawal";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export const hasWallet = () => typeof window !== "undefined" && !!window.ethereum;

export class WalletError extends Error {
  constructor(
    message: string,
    public cancelled = false,
  ) {
    super(message);
  }
}

async function connect() {
  if (!window.ethereum) {
    throw new WalletError("No wallet found in this browser. Install a wallet extension such as MetaMask, then reload.");
  }
  const client = createWalletClient({ chain: sepolia, transport: custom(window.ethereum) });
  let accounts: Address[];
  try {
    accounts = await client.requestAddresses();
  } catch (e) {
    throw mapError(e);
  }
  try {
    await client.switchChain({ id: SEPOLIA_ID });
  } catch (e) {
    const code = (e as { code?: number; cause?: { code?: number } }).code ?? (e as { cause?: { code?: number } }).cause?.code;
    if (code === 4902 || code === -32603) {
      try {
        await client.addChain({
          chain: { ...sepolia, rpcUrls: { default: { http: RPCS.sepolia } } },
        });
      } catch (e2) {
        throw mapError(e2);
      }
    } else throw mapError(e);
  }
  return { client, account: accounts[0] };
}

function mapError(e: unknown): WalletError {
  const any = e as { name?: string; code?: number; shortMessage?: string; message?: string; walk?: (f: (x: unknown) => boolean) => unknown };
  const rejected =
    any.code === 4001 ||
    any.name === "UserRejectedRequestError" ||
    !!any.walk?.((x) => (x as { name?: string })?.name === "UserRejectedRequestError" || (x as { code?: number })?.code === 4001);
  if (rejected) return new WalletError("Cancelled in your wallet. Nothing changed.", true);

  const revert = any.walk?.((x) => (x as { name?: string })?.name === "ContractFunctionRevertedError") as
    | { data?: { errorName?: string } }
    | undefined;
  switch (revert?.data?.errorName) {
    case "NotProven":
      return new WalletError("This withdrawal is not proven on Ethereum yet. Prove it first, then rescue it.");
    case "AlreadyFinalized":
      return new WalletError("This withdrawal already landed. Nothing left to rescue.");
    case "OutOfScope":
      return new WalletError("Spacefill does not finish this kind of withdrawal automatically, because finishing it at the wrong moment could lose it.");
  }
  if (/insufficient funds/i.test(any.message ?? "")) {
    return new WalletError("Your wallet does not have enough Sepolia ETH for the transaction fee.");
  }
  return new WalletError(any.shortMessage ?? "The transaction failed. Nothing changed on your withdrawal.");
}

/** Asks the Desk to finish an already proven withdrawal. Returns the transaction hash once sent. */
export async function adopt(wtx: WTx): Promise<Hex> {
  if (!DESK_ADDRESS) throw new WalletError("Spacefill is not deployed yet.");
  const { client, account } = await connect();
  try {
    // Simulating first turns contract reverts into readable errors before the wallet opens.
    await eth.simulateContract({ address: DESK_ADDRESS, abi: deskAbi, functionName: "adopt", args: [wtx], account });
    return await client.writeContract({ address: DESK_ADDRESS, abi: deskAbi, functionName: "adopt", args: [wtx], account });
  } catch (e) {
    throw mapError(e);
  }
}

export async function topUp(amountWei: bigint): Promise<Hex> {
  if (!DESK_ADDRESS) throw new WalletError("Spacefill is not deployed yet.");
  const { client, account } = await connect();
  try {
    return await client.sendTransaction({ account, to: DESK_ADDRESS, value: amountWei });
  } catch (e) {
    throw mapError(e);
  }
}
