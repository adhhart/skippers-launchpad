// Injected-wallet helpers for Skippers Launchpad (MetaMask / Rabby).
// The app never holds keys. Every transaction is built as a preview first and
// only sent after the user confirms it in their own wallet.
import {
  createWalletClient,
  custom,
  type Address,
  type WalletClient,
} from 'viem';
import { GIWA_SEPOLIA, RPC_URL, EXPLORER_URL } from './chain';
import { getPublicClient } from './ammora';

export const GIWA_CHAIN_ID_HEX = '0x164CE'; // 91342
export const GIWA_CHAIN_ID = 91342;

export function hasInjectedProvider(): boolean {
  return typeof window !== 'undefined' && typeof (window as any).ethereum !== 'undefined';
}

export async function connectInjected(): Promise<Address> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error('No injected wallet found. Install MetaMask or Rabby first.');
  const accounts: string[] = await eth.request({ method: 'eth_requestAccounts' });
  if (!accounts.length) throw new Error('No account selected in wallet.');
  return accounts[0] as Address;
}

export async function getConnectedAccount(): Promise<Address | null> {
  const eth = (window as any).ethereum;
  if (!eth) return null;
  try {
    const accounts: string[] = await eth.request({ method: 'eth_accounts' });
    return accounts.length ? (accounts[0] as Address) : null;
  } catch {
    return null;
  }
}

export async function ensureGiwaChain(): Promise<void> {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error('No injected wallet found.');
  const current: string = await eth.request({ method: 'eth_chainId' });
  if (current.toLowerCase() === GIWA_CHAIN_ID_HEX.toLowerCase()) return;
  try {
    await eth.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: GIWA_CHAIN_ID_HEX }],
    });
  } catch (err: any) {
    // 4902 = chain not added in the wallet yet.
    if (err?.code === 4902) {
      await eth.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: GIWA_CHAIN_ID_HEX,
            chainName: 'GIWA Sepolia',
            nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
            rpcUrls: [RPC_URL],
            blockExplorerUrls: [EXPLORER_URL],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export function getWalletClient(account: Address): WalletClient {
  const eth = (window as any).ethereum;
  return createWalletClient({
    account,
    chain: GIWA_SEPOLIA,
    transport: custom(eth),
  });
}

export async function getEthBalance(account: Address): Promise<bigint> {
  return getPublicClient().getBalance({ address: account });
}

export interface SendResult {
  hash: string;
  receipt: Awaited<ReturnType<ReturnType<typeof getPublicClient>['waitForTransactionReceipt']>>;
}

export async function sendTransaction(
  account: Address,
  tx: { to: Address; data: `0x${string}`; value?: bigint },
): Promise<SendResult> {
  const wallet = getWalletClient(account);
  const hash = await wallet.sendTransaction({
    account,
    chain: GIWA_SEPOLIA,
    to: tx.to,
    data: tx.data,
    value: tx.value ?? 0n,
  });
  const receipt = await getPublicClient().waitForTransactionReceipt({ hash });
  if (receipt.status !== 'success') throw new Error(`Transaction reverted: ${hash}`);
  return { hash, receipt };
}
