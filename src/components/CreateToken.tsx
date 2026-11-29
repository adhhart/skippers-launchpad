import { useEffect, useMemo, useState } from 'react';
import type { Address } from 'viem';
import {
  getPublicClient,
  readConfig,
  buildCreateLaunchTx,
  parseLaunchReceipt,
  formatWeth,
  formatTokenAmount,
} from '../lib/ammora';
import { DEFAULT_CONFIG_ID, FACTORY, explorerTx, explorerAddress, shortAddress } from '../lib/chain';
import { sendTransaction } from '../lib/wallet';
import type { WalletState } from '../lib/useWallet';
import { getAmmoraV4PredictedLaunchAtBlock } from '@ammora-protocol/sdk';

type Step = 0 | 1 | 2 | 3;

export function CreateToken({ wallet }: { wallet: WalletState }) {
  const client = useMemo(() => getPublicClient(), []);
  const [step, setStep] = useState<Step>(0);
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [description, setDescription] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [configId, setConfigId] = useState<string>(DEFAULT_CONFIG_ID.toString());
  const [config, setConfig] = useState<Awaited<ReturnType<typeof readConfig>> | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);
  const [predicted, setPredicted] = useState<{ token: Address; curve: Address } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ token: Address; curve: Address; txHash: string } | null>(null);

  const metadataURI = useMemo(() => {
    const meta: Record<string, string> = { name: name.trim(), symbol: symbol.trim().toUpperCase() };
    if (description.trim()) meta.description = description.trim();
    if (imageUrl.trim()) meta.image = imageUrl.trim();
    meta.launchpad = 'Skippers Launchpad';
    return `data:application/json,${encodeURIComponent(JSON.stringify(meta))}`;
  }, [name, symbol, description, imageUrl]);

  const formValid =
    name.trim().length >= 1 &&
    name.trim().length <= 32 &&
    symbol.trim().length >= 1 &&
    symbol.trim().length <= 10;

  async function loadConfig() {
    setConfigLoading(true);
    setConfigError(null);
    setConfig(null);
    try {
      const id = BigInt(configId);
      const block = await client.getBlockNumber();
      const read = await readConfig(client, id, block);
      setConfig(read);
    } catch (e: any) {
      setConfigError(e?.shortMessage ?? e?.message ?? 'Failed to read Config.');
    } finally {
      setConfigLoading(false);
    }
  }

  useEffect(() => {
    loadConfig();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function goToPreview() {
    setError(null);
    setPredicted(null);
    if (!wallet.account || !config) return;
    try {
      const block = await client.getBlockNumber();
      const p = await getAmmoraV4PredictedLaunchAtBlock(
        client,
        FACTORY,
        wallet.account,
        BigInt(configId),
        metadataURI,
        block,
      );
      setPredicted({ token: p.token as Address, curve: p.curve as Address });
    } catch {
      // Prediction is a convenience only; creation still works without it.
      setPredicted(null);
    }
    setStep(2);
  }

  async function doCreate() {
    if (!wallet.account || !config || !config.usable) return;
    setError(null);
    setBusy(true);
    try {
      const plan = buildCreateLaunchTx({
        name: name.trim(),
        symbol: symbol.trim().toUpperCase(),
        metadataURI,
        tokenDecimals: config.snapshot.config.tokenDecimals,
        configId: BigInt(configId),
        poolCreationFee: config.snapshot.config.poolCreationFee,
      });
      const { hash, receipt } = await sendTransaction(wallet.account, {
        to: plan.to,
        data: plan.data,
        value: plan.value,
      });
      const parsed = parseLaunchReceipt(receipt);
      setResult({ token: parsed.token, curve: parsed.curve, txHash: hash });
      setStep(3);
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Token creation failed.');
    } finally {
      setBusy(false);
    }
  }

  const steps = ['Details', 'Config review', 'Preview', 'Done'];

  return (
    <div className="card">
      <h2>Create a token</h2>
      <p className="muted small" style={{ marginTop: 0 }}>
        Launch a new token with its own bonding curve on GIWA Sepolia (testnet). The token and its
        curve are created together by the Ammora LaunchFactory. You sign the creation in your own
        wallet — nothing is sent before the preview step.
      </p>
      <div className="steps">
        {steps.map((s, i) => (
          <span key={s} className={step === i ? 'active' : step > i ? 'done' : ''}>
            {i + 1}. {s}
          </span>
        ))}
      </div>

      {step === 0 && (
        <div>
          <div className="field">
            <label>Token name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Skippers Coin" maxLength={32} />
          </div>
          <div className="field">
            <label>Symbol (max 10 characters)</label>
            <input
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              placeholder="e.g. SKIP"
              maxLength={10}
            />
          </div>
          <div className="field">
            <label>Description (optional)</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} placeholder="What is this token for?" />
          </div>
          <div className="field">
            <label>Image URL (optional)</label>
            <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://…/image.png" />
            <div className="hint">Stored in the token metadata. Leave empty for no image.</div>
          </div>
          <div className="field">
            <label>Launch Config ID</label>
            <input value={configId} onChange={(e) => setConfigId(e.target.value.replace(/[^0-9]/g, ''))} />
            <div className="hint">
              Default is Config #{DEFAULT_CONFIG_ID.toString()} (verified live: enabled, WETH quote,
              concentrated graduation). Config #6 is quarantined and blocked.
            </div>
          </div>
          <p className="notice">
            Metadata is stored as a data URI on-chain. A first buy is done after creation from the
            token page (it settles in WETH — wrap test ETH to WETH first if needed).
          </p>
          <button className="btn primary" disabled={!formValid} onClick={() => { loadConfig(); setStep(1); }}>
            Continue to Config review
          </button>
          {!formValid && <p className="error small">Enter a name (1–32 chars) and a symbol (1–10 chars).</p>}
        </div>
      )}

      {step === 1 && (
        <div>
          {configLoading && <p>Reading Config #{configId} live from the registry…</p>}
          {configError && <p className="error">{configError}</p>}
          {config && (
            <>
              <dl className="kv">
                <dt>Config ID</dt>
                <dd>#{config.snapshot.configId.toString()}</dd>
                <dt>Enabled</dt>
                <dd>{config.snapshot.enabled ? 'Yes' : 'No — blocked'}</dd>
                <dt>Owner</dt>
                <dd>
                  <a href={explorerAddress(config.snapshot.identity.owner)} target="_blank" rel="noreferrer">
                    {shortAddress(config.snapshot.identity.owner)}
                  </a>
                </dd>
                <dt>Quote token</dt>
                <dd>WETH ({config.snapshot.config.quoteToken})</dd>
                <dt>Token decimals</dt>
                <dd>{config.snapshot.config.tokenDecimals}</dd>
                <dt>Total supply</dt>
                <dd>
                  {formatTokenAmount(config.snapshot.config.totalSupply, config.snapshot.config.tokenDecimals)} tokens
                </dd>
                <dt>Pool creation fee</dt>
                <dd>{formatWeth(config.snapshot.config.poolCreationFee)} ETH</dd>
                <dt>Graduation threshold</dt>
                <dd>{formatWeth(config.snapshot.config.migrationQuoteThreshold)} WETH (quote reserve)</dd>
                <dt>Creator fee share</dt>
                <dd>{config.snapshot.config.creatorShareOfNonProtocolBps / 100}% of non-protocol fees</dd>
                <dt>Cliff fee</dt>
                <dd>{config.snapshot.config.cliffFeeBps} bps</dd>
                <dt>Migration mode</dt>
                <dd>{config.snapshot.config.migrationMode === 0 ? 'Concentrated (0)' : `Mode ${config.snapshot.config.migrationMode}`}</dd>
              </dl>
              {!config.usable && (
                <div className="banner bad mt">
                  <div>
                    <strong>This Config cannot be used.</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                      {config.reasons.map((r) => (
                        <li key={r}>{r}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </>
          )}
          <div className="row mt">
            <button className="btn" onClick={() => setStep(0)}>
              Back
            </button>
            <button className="btn" onClick={loadConfig} disabled={configLoading}>
              Re-read Config
            </button>
            <button
              className="btn primary"
              disabled={!config || !config.usable || !wallet.account}
              onClick={goToPreview}
            >
              Continue to preview
            </button>
          </div>
          {!wallet.account && <p className="error small mt">Connect your wallet to continue — you are the Creator of this token.</p>}
        </div>
      )}

      {step === 2 && config && (
        <div>
          <h3>Review before signing</h3>
          <dl className="kv">
            <dt>Token</dt>
            <dd>
              {name.trim()} ({symbol.trim().toUpperCase()})
            </dd>
            <dt>Creator (you)</dt>
            <dd>{wallet.account}</dd>
            <dt>Config</dt>
            <dd>#{configId} — economics shown in the previous step</dd>
            <dt>Contract called</dt>
            <dd>
              LaunchFactory{' '}
              <a href={explorerAddress(FACTORY)} target="_blank" rel="noreferrer">
                {shortAddress(FACTORY)}
              </a>
            </dd>
            <dt>Value sent</dt>
            <dd>{formatWeth(config.snapshot.config.poolCreationFee)} ETH (pool creation fee)</dd>
            <dt>Metadata URI</dt>
            <dd className="mono" style={{ wordBreak: 'break-all' }}>
              {metadataURI.slice(0, 120)}
              {metadataURI.length > 120 ? '…' : ''}
            </dd>
            {predicted && (
              <>
                <dt>Predicted token</dt>
                <dd>{predicted.token}</dd>
                <dt>Predicted curve</dt>
                <dd>{predicted.curve}</dd>
              </>
            )}
          </dl>
          <p className="notice">
            Predicted addresses come from the factory and are confirmed from the creation receipt
            afterwards — never trust a prediction alone. Gas is paid in test ETH.
          </p>
          {error && <p className="error">{error}</p>}
          <div className="row mt">
            <button className="btn" onClick={() => setStep(1)} disabled={busy}>
              Back
            </button>
            <button className="btn primary" onClick={doCreate} disabled={busy || !wallet.account}>
              {busy ? 'Waiting for wallet…' : 'Create token (sign in wallet)'}
            </button>
          </div>
        </div>
      )}

      {step === 3 && result && (
        <div>
          <div className="banner ok">
            <div>
              <strong>Token created.</strong>
              <div className="small">
                Token{' '}
                <a href={explorerAddress(result.token)} target="_blank" rel="noreferrer">
                  {result.token}
                </a>
              </div>
              <div className="small">
                Curve{' '}
                <a href={explorerAddress(result.curve)} target="_blank" rel="noreferrer">
                  {result.curve}
                </a>
              </div>
              <div className="small">
                Transaction{' '}
                <a href={explorerTx(result.txHash)} target="_blank" rel="noreferrer">
                  {shortAddress(result.txHash)}
                </a>
              </div>
            </div>
          </div>
          <p>
            The token and its bonding curve now exist on GIWA Sepolia. It may take a few minutes to
            appear in Discover (the list scans recent blocks). You can buy the first tokens from the
            token page.
          </p>
          <div className="row">
            <button
              className="btn primary"
              onClick={() => {
                window.location.hash = `#/token/${result.curve}`;
                window.location.reload();
              }}
            >
              Open token page
            </button>
            <button
              className="btn"
              onClick={() => {
                setStep(0);
                setResult(null);
                setName('');
                setSymbol('');
                setDescription('');
                setImageUrl('');
              }}
            >
              Create another token
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
