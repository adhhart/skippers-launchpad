import { CORE, WETH, FACTORY, REGISTRY, DEFAULT_CONFIG_ID, DEPLOYMENT_SLOT } from '../lib/chain';

export function HowItWorks() {
  return (
    <div>
      <div className="card">
        <h2>How Skippers Launchpad works</h2>
        <p>
          A token launchpad on the Ammora protocol (GIWA Sepolia testnet). Everything here uses
          test ETH and test WETH — nothing has monetary value.
        </p>
        <ol>
          <li>
            <strong>Config.</strong> A reusable, immutable recipe: supply, bonding curve, fees,
            graduation threshold, fee recipients. This launchpad uses Config #{DEFAULT_CONFIG_ID.toString()}{' '}
            by default (verified live: enabled, WETH quote, 9 decimals, concentrated graduation).
          </li>
          <li>
            <strong>Create.</strong> The LaunchFactory mints a new token and its bonding curve
            (ALC) together. You are the Creator; gas is test ETH and the pool creation fee is 0
            for Config #{DEFAULT_CONFIG_ID.toString()}.
          </li>
          <li>
            <strong>Trade.</strong> Anyone buys and sells on the bonding curve with WETH. Quotes
            come from the curve itself; swaps are exact-input only, with a 1% default slippage
            cap and exact-amount approvals.
          </li>
          <li>
            <strong>Graduate.</strong> When the curve's quote reserve reaches its threshold, it
            becomes ReadyToMigrate and can be migrated to a concentrated pool (ARL). Migration is
            a separate on-chain step.
          </li>
          <li>
            <strong>Earn.</strong> Trading fees accrue in the launch's FeeVault. Creator and
            Partner each claim their own share; LP fees go to the position NFT owner.
          </li>
        </ol>
      </div>

      <div className="card">
        <h3>Safety notes</h3>
        <ul>
          <li>
            <strong>Config #6 is quarantined.</strong> Ammora's docs quarantine it (it can sell
            all base inventory and fail migration). This app blocks it, and the chain confirms it
            is disabled. Never use it for new launches.
          </li>
          <li>
            <strong>First buys settle in WETH</strong>, not native ETH. Native ETH covers gas
            and the pool creation fee only. Wrap test ETH to WETH before buying.
          </li>
          <li>
            <strong>Quotes expire.</strong> A quote is a snapshot at one block. This app
            re-quotes before every swap and caps slippage at 1%.
          </li>
          <li>
            <strong>Approvals are exact amounts</strong>, never unlimited.
          </li>
          <li>
            This app never holds keys or sends anything on its own. Every transaction is built as
            a preview and only sent after you confirm it in your wallet.
          </li>
        </ul>
      </div>

      <div className="card">
        <h3>Deployment (verified live)</h3>
        <dl className="kv">
          <dt>Network</dt>
          <dd>GIWA Sepolia · chain 91342 · testnet</dd>
          <dt>Deployment slot</dt>
          <dd>{DEPLOYMENT_SLOT} (Ammora SDK 0.3.9, auto-route V4)</dd>
          <dt>LaunchFactory</dt>
          <dd className="mono">{FACTORY}</dd>
          <dt>ConfigRegistry</dt>
          <dd className="mono">{REGISTRY}</dd>
          <dt>FeePolicy</dt>
          <dd className="mono">{CORE.feePolicy}</dd>
          <dt>GraduationAdapter</dt>
          <dd className="mono">{CORE.graduationAdapter}</dd>
          <dt>WETH (quote asset)</dt>
          <dd className="mono">{WETH}</dd>
        </dl>
        <p className="notice mt">
          Docs:{' '}
          <a href="https://docs.ammora.org/#launchpad-builder" target="_blank" rel="noreferrer">
            Build a launchpad
          </a>{' '}
          ·{' '}
          <a href="https://ammora-docs.vercel.app/guides/launchpad" target="_blank" rel="noreferrer">
            Launchpad guide (SDK 0.3.9)
          </a>
        </p>
      </div>
    </div>
  );
}
