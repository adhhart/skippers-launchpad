import { useMemo, useState } from 'react';
import type { LaunchRecord } from '../lib/ammora';
import { CURVE_STATUS_LABEL } from '../lib/ammora';
import { explorerAddress, shortAddress } from '../lib/chain';
import { formatUnits } from 'viem';

export function phaseOf(l: LaunchRecord): string {
  if (!l.state) return 'Unknown';
  return CURVE_STATUS_LABEL[l.state.status] ?? `Status ${l.state.status}`;
}

function progressPct(l: LaunchRecord): number | null {
  if (!l.state) return null;
  const target = l.state.migrationQuoteThreshold;
  if (target === 0n) return null;
  return Number((l.state.quoteReserve * 10000n) / target) / 100;
}

export function Discover({
  launches,
  prices,
  loading,
  error,
  scanned,
  onOpen,
}: {
  launches: LaunchRecord[];
  prices: Record<string, bigint | null>;
  loading: boolean;
  error: string | null;
  scanned: number;
  onOpen: (launch: LaunchRecord) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<'all' | 'active' | 'graduating' | 'migrated'>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return launches.filter((l) => {
      const name = (l.meta.name || '').toLowerCase();
      const sym = (l.meta.symbol || '').toLowerCase();
      if (q && !name.includes(q) && !sym.includes(q) && !l.token.toLowerCase().includes(q)) return false;
      if (filter === 'active') return l.state?.status === 1;
      if (filter === 'graduating') return l.state?.status === 2;
      if (filter === 'migrated') return l.state?.status === 3;
      return true;
    });
  }, [launches, query, filter]);

  return (
    <div>
      <div className="card">
        <div className="row spread">
          <div>
            <h2>Discover launches</h2>
            <p className="muted small" style={{ margin: 0 }}>
              Live token launches from the Ammora V4 LaunchFactory on GIWA Sepolia — newest first.
              This list scans the last 200,000 blocks; older launches are not shown here.
            </p>
          </div>
          <span className="pill accent">GIWA Sepolia · testnet</span>
        </div>
        <div className="row mt">
          <input
            className="search"
            placeholder="Search name, symbol or token address…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
        </div>
        <div className="tabs mt">
          {(['all', 'active', 'graduating', 'migrated'] as const).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
              {f === 'all' ? 'All' : f === 'active' ? 'Active' : f === 'graduating' ? 'Ready to migrate' : 'Migrated'}
            </button>
          ))}
          <button className="btn" onClick={() => window.location.reload()} style={{ marginLeft: 'auto' }}>
            Refresh
          </button>
        </div>
      </div>

      {loading && (
        <div className="card mt">
          <p>Loading launches from GIWA Sepolia… {scanned > 0 ? `(${scanned} events found so far)` : ''}</p>
          <p className="notice">Reading LaunchCreated events in 5,000-block chunks — this can take ~20 seconds.</p>
        </div>
      )}
      {error && (
        <div className="banner bad mt">
          <div>
            <strong>Could not load launches.</strong>
            <div className="small">{error}</div>
            <div className="small">The GIWA RPC may be rate-limited. Wait a moment and press Refresh.</div>
          </div>
        </div>
      )}
      {!loading && !error && filtered.length === 0 && (
        <div className="card mt empty">No launches match this filter in the scanned window.</div>
      )}

      <div className="grid cols-3 mt">
        {filtered.map((l) => {
          const price = prices[l.curve];
          const pct = progressPct(l);
          const sym = l.meta.symbol || '???';
          const name = l.meta.name || shortAddress(l.token);
          return (
            <div key={l.curve} className="card token-card" onClick={() => onOpen(l)}>
              <div className="row spread">
                <span className="sym">{sym}</span>
                <span className={`pill ${l.state?.status === 1 ? 'ok' : l.state?.status === 2 ? 'warn' : ''}`}>
                  {phaseOf(l)}
                </span>
              </div>
              <div className="name">{name}</div>
              <div className="price">
                {price === undefined ? '…' : price === null ? '—' : `${formatUnits(price, 18).slice(0, 12)} WETH`}
                <small> / token</small>
              </div>
              <div className="small muted">
                Config #{l.configId.toString()} · Block {l.blockNumber.toString()}
              </div>
              {pct !== null && (
                <div className="mt">
                  <div className="row spread small">
                    <span>Graduation</span>
                    <span>{pct.toFixed(2)}%</span>
                  </div>
                  <div className="progress">
                    <div style={{ width: `${Math.min(100, pct)}%` }} />
                  </div>
                </div>
              )}
              <div className="small mt">
                Creator{' '}
                <a href={explorerAddress(l.creator)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
                  {shortAddress(l.creator)}
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
