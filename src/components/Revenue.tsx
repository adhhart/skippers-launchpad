import { useEffect, useMemo, useState } from 'react';
import type { Address } from 'viem';
import { feeVaultAbi } from '@ammora-protocol/sdk';
import {
  getPublicClient,
  listRecentLaunches,
  getCurveState,
  getFeeVaultClaimable,
  formatWeth,
  formatTokenAmount,
  type LaunchRecord,
} from '../lib/ammora';
import { WETH, explorerAddress, explorerTx, shortAddress } from '../lib/chain';
import { getWalletClient } from '../lib/wallet';
import type { WalletState } from '../lib/useWallet';

interface RevenueRow {
  launch: LaunchRecord;
  feeVault: Address;
  claimableWeth: bigint;
  claimableBase: bigint;
  baseDecimals: number;
}

export function Revenue({ wallet }: { wallet: WalletState }) {
  const client = useMemo(() => getPublicClient(), []);
  const [rows, setRows] = useState<RevenueRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [customCurve, setCustomCurve] = useState('');

  async function load() {
    if (!wallet.account) return;
    setLoading(true);
    setError(null);
    try {
      const launches = await listRecentLaunches(client);
      const mine = launches.filter((l) => l.creator.toLowerCase() === wallet.account!.toLowerCase());
      const out: RevenueRow[] = [];
      for (const l of mine) {
        const state = l.state ?? (await getCurveState(client, l.curve));
        const [w, b] = await Promise.all([
          getFeeVaultClaimable(client, state.feeVault, WETH, wallet.account),
          getFeeVaultClaimable(client, state.feeVault, state.baseToken, wallet.account),
        ]);
        out.push({
          launch: l,
          feeVault: state.feeVault,
          claimableWeth: w,
          claimableBase: b,
          baseDecimals: 9,
        });
      }
      setRows(out);
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Failed to load revenue.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wallet.account]);

  async function claim(row: RevenueRow, feeToken: Address) {
    if (!wallet.account) return;
    setError(null);
    setBusy(`${row.launch.curve}-${feeToken}`);
    try {
      const wc = getWalletClient(wallet.account);
      const hash = await wc.writeContract({
        account: wallet.account,
        chain: wc.chain,
        address: row.feeVault,
        abi: feeVaultAbi,
        functionName: 'claimFor',
        // claimFor(token, beneficiary, recipient) — beneficiary is the wallet
        // that owns the entitlement; recipient defaults to the same wallet.
        args: [feeToken, wallet.account, wallet.account],
      });
      await client.waitForTransactionReceipt({ hash });
      setTxHash(hash);
      await load();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Claim failed.');
    } finally {
      setBusy(null);
    }
  }

  async function checkCustomCurve() {
    if (!wallet.account || !/^0x[0-9a-fA-F]{40}$/.test(customCurve)) {
      setError('Enter a valid curve address (0x…).');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const state = await getCurveState(client, customCurve as Address);
      const [w, b] = await Promise.all([
        getFeeVaultClaimable(client, state.feeVault, WETH, wallet.account),
        getFeeVaultClaimable(client, state.feeVault, state.baseToken, wallet.account),
      ]);
      setRows([
        {
          launch: {
            token: state.baseToken,
            curve: customCurve as Address,
            creator: state.creator,
            configId: state.configId,
            configHash: '',
            metadataURI: '',
            blockNumber: 0n,
            txHash: '',
            meta: { name: '', symbol: '', description: '', image: null, rawUri: '' },
            state,
          },
          feeVault: state.feeVault,
          claimableWeth: w,
          claimableBase: b,
          baseDecimals: 9,
        },
      ]);
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Could not read that curve.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="card">
      <h2>Revenue — FeeVault claims</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        Trading fees on your launches accrue in the launch's FeeVault, split between Creator and
        Partner by the Config. Each side claims its own entitlement. Amounts below are read live
        from the chain; claiming sends a transaction from your wallet.
      </p>
      {!wallet.account && <p>Connect your wallet to see your claimable fees.</p>}
      {wallet.account && (
        <>
          <div className="row">
            <button className="btn" onClick={load} disabled={loading}>
              {loading ? 'Loading…' : 'Refresh my launches'}
            </button>
            <input
              placeholder="Or paste a curve address (0x…)"
              value={customCurve}
              onChange={(e) => setCustomCurve(e.target.value)}
              style={{ flex: 1, padding: '9px 12px', border: '1px solid var(--border)', borderRadius: 9 }}
            />
            <button className="btn" onClick={checkCustomCurve} disabled={loading}>
              Check curve
            </button>
          </div>
          {error && <p className="error mt">{error}</p>}
          {txHash && (
            <p className="mt small">
              Last claim:{' '}
              <a href={explorerTx(txHash)} target="_blank" rel="noreferrer">
                {shortAddress(txHash)}
              </a>
            </p>
          )}
          {rows.length === 0 && !loading && (
            <p className="empty">
              No launches by this wallet in the scanned window (last 200,000 blocks), or nothing
              claimable yet. Paste a curve address above to check any launch.
            </p>
          )}
          {rows.map((r) => (
            <div key={r.launch.curve} className="card mt">
              <div className="row spread">
                <strong>{r.launch.meta.symbol || shortAddress(r.launch.token)}</strong>
                <span className="pill">Config #{r.launch.configId.toString()}</span>
              </div>
              <dl className="kv mt">
                <dt>Curve</dt>
                <dd>
                  <a href={explorerAddress(r.launch.curve)} target="_blank" rel="noreferrer">
                    {r.launch.curve}
                  </a>
                </dd>
                <dt>FeeVault</dt>
                <dd>
                  <a href={explorerAddress(r.feeVault)} target="_blank" rel="noreferrer">
                    {r.feeVault}
                  </a>
                </dd>
                <dt>Claimable (WETH)</dt>
                <dd>{formatWeth(r.claimableWeth)} WETH</dd>
                <dt>Claimable (token)</dt>
                <dd>{formatTokenAmount(r.claimableBase, r.baseDecimals)} tokens</dd>
              </dl>
              <div className="row mt">
                <button
                  className="btn primary"
                  disabled={r.claimableWeth === 0n || busy !== null}
                  onClick={() => claim(r, WETH)}
                >
                  {busy === `${r.launch.curve}-${WETH}` ? 'Claiming…' : 'Claim WETH fees'}
                </button>
                <button
                  className="btn primary"
                  disabled={r.claimableBase === 0n || busy !== null}
                  onClick={() => claim(r, r.launch.token)}
                >
                  {busy === `${r.launch.curve}-${r.launch.token}` ? 'Claiming…' : 'Claim token fees'}
                </button>
              </div>
              <p className="notice mt">
                FeeVault totals aggregate all launches for this beneficiary — a zero here means no
                fees have accrued for this wallet on this launch yet.
              </p>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
