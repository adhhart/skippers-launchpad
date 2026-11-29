import { useCallback, useEffect, useState } from 'react';
import {
  getPublicClient,
  listRecentLaunches,
  getTokenPriceWeth,
  verifyCore,
  getCurveState,
  type LaunchRecord,
} from './lib/ammora';
import { REGISTRY, FACTORY, explorerAddress, shortAddress } from './lib/chain';
import { useWallet, WalletButton } from './lib/useWallet';
import { Discover } from './components/Discover';
import { TokenDetail } from './components/TokenDetail';
import { CreateToken } from './components/CreateToken';
import { Revenue } from './components/Revenue';
import { HowItWorks } from './components/HowItWorks';

type View = 'discover' | 'create' | 'revenue' | 'how';

function parseHash(): { view: View; curve?: string } {
  const h = window.location.hash.replace(/^#\/?/, '');
  if (h.startsWith('token/')) return { view: 'discover', curve: h.slice('token/'.length) };
  if (h === 'create') return { view: 'create' };
  if (h === 'revenue') return { view: 'revenue' };
  if (h === 'how') return { view: 'how' };
  return { view: 'discover' };
}

export default function App() {
  const wallet = useWallet();
  const [view, setView] = useState<View>('discover');
  const [selected, setSelected] = useState<LaunchRecord | null>(null);
  const [launches, setLaunches] = useState<LaunchRecord[]>([]);
  const [prices, setPrices] = useState<Record<string, bigint | null>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [scanned, setScanned] = useState(0);
  const [coreOk, setCoreOk] = useState<boolean | null>(null);
  const [coreBlock, setCoreBlock] = useState<bigint | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadLaunches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const client = getPublicClient();
      // Core verification and the launch scan run independently: a failed
      // verification must never blank the Discover list (it happened once
      // when a stale route-policy registry made registrar() revert).
      const v = await verifyCore(client).catch((e: any) => {
        setCoreOk(false);
        console.warn('Core verification failed (non-fatal):', e?.shortMessage ?? e?.message);
        return null;
      });
      if (v) {
        setCoreOk(v.match);
        setCoreBlock(v.block);
      }
      const list = await listRecentLaunches(client, (n) => setScanned(n));
      setLaunches(list);
      const entries = await Promise.all(
        list.map(async (l) => [l.curve, await getTokenPriceWeth(client, l.curve)] as const),
      );
      setPrices(Object.fromEntries(entries));
    } catch (e: any) {
      setError(e?.shortMessage ?? e?.message ?? 'Failed to load launches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLaunches();
  }, [loadLaunches]);

  // Hash routing for token detail (e.g. after a creation).
  useEffect(() => {
    const applyHash = async () => {
      const { curve } = parseHash();
      if (!curve) {
        setSelected(null);
        return;
      }
      const found = launches.find((l) => l.curve.toLowerCase() === curve.toLowerCase());
      if (found) {
        setSelected(found);
        return;
      }
      // Not in the recent window: build the record from on-chain state.
      setDetailLoading(true);
      try {
        const client = getPublicClient();
        const state = await getCurveState(client, curve as `0x${string}`);
        setSelected({
          token: state.baseToken,
          curve: curve as `0x${string}`,
          creator: state.creator,
          configId: state.configId,
          configHash: '',
          metadataURI: '',
          blockNumber: 0n,
          txHash: '',
          meta: { name: '', symbol: '', description: '', image: null, rawUri: '' },
          state,
        });
      } catch {
        setSelected(null);
      } finally {
        setDetailLoading(false);
      }
    };
    applyHash();
    window.addEventListener('hashchange', applyHash);
    return () => window.removeEventListener('hashchange', applyHash);
  }, [launches]);

  const openLaunch = (l: LaunchRecord) => {
    window.location.hash = `#/token/${l.curve}`;
    setSelected(l);
  };

  const goView = (v: View) => {
    setSelected(null);
    window.location.hash = `#/${v === 'discover' ? '' : v}`;
    setView(v);
  };

  const tabs: [View, string][] = [
    ['discover', 'Discover'],
    ['create', 'Create token'],
    ['revenue', 'Revenue'],
    ['how', 'How it works'],
  ];

  return (
    <div>
      <header>
        <div className="container" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22 }}>Skippers Launchpad</h1>
            <p className="muted small" style={{ margin: '2px 0 0' }}>
              Token launches on Ammora · GIWA Sepolia testnet
            </p>
          </div>
          <WalletButton wallet={wallet} />
        </div>
      </header>

      <main className="container">
        {coreOk === false && (
          <div className="banner bad">
            <div>
              <strong>Deployment mismatch.</strong> The on-chain Ammora core does not match the
              pinned addresses this app was built against. Trading and creation are disabled until
              this is resolved.
            </div>
          </div>
        )}
        {coreOk === true && (
          <div className="banner ok">
            <div className="small">
              Ammora V4 core verified on-chain (block {coreBlock?.toString()}). Registry{' '}
              <a href={explorerAddress(REGISTRY)} target="_blank" rel="noreferrer">
                {shortAddress(REGISTRY)}
              </a>{' '}
              · Factory{' '}
              <a href={explorerAddress(FACTORY)} target="_blank" rel="noreferrer">
                {shortAddress(FACTORY)}
              </a>
            </div>
          </div>
        )}

        <div className="tabs" style={{ marginTop: 16 }}>
          {tabs.map(([v, label]) => (
            <button
              key={v}
              className={view === v && !selected ? 'active' : ''}
              onClick={() => goView(v)}
            >
              {label}
            </button>
          ))}
          <span className="muted small" style={{ marginLeft: 'auto' }}>
            {launches.length} launches in the scanned window
          </span>
        </div>

        <div style={{ marginTop: 16 }}>
          {detailLoading && <div className="card">Loading token…</div>}
          {selected && !detailLoading && (
            <TokenDetail
              launch={selected}
              wallet={wallet}
              onBack={() => {
                setSelected(null);
                window.location.hash = '#/';
              }}
            />
          )}
          {!selected && !detailLoading && view === 'discover' && (
            <Discover
              launches={launches}
              prices={prices}
              loading={loading}
              error={error}
              scanned={scanned}
              onOpen={openLaunch}
            />
          )}
          {!selected && view === 'create' && <CreateToken wallet={wallet} />}
          {!selected && view === 'revenue' && <Revenue wallet={wallet} />}
          {!selected && view === 'how' && <HowItWorks />}
        </div>

        <footer className="container muted small" style={{ paddingBottom: 32 }}>
          <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '32px 0 16px' }} />
          Skippers Launchpad — built for the Ammora Builder Mission (Season 2). GIWA Sepolia
          testnet only: test ETH and test WETH have no monetary value. This app never holds keys;
          every transaction is signed by you in your own wallet. Config #6 is quarantined and
          blocked by design.
        </footer>
      </main>
    </div>
  );
}
