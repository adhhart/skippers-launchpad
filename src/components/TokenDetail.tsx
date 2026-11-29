import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { erc20Abi, parseUnits } from 'viem';
import { classifyAmmoraV4ExactInputFill } from '@ammora-protocol/sdk';
import {
  getPublicClient,
  curveClient,
  getCurveState,
  getMigrationProgress,
  getErc20Balance,
  getErc20Allowance,
  formatTokenAmount,
  formatWeth,
  type LaunchRecord,
} from '../lib/ammora';
import { CURVE_STATUS_LABEL } from '../lib/ammora';
import { WETH, explorerAddress, explorerTx, shortAddress } from '../lib/chain';
import { getWalletClient, sendTransaction } from '../lib/wallet';
import type { WalletState } from '../lib/useWallet';

const SLIPPAGE_BPS = 100; // 1%
const DEADLINE_SECONDS = 1800;

export function TokenDetail({
  launch,
  wallet,
  onBack,
}: {
  launch: LaunchRecord;
  wallet: WalletState;
  onBack: () => void;
}) {
  const client = useMemo(() => getPublicClient(), []);
  const [state, setState] = useState(launch.state);
  const [progress, setProgress] = useState<{
    ready: boolean;
    migrated: boolean;
    current: bigint;
    target: bigint;
    progressBps: number;
    canonicalPool: string;
  } | null>(null);
  const [side, setSide] = useState<'buy' | 'sell'>('buy');
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<{
    amountOut: bigint;
    fee: bigint;
    amountLeft: bigint;
    minOut: bigint;
    allowPartialFill: boolean;
    kind: string;
  } | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [wethBal, setWethBal] = useState<bigint | null>(null);
  const [baseBal, setBaseBal] = useState<bigint | null>(null);
  const [allowance, setAllowance] = useState<bigint | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tokenDecimals, setTokenDecimals] = useState(9);
  const quoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshState = useCallback(async () => {
    try {
      const s = await getCurveState(client, launch.curve);
      setState(s);
      const p = await getMigrationProgress(client, launch.curve);
      setProgress(p);
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Failed to read curve state.');
    }
  }, [client, launch.curve]);

  const refreshBalances = useCallback(async () => {
    if (!wallet.account || !state) return;
    try {
      const [w, b] = await Promise.all([
        getErc20Balance(client, WETH, wallet.account),
        getErc20Balance(client, state.baseToken, wallet.account),
      ]);
      setWethBal(w);
      setBaseBal(b);
      const spender = launch.curve;
      const token = side === 'buy' ? WETH : state.baseToken;
      setAllowance(await getErc20Allowance(client, token, wallet.account, spender));
    } catch {
      // Balances are best-effort; trading quote still works without them.
    }
  }, [client, wallet.account, state, launch.curve, side]);

  useEffect(() => {
    refreshState();
  }, [refreshState]);
  useEffect(() => {
    refreshBalances();
  }, [refreshBalances]);

  // Token decimals from the curve's Config (9 for Config #10; read live via token contract).
  useEffect(() => {
    (async () => {
      if (!state) return;
      try {
        const d = await client.readContract({
          address: state.baseToken,
          abi: erc20Abi,
          functionName: 'decimals',
        });
        setTokenDecimals(d);
      } catch {
        setTokenDecimals(9);
      }
    })();
  }, [client, state]);

  // Live quote (debounced).
  useEffect(() => {
    if (quoteTimer.current) clearTimeout(quoteTimer.current);
    setQuote(null);
    if (!amount || !state) return;
    quoteTimer.current = setTimeout(async () => {
      setQuoting(true);
      try {
        const decimals = side === 'buy' ? 18 : tokenDecimals;
        const amountIn = parseUnits(amount, decimals);
        if (amountIn <= 0n) return;
        const c = curveClient(client, launch.curve);
        const q = await c.quoteExactInput(amountIn, side === 'sell');
        const fill = classifyAmmoraV4ExactInputFill(
          { amountIn: q.amountIn, amountOut: q.amountOut, amountLeft: q.amountLeft },
          side === 'sell',
        );
        const minOut = (q.amountOut * BigInt(10_000 - SLIPPAGE_BPS)) / 10_000n;
        setQuote({
          amountOut: q.amountOut,
          fee: q.fee,
          amountLeft: q.amountLeft,
          minOut,
          allowPartialFill: fill.allowPartialFill,
          kind: fill.kind,
        });
      } catch (e: any) {
        setError(e?.shortMessage ?? e?.message ?? 'Quote failed.');
      } finally {
        setQuoting(false);
      }
    }, 500);
    return () => {
      if (quoteTimer.current) clearTimeout(quoteTimer.current);
    };
  }, [amount, side, state, tokenDecimals, client, launch.curve]);

  const inToken = side === 'buy' ? WETH : (state?.baseToken ?? WETH);
  const inDecimals = side === 'buy' ? 18 : tokenDecimals;
  const inSymbol = side === 'buy' ? 'WETH' : launch.meta.symbol || 'TOKEN';
  const outSymbol = side === 'buy' ? launch.meta.symbol || 'TOKEN' : 'WETH';
  const needsApproval =
    wallet.account && quote !== null && allowance !== null
      ? (() => {
          try {
            const amountIn = parseUnits(amount || '0', inDecimals);
            return allowance < amountIn;
          } catch {
            return false;
          }
        })()
      : false;

  async function doApprove() {
    if (!wallet.account || !state) return;
    setError(null);
    setBusy('approve');
    try {
      const amountIn = parseUnits(amount, inDecimals);
      const wc = getWalletClient(wallet.account);
      const hash = await wc.writeContract({
        account: wallet.account,
        chain: wc.chain,
        address: inToken,
        abi: erc20Abi,
        functionName: 'approve',
        args: [launch.curve, amountIn], // exact amount only — never unlimited
      });
      await client.waitForTransactionReceipt({ hash });
      setTxHash(hash);
      await refreshBalances();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Approval failed.');
    } finally {
      setBusy(null);
    }
  }

  async function doSwap() {
    if (!wallet.account || !state || !quote) return;
    setError(null);
    setBusy('swap');
    try {
      const amountIn = parseUnits(amount, inDecimals);
      const c = curveClient(client, launch.curve);
      const plan = await c.planSwapExactInput({
        includedAmountIn: amountIn,
        baseForQuote: side === 'sell',
        allowPartialFill: quote.allowPartialFill,
        slippageBps: SLIPPAGE_BPS,
        recipient: wallet.account,
        deadline: BigInt(Math.floor(Date.now() / 1000) + DEADLINE_SECONDS),
      });
      const { hash } = await sendTransaction(wallet.account, {
        to: plan.transaction.to,
        data: plan.transaction.data,
        value: plan.transaction.value ?? 0n,
      });
      setTxHash(hash);
      setAmount('');
      setQuote(null);
      await refreshState();
      await refreshBalances();
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Swap failed.');
    } finally {
      setBusy(null);
    }
  }

  const statusLabel = state ? CURVE_STATUS_LABEL[state.status] ?? `Status ${state.status}` : '…';
  const pct =
    progress && progress.target > 0n ? Number((progress.current * 10000n) / progress.target) / 100 : 0;

  return (
    <div>
      <button className="btn" onClick={onBack}>
        ← Back to Discover
      </button>

      <div className="card mt">
        <div className="row spread">
          <div>
            <h2 style={{ margin: 0 }}>
              {launch.meta.symbol || 'Unnamed token'}{' '}
              <span className="muted" style={{ fontWeight: 500 }}>
                {launch.meta.name}
              </span>
            </h2>
            <p className="muted small" style={{ margin: '4px 0 0' }}>
              {launch.meta.description || 'No description in token metadata.'}
            </p>
          </div>
          <span className={`pill ${state?.status === 1 ? 'ok' : state?.status === 2 ? 'warn' : ''}`}>
            {statusLabel}
          </span>
        </div>
        {state && (
          <dl className="kv mt">
            <dt>Token</dt>
            <dd>
              <a href={explorerAddress(state.baseToken)} target="_blank" rel="noreferrer">
                {state.baseToken}
              </a>
            </dd>
            <dt>Curve</dt>
            <dd>
              <a href={explorerAddress(launch.curve)} target="_blank" rel="noreferrer">
                {launch.curve}
              </a>
            </dd>
            <dt>Creator</dt>
            <dd>
              <a href={explorerAddress(state.creator)} target="_blank" rel="noreferrer">
                {shortAddress(state.creator)}
              </a>
            </dd>
            <dt>Config</dt>
            <dd>#{state.configId.toString()}</dd>
            <dt>Base reserve</dt>
            <dd>{formatTokenAmount(state.baseReserve, tokenDecimals)} {launch.meta.symbol}</dd>
            <dt>Quote reserve</dt>
            <dd>{formatWeth(state.quoteReserve)} WETH</dd>
            <dt>Current fee</dt>
            <dd>{state.currentFeeBps} bps</dd>
            <dt>Launch tx</dt>
            <dd>
              <a href={explorerTx(launch.txHash)} target="_blank" rel="noreferrer">
                {shortAddress(launch.txHash)}
              </a>{' '}
              (block {launch.blockNumber.toString()})
            </dd>
          </dl>
        )}
      </div>

      <div className="card">
        <h3>Graduation progress</h3>
        {progress ? (
          <>
            <div className="row spread small">
              <span>
                {formatWeth(progress.current)} / {formatWeth(progress.target)} WETH
              </span>
              <span>{pct.toFixed(2)}%</span>
            </div>
            <div className="progress">
              <div style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
            <p className="notice mt">
              {progress.migrated
                ? `Migrated. Canonical pool: ${progress.canonicalPool}. Post-graduation trading happens on the pool, not this curve.`
                : progress.ready
                  ? 'ReadyToMigrate — the final buy filled the curve. Migration is a separate on-chain step; this app shows the state but does not initiate migration.'
                  : 'When the quote reserve reaches the threshold, the curve becomes ReadyToMigrate and can then be migrated to a concentrated pool.'}
            </p>
          </>
        ) : (
          <p className="muted">Loading graduation progress…</p>
        )}
      </div>

      <div className="card">
        <h3>Trade on the bonding curve</h3>
        {state?.status !== 1 && (
          <div className="banner warn">
            <div>
              This curve is not Active ({statusLabel}), so bonding-curve trading is unavailable here.
              {state?.status === 3 && progress?.canonicalPool
                ? ' Trade on the graduated pool instead.'
                : ''}
            </div>
          </div>
        )}
        {!wallet.account && (
          <p className="muted">Connect your wallet above to trade. Quotes below work without a wallet.</p>
        )}
        <div className="tabs">
          <button className={side === 'buy' ? 'active' : ''} onClick={() => { setSide('buy'); setAmount(''); }}>
            Buy
          </button>
          <button className={side === 'sell' ? 'active' : ''} onClick={() => { setSide('sell'); setAmount(''); }}>
            Sell
          </button>
        </div>
        <div className="field">
          <label>
            Amount in ({inSymbol})
            {wallet.account && (
              <span className="muted" style={{ fontWeight: 400 }}>
                {' '}
                — balance:{' '}
                {side === 'buy'
                  ? wethBal === null
                    ? '…'
                    : `${formatWeth(wethBal)} WETH`
                  : baseBal === null
                    ? '…'
                    : `${formatTokenAmount(baseBal, tokenDecimals)} ${launch.meta.symbol}`}
              </span>
            )}
          </label>
          <input
            type="number"
            min="0"
            step="any"
            placeholder="0.0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            disabled={state?.status !== 1}
          />
          <div className="hint">
            {side === 'buy'
              ? 'Buys spend WETH (the quote asset). Wrap test ETH to WETH first if your WETH balance is low.'
              : 'Sells spend the launch token.'}
          </div>
        </div>
        {quoting && <p className="notice">Fetching quote…</p>}
        {quote && (
          <dl className="kv">
            <dt>You receive (est.)</dt>
            <dd>
              {side === 'buy'
                ? `${formatTokenAmount(quote.amountOut, tokenDecimals)} ${outSymbol}`
                : `${formatWeth(quote.amountOut)} ${outSymbol}`}
            </dd>
            <dt>Protocol fee</dt>
            <dd>{formatWeth(quote.fee)} WETH</dd>
            <dt>Minimum out (1% slippage)</dt>
            <dd>
              {side === 'buy'
                ? `${formatTokenAmount(quote.minOut, tokenDecimals)} ${outSymbol}`
                : `${formatWeth(quote.minOut)} ${outSymbol}`}
            </dd>
            {quote.amountLeft > 0n && (
              <>
                <dt>Graduation boundary</dt>
                <dd>
                  This buy reaches the curve's terminal boundary: only part of your input is
                  consumed and {formatWeth(quote.amountLeft)} WETH stays in your wallet. A separate
                  migration step follows after the fill.
                </dd>
              </>
            )}
          </dl>
        )}
        {error && <p className="error mt">{error}</p>}
        {txHash && (
          <p className="mt small">
            Last transaction:{' '}
            <a href={explorerTx(txHash)} target="_blank" rel="noreferrer">
              {shortAddress(txHash)}
            </a>
          </p>
        )}
        <div className="row mt">
          <button
            className="btn primary block"
            disabled={!wallet.account || !quote || state?.status !== 1 || busy !== null}
            onClick={needsApproval ? doApprove : doSwap}
            style={{ flex: 1 }}
          >
            {!wallet.account
              ? 'Connect wallet to trade'
              : busy === 'approve'
                ? 'Waiting for approval…'
                : busy === 'swap'
                  ? 'Waiting for swap…'
                  : needsApproval
                    ? `Approve ${inSymbol} (exact amount)`
                    : side === 'buy'
                      ? 'Buy'
                      : 'Sell'}
          </button>
          <button className="btn" onClick={() => { refreshState(); refreshBalances(); }}>
            Refresh
          </button>
        </div>
        {needsApproval && (
          <p className="notice mt">
            Allowance too low for this amount. The approval below is for the exact input amount only —
            never unlimited.
          </p>
        )}
      </div>
    </div>
  );
}
