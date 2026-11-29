// Read-only chain layer for Skippers Launchpad (GIWA Sepolia, Ammora SDK 0.3.9).
// Nothing in this module signs or sends. Write paths live in lib/wallet.ts and
// are only executed from explicit user clicks in the browser.
import {
  createPublicClient,
  http,
  parseAbiItem,
  erc20Abi,
  formatUnits,
  type Address,
  type PublicClient,
} from 'viem';
import {
  verifyAmmoraV4CoreAtBlock,
  getAmmoraV4NextConfigId,
  getAmmoraV4ConfigAtBlock,
  AmmoraV4LaunchCurveClient,
  buildCreateAmmoraV4Launch,
  parseAmmoraV4LaunchCreatedReceipt,
  feeVaultAbi,
  type AmmoraV4ConfigSnapshot,
  type AmmoraV4LaunchCurveState,
} from '@ammora-protocol/sdk';
import {
  GIWA_SEPOLIA,
  RPC_URL,
  CORE,
  WETH,
  FACTORY,
  REGISTRY,
  DEFAULT_CONFIG_ID,
  QUARANTINED_CONFIG_IDS,
  QUARANTINED_CONFIG_HASH,
  DISCOVER_WINDOW_BLOCKS,
  DISCOVER_CHUNK_BLOCKS,
  DISCOVER_MAX_LAUNCHES,
  ZERO_ADDRESS,
} from './chain';

export type { AmmoraV4ConfigSnapshot, AmmoraV4LaunchCurveState };

let _publicClient: PublicClient | null = null;
export function getPublicClient(): PublicClient {
  if (!_publicClient) {
    _publicClient = createPublicClient({
      chain: GIWA_SEPOLIA,
      transport: http(RPC_URL, { timeout: 30_000 }),
    });
  }
  return _publicClient;
}

export const CURVE_STATUS_LABEL = ['Uninitialized', 'Active', 'ReadyToMigrate', 'Migrated'] as const;

export interface ConfigReadiness {
  snapshot: AmmoraV4ConfigSnapshot;
  usable: boolean;
  reasons: string[];
}

export async function readConfig(
  client: PublicClient,
  configId: bigint,
  blockNumber: bigint,
): Promise<ConfigReadiness> {
  const snapshot = await getAmmoraV4ConfigAtBlock(client, REGISTRY, configId, blockNumber);
  const reasons: string[] = [];
  if (QUARANTINED_CONFIG_IDS.includes(configId)) {
    reasons.push(`Config #${configId} is quarantined by Ammora (affected curve).`);
  }
  if (snapshot.configHash.toLowerCase() === QUARANTINED_CONFIG_HASH) {
    reasons.push('Config hash matches the quarantined Config #6 hash.');
  }
  if (!snapshot.enabled) reasons.push(`Config #${configId} is disabled on-chain.`);
  if (snapshot.config.migrationMode !== 0) {
    reasons.push(`Migration mode ${snapshot.config.migrationMode} is not concentrated (0).`);
  }
  if (snapshot.config.quoteToken.toLowerCase() !== WETH.toLowerCase()) {
    reasons.push('Quote token is not WETH.');
  }
  if (snapshot.config.migrationBaseThreshold !== 0n) {
    reasons.push('migrationBaseThreshold is not 0 — derived graduation reserves need review.');
  }
  return { snapshot, usable: reasons.length === 0, reasons };
}

export async function readDefaultConfig(client: PublicClient) {
  const block = await client.getBlockNumber();
  return { block, ...(await readConfig(client, DEFAULT_CONFIG_ID, block)) };
}

export async function verifyDeployment(client: PublicClient) {
  const block = await client.getBlockNumber();
  const chainId = await client.getChainId();
  const verified = await verifyAmmoraV4CoreAtBlock(client, CORE, block);
  const nextConfigId = await getAmmoraV4NextConfigId(client, REGISTRY, block);
  return { block, chainId, verified, nextConfigId };
}

/** verifyCore: the SDK's core verification throws on a mismatch, so a clean
 * return means the pinned addresses match the chain. Returns match + block. */
export async function verifyCore(client: PublicClient) {
  const block = await client.getBlockNumber();
  const verified = await verifyAmmoraV4CoreAtBlock(client, CORE, block);
  const match =
    verified.addresses.configRegistry.toLowerCase() === REGISTRY.toLowerCase() &&
    verified.addresses.launchFactory.toLowerCase() === FACTORY.toLowerCase() &&
    verified.addresses.graduationAdapter.toLowerCase() === CORE.graduationAdapter.toLowerCase() &&
    verified.addresses.feePolicy.toLowerCase() === CORE.feePolicy.toLowerCase();
  return { match, block: verified.asOfBlock, addresses: verified.addresses };
}

export interface LaunchMeta {
  name: string;
  symbol: string;
  description: string;
  image: string | null;
  rawUri: string;
}

export function parseMetadataURI(uri: string): LaunchMeta {
  const fallback: LaunchMeta = { name: '', symbol: '', description: '', image: null, rawUri: uri };
  if (!uri) return fallback;
  try {
    let jsonText = '';
    if (uri.startsWith('data:application/json;base64,')) {
      jsonText = atob(uri.slice('data:application/json;base64,'.length));
    } else if (uri.startsWith('data:application/json,')) {
      jsonText = decodeURIComponent(uri.slice('data:application/json,'.length));
    } else {
      return fallback; // http(s)/ipfs URIs are fetched by the caller, not here.
    }
    const j = JSON.parse(jsonText);
    return {
      name: typeof j.name === 'string' ? j.name : '',
      symbol: typeof j.symbol === 'string' ? j.symbol : '',
      description: typeof j.description === 'string' ? j.description : '',
      image: typeof j.image === 'string' ? j.image : null,
      rawUri: uri,
    };
  } catch {
    return fallback;
  }
}

export async function fetchHttpMetadata(uri: string): Promise<LaunchMeta> {
  const fallback: LaunchMeta = { name: '', symbol: '', description: '', image: null, rawUri: uri };
  if (uri.startsWith('data:')) return parseMetadataURI(uri);
  let url = uri;
  if (uri.startsWith('ipfs://')) url = `https://ipfs.io/ipfs/${uri.slice(7)}`;
  if (!/^https?:\/\//.test(url)) return fallback;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return fallback;
    const j = await res.json();
    return {
      name: typeof j.name === 'string' ? j.name : '',
      symbol: typeof j.symbol === 'string' ? j.symbol : '',
      description: typeof j.description === 'string' ? j.description : '',
      image: typeof j.image === 'string' ? j.image : null,
      rawUri: uri,
    };
  } catch {
    return fallback;
  }
}

export interface LaunchRecord {
  token: Address;
  curve: Address;
  creator: Address;
  configId: bigint;
  configHash: string;
  metadataURI: string;
  blockNumber: bigint;
  txHash: string;
  meta: LaunchMeta;
  state?: AmmoraV4LaunchCurveState;
}

const LAUNCH_CREATED = parseAbiItem(
  'event LaunchCreated(address indexed token, address indexed curve, address indexed creator, uint256 configId, bytes32 configHash, uint16 protocolVersion, string metadataURI)',
);

export async function listRecentLaunches(
  client: PublicClient,
  onProgress?: (found: number) => void,
): Promise<LaunchRecord[]> {
  const block = await client.getBlockNumber();
  const fromBlock = block - DISCOVER_WINDOW_BLOCKS;
  const launches: LaunchRecord[] = [];
  for (let start = fromBlock; start <= block; start += DISCOVER_CHUNK_BLOCKS) {
    const end = start + DISCOVER_CHUNK_BLOCKS - 1n > block ? block : start + DISCOVER_CHUNK_BLOCKS - 1n;
    const logs = await client.getLogs({
      address: FACTORY,
      event: LAUNCH_CREATED,
      fromBlock: start,
      toBlock: end,
    });
    for (const l of logs) {
      launches.push({
        token: l.args.token as Address,
        curve: l.args.curve as Address,
        creator: l.args.creator as Address,
        configId: l.args.configId as bigint,
        configHash: l.args.configHash as string,
        metadataURI: l.args.metadataURI as string,
        blockNumber: l.blockNumber,
        txHash: l.transactionHash,
        meta: parseMetadataURI(l.args.metadataURI as string),
      });
    }
    onProgress?.(launches.length);
  }
  // Newest first, cap the list. HTTP metadata is enriched lazily by the UI.
  const recent = launches.slice(-DISCOVER_MAX_LAUNCHES).reverse();
  // Enrich curve state (best effort; a failed read leaves state undefined).
  await Promise.all(
    recent.map(async (l) => {
      try {
        l.state = await getCurveState(client, l.curve);
      } catch {
        l.state = undefined;
      }
    }),
  );
  return recent;
}

export function curveClient(client: PublicClient, curve: Address) {
  return new AmmoraV4LaunchCurveClient(client, curve, {
    launchFactory: CORE.launchFactory,
    feePolicy: CORE.feePolicy,
  });
}

export async function getCurveState(
  client: PublicClient,
  curve: Address,
): Promise<AmmoraV4LaunchCurveState> {
  return curveClient(client, curve).getState();
}

export async function getQuote(
  client: PublicClient,
  curve: Address,
  amountIn: bigint,
  baseForQuote: boolean,
) {
  return curveClient(client, curve).quoteExactInput(amountIn, baseForQuote);
}

export async function getMigrationProgress(client: PublicClient, curve: Address) {
  const c = curveClient(client, curve);
  const state = await c.getState();
  return c.getMigrationProgressAtBlock(state.asOfBlock);
}

/** Price of 1 base token in WETH, from a small buy quote (0.001 WETH in). */
export async function getTokenPriceWeth(
  client: PublicClient,
  curve: Address,
): Promise<bigint | null> {
  try {
    const q = await getQuote(client, curve, 1_000_000_000_000_000n, false);
    if (q.amountOut === 0n) return null;
    // price = amountIn / amountOut (WETH per base token, both 18dp vs token dp handled by caller)
    return (1_000_000_000_000_000n * 10n ** 18n) / q.amountOut;
  } catch {
    return null;
  }
}

export async function getErc20Balance(
  client: PublicClient,
  token: Address,
  owner: Address,
): Promise<bigint> {
  return client.readContract({ address: token, abi: erc20Abi, functionName: 'balanceOf', args: [owner] });
}

export async function getErc20Allowance(
  client: PublicClient,
  token: Address,
  owner: Address,
  spender: Address,
): Promise<bigint> {
  return client.readContract({ address: token, abi: erc20Abi, functionName: 'allowance', args: [owner, spender] });
}

export async function getFeeVaultClaimable(
  client: PublicClient,
  feeVault: Address,
  feeToken: Address,
  beneficiary: Address,
  blockNumber?: bigint,
): Promise<bigint> {
  return client.readContract({
    address: feeVault,
    abi: feeVaultAbi,
    functionName: 'claimable',
    args: [feeToken, beneficiary],
    ...(blockNumber ? { blockNumber } : {}),
  });
}

export interface CreateLaunchPlan {
  data: `0x${string}`;
  value: bigint;
  to: Address;
}

export function buildCreateLaunchTx(input: {
  name: string;
  symbol: string;
  metadataURI: string;
  tokenDecimals: number;
  configId: bigint;
  poolCreationFee: bigint;
}): CreateLaunchPlan {
  const { data, value } = buildCreateAmmoraV4Launch(
    {
      name: input.name,
      symbol: input.symbol,
      metadataURI: input.metadataURI,
      creatorMetadataURI: '',
      tokenDecimals: input.tokenDecimals,
    },
    input.configId,
    input.poolCreationFee,
  );
  return { data, value, to: FACTORY };
}

export function parseLaunchReceipt(
  receipt: Parameters<typeof parseAmmoraV4LaunchCreatedReceipt>[0],
) {
  return parseAmmoraV4LaunchCreatedReceipt(receipt, FACTORY);
}

export function formatTokenAmount(raw: bigint, decimals: number, maxDp = 4): string {
  const s = formatUnits(raw, decimals);
  const [int, frac = ''] = s.split('.');
  return frac ? `${int}.${frac.slice(0, maxDp)}` : int;
}

export function formatWeth(raw: bigint, maxDp = 6): string {
  return formatTokenAmount(raw, 18, maxDp);
}

export { ZERO_ADDRESS, WETH };
