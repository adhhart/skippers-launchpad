// Chain + deployment constants for Skippers Launchpad.
// Source: @ammora-protocol/sdk@0.3.9 `giwaSepoliaAutoRouteDeployment`
// (slot v4-auto-route-20260917), verified live 2026-11-29 (block 42598421).
// All testnet. No monetary value.
import type { Address } from 'viem';

export const GIWA_SEPOLIA = {
  id: 91342,
  name: 'GIWA Sepolia',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['https://sepolia-rpc.giwa.io'] } },
  blockExplorers: {
    default: { name: 'GIWA Explorer', url: 'https://sepolia-explorer.giwa.io' },
  },
} as const;

export const RPC_URL = 'https://sepolia-rpc.giwa.io';
export const EXPLORER_URL = 'https://sepolia-explorer.giwa.io';

export const CORE = {
  configRegistry: '0x6d043014972b87406C4757a5f2d655A24e0b0aF9' as Address,
  launchFactory: '0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA' as Address,
  graduationAdapter: '0xF1A0f23036Aae88EEcecd1D9205Dd78c388fe263' as Address,
  feePolicy: '0x17B44C14F640fD429740FA3220f47a567c62725C' as Address,
  // Route-policy registry: MUST match what the factory itself reports via
  // routePolicyRegistry() — the previously pinned address (0xCCa3…)
  // reverted on registrar(factory). Verified live 2026-11-29:
  // factory.routePolicyRegistry() = 0xADD644Af3a868Ef4165e04CA5eac280ab5819bE3
  // and registrar(factory) on it returns 0x0000…0001 (non-zero = bound).
  routePolicyRegistry: '0xADD644Af3a868Ef4165e04CA5eac280ab5819bE3' as Address,
} as const;

export const WETH = '0x4200000000000000000000000000000000000006' as Address;
export const FACTORY = CORE.launchFactory;
export const REGISTRY = CORE.configRegistry;
export const DEPLOYMENT_START_BLOCK = 36220000n;
export const DEPLOYMENT_SLOT = 'v4-auto-route-20260917';

// Config policy (verified live 2026-11-29):
// - Config #10: enabled, quote WETH, 9 decimals, totalSupply 2,000,000 tokens,
//   poolCreationFee 0, migrationQuoteThreshold 0.0005 WETH, migrationBaseThreshold 0,
//   migrationMode 0 (concentrated), creatorShare 80%, cliff fee 125 bps.
//   Config hash 0xec0f91c5bf2943454abdc139170e5ea204a38fc1e102541a6a27224ec881a293.
// - Config #6: QUARANTINED. enabled=false on-chain, hash
//   0x6048908774397e0691bb0e19f72dabb790eb0d892d6081d3622b39e7f738e667
//   (the exact hash the Ammora docs quarantine). Never usable for new launches.
export const DEFAULT_CONFIG_ID = 10n;
export const QUARANTINED_CONFIG_IDS = [6n];
export const QUARANTINED_CONFIG_HASH =
  '0x6048908774397e0691bb0e19f72dabb790eb0d892d6081d3622b39e7f738e667'.toLowerCase();

// How far back Discover scans LaunchCreated events (GIWA RPC rejects wide
// eth_getLogs ranges; 5k-block chunks verified working).
export const DISCOVER_WINDOW_BLOCKS = 200_000n;
export const DISCOVER_CHUNK_BLOCKS = 5_000n;
export const DISCOVER_MAX_LAUNCHES = 40;

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as Address;

export function explorerTx(hash: string): string {
  return `${EXPLORER_URL}/tx/${hash}`;
}
export function explorerAddress(address: string): string {
  return `${EXPLORER_URL}/address/${address}`;
}
export function shortAddress(address: string): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}
