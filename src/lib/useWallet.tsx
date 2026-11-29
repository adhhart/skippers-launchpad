import { useCallback, useEffect, useState } from 'react';
import type { Address } from 'viem';
import { formatUnits } from 'viem';
import {
  hasInjectedProvider,
  connectInjected,
  getConnectedAccount,
  ensureGiwaChain,
  getEthBalance,
} from './wallet';
import { shortAddress } from './chain';

export interface WalletState {
  account: Address | null;
  ethBalance: bigint | null;
  chainOk: boolean | null;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
  refresh: () => Promise<void>;
}

export function useWallet(): WalletState {
  const [account, setAccount] = useState<Address | null>(null);
  const [ethBalance, setEthBalance] = useState<bigint | null>(null);
  const [chainOk, setChainOk] = useState<boolean | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const acc = await getConnectedAccount();
    setAccount(acc);
    if (acc) {
      try {
        setEthBalance(await getEthBalance(acc));
      } catch {
        setEthBalance(null);
      }
      try {
        const eth = (window as any).ethereum;
        const chainId: string = await eth.request({ method: 'eth_chainId' });
        setChainOk(chainId.toLowerCase() === '0x164ce');
      } catch {
        setChainOk(null);
      }
    } else {
      setEthBalance(null);
      setChainOk(null);
    }
  }, []);

  useEffect(() => {
    refresh();
    const eth = (window as any).ethereum;
    if (!eth?.on) return;
    const onAccounts = (accs: string[]) => setAccount(accs.length ? (accs[0] as Address) : null);
    const onChain = () => refresh();
    eth.on('accountsChanged', onAccounts);
    eth.on('chainChanged', onChain);
    return () => {
      eth.removeListener?.('accountsChanged', onAccounts);
      eth.removeListener?.('chainChanged', onChain);
    };
  }, [refresh]);

  const connect = useCallback(async () => {
    setError(null);
    setConnecting(true);
    try {
      if (!hasInjectedProvider()) {
        throw new Error('No injected wallet found. Install MetaMask or Rabby, then reload this page.');
      }
      const acc = await connectInjected();
      await ensureGiwaChain();
      setAccount(acc);
      setChainOk(true);
      setEthBalance(await getEthBalance(acc));
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Wallet connection failed.');
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnect = useCallback(() => {
    setAccount(null);
    setEthBalance(null);
    setChainOk(null);
  }, []);

  return { account, ethBalance, chainOk, connecting, error, connect, disconnect, refresh };
}

export function WalletButton({ wallet }: { wallet: WalletState }) {
  if (!wallet.account) {
    return (
      <span className="wallet">
        <button className="btn primary" onClick={wallet.connect} disabled={wallet.connecting}>
          {wallet.connecting ? 'Connecting…' : 'Connect wallet'}
        </button>
        {wallet.error && <span className="error small" style={{ marginLeft: 8 }}>{wallet.error}</span>}
      </span>
    );
  }
  return (
    <span className="wallet row">
      <span className="pill accent" title="GIWA Sepolia testnet">
        {wallet.chainOk === false ? 'Wrong network' : 'GIWA Sepolia'}
      </span>
      <span className="pill mono">{shortAddress(wallet.account)}</span>
      {wallet.ethBalance !== null && (
        <span className="pill">{formatUnits(wallet.ethBalance, 18).slice(0, 8)} ETH</span>
      )}
      {wallet.chainOk === false && (
        <button className="btn" onClick={async () => { await ensureGiwaChain(); wallet.refresh(); }}>
          Switch network
        </button>
      )}
      <button className="btn" onClick={wallet.disconnect}>Disconnect</button>
    </span>
  );
}
