import { useEffect, useMemo, useRef, useState } from 'react';
import type { Address } from 'viem';
import {
  getPublicClient,
  readConfig,
  buildCreateLaunchTx,
  parseLaunchReceipt,
  formatWeth,
  formatTokenAmount,
} from '../lib/ammora';
import {
  getSavedPinataJwt,
  savePinataJwt,
  clearPinataJwt,
  pinFileToIPFS,
  pinJSONToIPFS,
} from '../lib/pinata';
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

  // --- Pinata (IPFS) image upload -------------------------------------------
  // The Pinata JWT is the user's own key: it lives only in this browser's
  // localStorage and is sent only to api.pinata.cloud (see src/lib/pinata.ts).
  const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [jwtInput, setJwtInput] = useState('');
  const [jwt, setJwt] = useState(() => getSavedPinataJwt());
  const [jwtStored, setJwtStored] = useState(() => getSavedPinataJwt() !== '');
  const [uploadPhase, setUploadPhase] = useState<'idle' | 'image' | 'metadata' | 'done'>('idle');
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Snapshot of the details the pinned metadata was built from. If the user
  // edits name/symbol/description afterwards, the pinned metadata is stale
  // and the form falls back to the data-URI metadata until re-uploaded.
  const [uploaded, setUploaded] = useState<{
    imageCid: string;
    metadataCid: string;
    metadataURI: string;
    forName: string;
    forSymbol: string;
    forDescription: string;
    fileName: string;
  } | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  const metadataURI = useMemo(() => {
    // An uploaded image wins over the pasted image URL — but only while the
    // pinned metadata still matches the current details.
    if (
      uploaded &&
      uploaded.forName === name.trim() &&
      uploaded.forSymbol === symbol.trim().toUpperCase() &&
      uploaded.forDescription === description.trim()
    ) {
      return uploaded.metadataURI;
    }
    const meta: Record<string, string> = { name: name.trim(), symbol: symbol.trim().toUpperCase() };
    if (description.trim()) meta.description = description.trim();
    if (imageUrl.trim()) meta.image = imageUrl.trim();
    meta.launchpad = 'Skippers Launchpad';
    return `data:application/json,${encodeURIComponent(JSON.stringify(meta))}`;
  }, [name, symbol, description, imageUrl, uploaded]);

  const uploadedStale =
    uploaded !== null &&
    (uploaded.forName !== name.trim() ||
      uploaded.forSymbol !== symbol.trim().toUpperCase() ||
      uploaded.forDescription !== description.trim());

  function revokePreview() {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setImagePreview(null);
  }

  function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow picking the same file again
    setUploadError(null);
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setUploadError('That file is not an image. Pick a PNG, JPG, GIF or WebP file.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setUploadError(`Image is too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Max 5 MB.`);
      return;
    }
    revokePreview();
    const url = URL.createObjectURL(file);
    previewUrlRef.current = url;
    setImageFile(file);
    setImagePreview(url);
    setUploaded(null); // a new file invalidates any previous upload
    setUploadPhase('idle');
  }

  function saveJwt() {
    const value = jwtInput.trim();
    if (!value) return;
    savePinataJwt(value);
    setJwt(value);
    setJwtInput('');
    setJwtStored(true);
  }

  function clearJwt() {
    clearPinataJwt();
    setJwt('');
    setJwtInput('');
    setJwtStored(false);
  }

  async function uploadToPinata() {
    if (!imageFile || !jwt) return;
    setUploadError(null);
    setUploadPhase('image');
    try {
      const img = await pinFileToIPFS(jwt, imageFile);
      setUploadPhase('metadata');
      const meta: Record<string, string> = { name: name.trim(), symbol: symbol.trim().toUpperCase() };
      if (description.trim()) meta.description = description.trim();
      meta.image = `ipfs://${img.cid}`;
      meta.launchpad = 'Skippers Launchpad';
      const pinned = await pinJSONToIPFS(jwt, meta, `${name.trim() || 'token'}-metadata.json`);
      setUploaded({
        imageCid: img.cid,
        metadataCid: pinned.cid,
        metadataURI: `ipfs://${pinned.cid}`,
        forName: name.trim(),
        forSymbol: symbol.trim().toUpperCase(),
        forDescription: description.trim(),
        fileName: imageFile.name,
      });
      setUploadPhase('done');
      revokePreview(); // uploaded — the local preview object URL is no longer needed
    } catch (e: unknown) {
      setUploadError(e instanceof Error ? e.message : 'Upload failed.');
      setUploadPhase('idle');
    }
  }

  const uploading = uploadPhase === 'image' || uploadPhase === 'metadata';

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

  // Revoke the local preview object URL if the component unmounts mid-pick.
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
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
            <label>Or upload an image from your device (optional, via Pinata IPFS)</label>
            <input type="file" accept="image/*" onChange={onPickFile} disabled={uploading} />
            <div className="hint">
              Opens the file picker on PC, or the gallery/camera on your phone. Image only, max 5 MB.
              If you upload a file, it wins over the Image URL above.
            </div>
            {imagePreview && (
              <img src={imagePreview} alt="Selected token icon preview" className="thumb" />
            )}
            {imageFile && !uploaded && (
              <div className="small muted" style={{ marginTop: 6 }}>
                Selected: {imageFile.name} ({(imageFile.size / 1024).toFixed(0)} KB)
              </div>
            )}
            {uploaded && !uploadedStale && (
              <div className="banner ok" style={{ marginTop: 10, marginBottom: 0 }}>
                <div>
                  <strong>Uploaded to IPFS.</strong>
                  <div className="small">
                    Image{' '}
                    <a href={`https://ipfs.io/ipfs/${uploaded.imageCid}`} target="_blank" rel="noreferrer">
                      ipfs://{uploaded.imageCid}
                    </a>
                  </div>
                  <div className="small">
                    Metadata{' '}
                    <a href={`https://ipfs.io/ipfs/${uploaded.metadataCid}`} target="_blank" rel="noreferrer">
                      ipfs://{uploaded.metadataCid}
                    </a>
                  </div>
                  <div className="small muted">The token will point at this metadata instead of a data URI.</div>
                </div>
              </div>
            )}
            {uploadedStale && (
              <p className="error small" style={{ marginTop: 8 }}>
                Token details changed after the upload — the pinned metadata no longer matches. Upload
                again below, or the token will use the current details as a data URI instead.
              </p>
            )}
            {uploadError && <p className="error small" style={{ marginTop: 8 }}>{uploadError}</p>}
            <div className="row" style={{ marginTop: 10 }}>
              <button
                className="btn"
                onClick={uploadToPinata}
                disabled={!imageFile || !jwt || uploading}
              >
                {uploadPhase === 'image'
                  ? 'Uploading image…'
                  : uploadPhase === 'metadata'
                    ? 'Pinning metadata…'
                    : uploaded && !uploadedStale
                      ? 'Re-upload to Pinata'
                      : 'Upload to Pinata'}
              </button>
              {imageFile && (
                <button
                  className="btn"
                  onClick={() => {
                    setImageFile(null);
                    setUploaded(null);
                    setUploadPhase('idle');
                    setUploadError(null);
                    revokePreview();
                  }}
                  disabled={uploading}
                >
                  Remove file
                </button>
              )}
            </div>
            {!jwt && imageFile && (
              <p className="error small" style={{ marginTop: 8 }}>
                Save your Pinata API key below first — the upload button needs it.
              </p>
            )}
          </div>
          <div className="field">
            <label>Pinata API key (JWT) — only needed if you upload an image</label>
            <input
              type="password"
              autoComplete="off"
              value={jwtInput}
              onChange={(e) => setJwtInput(e.target.value)}
              placeholder="Paste your Pinata JWT here (starts with eyJ…)"
            />
            <div className="hint">
              Create a free account at{' '}
              <a href="https://pinata.cloud" target="_blank" rel="noreferrer">
                pinata.cloud
              </a>
              , then API Keys → New Key with pinning permission, and paste the JWT here. It is stored
              only in this browser (localStorage) and sent only to api.pinata.cloud — never to any
              server, file, or other address.
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn" onClick={saveJwt} disabled={!jwtInput.trim()}>
                Save key in this browser
              </button>
              {jwtStored && (
                <button className="btn danger" onClick={clearJwt}>
                  Clear saved key
                </button>
              )}
              {jwtStored && <span className="pill ok">Key saved in this browser</span>}
            </div>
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
            Metadata is stored as a data URI on-chain, unless you upload an image to Pinata — then
            the metadata is pinned to IPFS and the token points at ipfs://…. A first buy is done
            after creation from the token page (it settles in WETH — wrap test ETH to WETH first if
            needed).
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
            <dt>Metadata storage</dt>
            <dd>{metadataURI.startsWith('ipfs://') ? 'IPFS (pinned via Pinata)' : 'Data URI (on-chain)'}</dd>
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
                setImageFile(null);
                setUploaded(null);
                setUploadPhase('idle');
                setUploadError(null);
                revokePreview();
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
