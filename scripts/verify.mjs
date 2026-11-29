// Read-only live verification for Skippers Launchpad.
// No wallet, no signing, no sends. AMMORA_SEND stays 0 (nothing here can send).
import { createPublicClient, http, parseAbiItem } from 'viem';
import {
  giwaSepoliaAutoRouteDeployment as DEPLOYMENT,
  verifyAmmoraV4CoreAtBlock,
  getAmmoraV4NextConfigId,
  getAmmoraV4ConfigAtBlock,
  AmmoraV4LaunchCurveClient,
  launchFactoryAbi,
  feeVaultAbi,
} from '@ammora-protocol/sdk';

const RPC = 'https://sepolia-rpc.giwa.io';
const CHAIN = {
  id: 91342,
  name: 'GIWA Sepolia',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: 'GIWA Explorer', url: 'https://sepolia-explorer.giwa.io' } },
};

const CORE = {
  configRegistry: DEPLOYMENT.contracts.launch.configRegistry,
  launchFactory: DEPLOYMENT.contracts.launch.factory,
  graduationAdapter: DEPLOYMENT.contracts.launch.graduationAdapter,
  feePolicy: DEPLOYMENT.contracts.launch.feePolicy,
};
const WETH = DEPLOYMENT.contracts.tokens.wrappedNative;
const FACTORY = DEPLOYMENT.contracts.launch.factory;
const START_BLOCK = DEPLOYMENT.startBlock; // 36220000n

const client = createPublicClient({ chain: CHAIN, transport: http(RPC, { timeout: 30_000 }) });

const log = (label, value) => console.log(`\n== ${label} ==\n${value}`);

async function main() {
  const block = await client.getBlockNumber();
  const chainId = await client.getChainId();
  log('CHAIN', `chainId=${chainId} latestBlock=${block} rpc=${RPC}`);

  const verified = await verifyAmmoraV4CoreAtBlock(client, CORE, block);
  log('CORE VERIFIED', JSON.stringify({ asOfBlock: verified.asOfBlock.toString(), ...verified.addresses }, null, 2));

  const nextId = await getAmmoraV4NextConfigId(client, CORE.configRegistry, block);
  log('CONFIG COUNT', `nextConfigId=${nextId} (ids 1..${nextId - 1n} exist)`);

  for (const id of [10n, 6n]) {
    try {
      const snap = await getAmmoraV4ConfigAtBlock(client, CORE.configRegistry, id, block);
      const c = snap.config;
      log(`CONFIG #${id}`, JSON.stringify({
        enabled: snap.enabled,
        owner: snap.identity.owner,
        feeClaimer: snap.identity.feeClaimer,
        createdAtBlock: snap.identity.createdAtBlock.toString(),
        configHash: snap.configHash,
        quoteToken: c.quoteToken,
        tokenDecimals: c.tokenDecimals,
        totalSupply: c.totalSupply.toString(),
        poolCreationFeeWei: c.poolCreationFee.toString(),
        migrationQuoteThresholdRaw: c.migrationQuoteThreshold.toString(),
        migrationBaseThresholdRaw: c.migrationBaseThreshold.toString(),
        migrationMode: c.migrationMode,
        partnerRecipient: c.partnerRecipient,
        leftoverReceiver: c.leftoverReceiver,
        creatorShareOfNonProtocolBps: c.creatorShareOfNonProtocolBps,
        cliffFeeBps: c.cliffFeeBps,
        asOfBlock: snap.asOfBlock.toString(),
      }, null, 2));
    } catch (e) {
      log(`CONFIG #${id}`, `READ FAILED: ${e.shortMessage ?? e.message}`);
    }
  }

  // Recent LaunchCreated events (last 200k blocks, chunked in 5k ranges — the
  // GIWA RPC rejects wide eth_getLogs ranges).
  const launchCreated = parseAbiItem(
    'event LaunchCreated(address indexed token, address indexed curve, address indexed creator, uint256 configId, bytes32 configHash, uint16 protocolVersion, string metadataURI)',
  );
  const fromBlock = block - 200_000n;
  const launches = [];
  for (let start = fromBlock; start <= block; start += 5_000n) {
    const end = start + 4_999n > block ? block : start + 4_999n;
    const logs = await client.getLogs({ address: FACTORY, event: launchCreated, fromBlock: start, toBlock: end });
    for (const l of logs) {
      launches.push({
        token: l.args.token, curve: l.args.curve, creator: l.args.creator,
        configId: l.args.configId?.toString(), metadataURI: l.args.metadataURI,
        blockNumber: l.blockNumber.toString(), txHash: l.transactionHash,
      });
    }
  }
  log('RECENT LAUNCHES', `window blocks ${fromBlock}..${block} (${launches.length} launches)\n` +
    launches.slice(-10).map((l) => JSON.stringify(l)).join('\n'));

  // Quote + state on the most recent live curve (fallback: the documented canary curve).
  const canary = '0x2C4e147617Ca14502c438a35a370680494E8BD7B';
  const curveAddr = launches.length ? launches[launches.length - 1].curve : canary;
  const curve = new AmmoraV4LaunchCurveClient(client, curveAddr, {
    launchFactory: CORE.launchFactory, feePolicy: CORE.feePolicy,
  });
  const state = await curve.getState();
  log('CURVE STATE', JSON.stringify({
    curve: curveAddr,
    configId: state.configId.toString(),
    baseToken: state.baseToken,
    quoteToken: state.quoteToken,
    creator: state.creator,
    status: state.status, // 0 uninitialized, 1 active, 2 ReadyToMigrate, 3 migrated
    baseReserve: state.baseReserve.toString(),
    quoteReserve: state.quoteReserve.toString(),
    migrationQuoteThreshold: state.migrationQuoteThreshold.toString(),
    migrationBaseThreshold: state.migrationBaseThreshold.toString(),
    canonicalPool: state.canonicalPool,
    feeVault: state.feeVault,
    partnerRecipient: state.partnerRecipient,
    asOfBlock: state.asOfBlock.toString(),
  }, null, 2));

  const buyAmount = 1_000_000_000_000_000n; // 0.001 WETH raw
  const quote = await curve.quoteExactInput(buyAmount, false); // false = quote -> base (buy)
  log('QUOTE buy 0.001 WETH', JSON.stringify({
    amountIn: quote.amountIn.toString(),
    amountOut: quote.amountOut.toString(),
    amountLeft: quote.amountLeft.toString(),
    fee: quote.fee.toString(),
    asOfBlock: quote.asOfBlock.toString(),
  }, null, 2));

  const progress = await curve.getMigrationProgressAtBlock(state.asOfBlock);
  log('GRADUATION PROGRESS', JSON.stringify({
    ready: progress.ready, migrated: progress.migrated,
    current: progress.current.toString(), target: progress.target.toString(),
    progressBps: progress.progressBps,
    canonicalPool: progress.canonicalPool, asOfBlock: progress.asOfBlock.toString(),
  }, null, 2));

  // FeeVault claimable (read-only) for the curve creator, quote + base token.
  for (const feeToken of [WETH, state.baseToken]) {
    const claimable = await client.readContract({
      address: state.feeVault, abi: feeVaultAbi, functionName: 'claimable',
      args: [feeToken, state.creator], blockNumber: state.asOfBlock,
    });
    log('FEEVAULT claimable', `feeToken=${feeToken} beneficiary(creator)=${state.creator} claimable=${claimable.toString()}`);
  }
}

main().catch((e) => { console.error('VERIFY FAILED:', e.shortMessage ?? e.message); process.exit(1); });
