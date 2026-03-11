import { NextRequest, NextResponse } from 'next/server';
import { ApiPromise, WsProvider } from '@polkadot/api';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';
import { blockedNeighborsForNode, type NetworkPolicyLike } from '../../lib/network-policy';

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_URL || 'http://localhost:3001';
const INSPECTOR_TIMEOUT_MS = 3000;

const DEV_SIGNERS: Array<{ name: string; uri: string }> = [
  { name: 'Alice', uri: '//Alice' },
  { name: 'Bob', uri: '//Bob' },
  { name: 'Charlie', uri: '//Charlie' },
  { name: 'Dave', uri: '//Dave' },
  { name: 'Eve', uri: '//Eve' },
  { name: 'Ferdie', uri: '//Ferdie' },
  { name: 'Alice Stash', uri: '//Alice//stash' },
  { name: 'Bob Stash', uri: '//Bob//stash' },
];

interface RpcResponse<T> {
  result: T;
  error?: {
    code: number;
    message: string;
  };
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

function abortError(reason: string): DOMException {
  return new DOMException(reason, 'AbortError');
}

function createTimeoutSignal(parent: AbortSignal, timeoutMs: number) {
  const controller = new AbortController();

  const abort = (reason: string) => {
    if (!controller.signal.aborted) {
      controller.abort(abortError(reason));
    }
  };

  const onParentAbort = () => abort('Inspector request was aborted.');
  if (parent.aborted) {
    onParentAbort();
  } else {
    parent.addEventListener('abort', onParentAbort, { once: true });
  }

  const timeoutId = setTimeout(() => {
    abort(`Inspector request timed out after ${timeoutMs}ms.`);
  }, timeoutMs);

  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeoutId);
      parent.removeEventListener('abort', onParentAbort);
    },
  };
}

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`HTTP ${response.status} ${response.statusText}: ${errorText}`);
  }

  return response.json();
}

async function filterBlockedPeers(
  nodeName: string,
  nodeInfo: Awaited<ReturnType<typeof fetchNodeInfo>>,
  signal: AbortSignal,
) {
  const policyResponse = await fetchJson<{ policies: NetworkPolicyLike[] }>(
    `${ORCHESTRATOR_URL}/network/policies`,
    signal,
  ).catch(() => ({ policies: [] }));

  const blockedNeighbors = Array.from(new Set(blockedNeighborsForNode(nodeName, policyResponse.policies)));
  if (blockedNeighbors.length === 0 || nodeInfo.connectedPeers.length === 0) {
    return nodeInfo;
  }

  const blockedPeerIds = new Set(
    (
      await Promise.all(
        blockedNeighbors.map((blockedNode) =>
          fetchJson<string>(`${ORCHESTRATOR_URL}/nodes/${blockedNode}/local-peer-id`, signal).catch(() => null),
        ),
      )
    ).filter((peerId): peerId is string => Boolean(peerId)),
  );

  if (blockedPeerIds.size === 0) {
    return nodeInfo;
  }

  const connectedPeers = nodeInfo.connectedPeers.filter((peer) => !blockedPeerIds.has(peer.peerId));

  return {
    ...nodeInfo,
    health: {
      ...nodeInfo.health,
      peers: connectedPeers.length,
    },
    connectedPeers,
  };
}

async function callRpc<T>(
  endpoint: string,
  method: string,
  signal: AbortSignal,
  params: unknown[] = [],
): Promise<T> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method,
      params,
    }),
    cache: 'no-store',
    signal,
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} ${response.statusText}`);
  }

  const data: RpcResponse<T> = await response.json();
  if (data.error) {
    throw new Error(data.error.message);
  }

  return data.result;
}

async function fetchNodeInfo(nodeName: string, signal: AbortSignal) {
  const endpoint = `http://${nodeName}.blockchain-playground.svc.cluster.local:9944`;

  const [name, chain, version, localPeerId, health, header, peers, blockHash] = await Promise.all([
    callRpc<string>(endpoint, 'system_name', signal),
    callRpc<string>(endpoint, 'system_chain', signal),
    callRpc<string>(endpoint, 'system_version', signal),
    callRpc<string>(endpoint, 'system_localPeerId', signal),
    callRpc<{ peers: number; isSyncing: boolean; shouldHavePeers: boolean }>(endpoint, 'system_health', signal),
    callRpc<{
      number: string;
      parentHash: string;
      stateRoot: string;
      extrinsicsRoot: string;
    }>(endpoint, 'chain_getHeader', signal),
    callRpc<Array<{ peerId: string; roles: string; bestHash: string; bestNumber: number }>>(endpoint, 'system_peers', signal),
    callRpc<string>(endpoint, 'chain_getBlockHash', signal),
  ]);

  return {
    name,
    chain,
    version,
    localPeerId,
    health: {
      peers: health.peers,
      isSyncing: health.isSyncing,
      shouldHavePeers: health.shouldHavePeers,
    },
    connectedPeers: peers.map((peer) => ({
      peerId: peer.peerId,
      roles: peer.roles,
      bestHash: peer.bestHash,
      bestNumber: peer.bestNumber,
    })),
    latestBlock: {
      number: header.number,
      hash: blockHash,
      parentHash: header.parentHash,
      stateRoot: header.stateRoot,
      extrinsicsRoot: header.extrinsicsRoot,
    },
  };
}

function normalizeWsEndpoint(rawEndpoint: string): string {
  const trimmed = rawEndpoint.trim();
  if (!trimmed) {
    throw new Error('RPC endpoint is required.');
  }

  const endpointWithProtocol = trimmed.includes('://') ? trimmed : `ws://${trimmed}`;
  const url = new URL(endpointWithProtocol);

  if (url.protocol === 'http:') {
    url.protocol = 'ws:';
  } else if (url.protocol === 'https:') {
    url.protocol = 'wss:';
  } else if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
    throw new Error(`Unsupported endpoint protocol: ${url.protocol}`);
  }

  return url.toString();
}

function truncateAddress(address: string): string {
  if (address.length <= 18) return address;
  return `${address.slice(0, 10)}...${address.slice(-6)}`;
}

function toStringValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return value.toString();
  if (typeof value === 'bigint') return value.toString();
  return '0';
}

function normalizeBalanceString(value: unknown): string {
  const raw = toStringValue(value).trim();
  if (!raw) {
    return '0';
  }

  try {
    return BigInt(raw).toString(10);
  } catch {
    return raw;
  }
}

function extractFreeBalance(accountInfoJson: unknown): string {
  if (!accountInfoJson || typeof accountInfoJson !== 'object') {
    return '0';
  }

  const root = accountInfoJson as Record<string, unknown>;
  const data = root.data;
  if (!data || typeof data !== 'object') {
    return '0';
  }

  const accountData = data as Record<string, unknown>;
  if ('free' in accountData) {
    return normalizeBalanceString(accountData.free);
  }

  if ('frozen' in accountData) {
    return normalizeBalanceString(accountData.frozen);
  }

  return '0';
}

async function getTransferAccountOptions(nodeName: string, signal: AbortSignal) {
  const endpoint = normalizeWsEndpoint(`ws://${nodeName}.blockchain-playground.svc.cluster.local:9944`);
  await cryptoWaitReady();

  const provider = new WsProvider(endpoint);
  let api: ApiPromise | null = null;

  const abortPromise = new Promise<never>((_, reject) => {
    const onAbort = () => {
      void provider.disconnect();
      if (api) {
        void api.disconnect();
      }
      reject(signal.reason instanceof Error ? signal.reason : abortError('Inspector request was aborted.'));
    };

    if (signal.aborted) {
      onAbort();
      return;
    }

    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    api = await Promise.race([
      ApiPromise.create({ provider, noInitWarn: true }),
      abortPromise,
    ]);

    const keyring = new Keyring({
      type: 'sr25519',
      ss58Format: api.registry.chainSS58 ?? 42,
    });

    const devAccounts = DEV_SIGNERS.map((signer) => {
      const pair = keyring.addFromUri(signer.uri);
      return {
        ...signer,
        address: pair.address,
      };
    });

    const knownDevByAddress = new Map(devAccounts.map((account) => [account.address, account]));
    const accountEntries = await Promise.race([
      api.query.system.account.entries(),
      abortPromise,
    ]);

    const networkAccountsMap = new Map<string, {
      address: string;
      label: string;
      freeBalance: string;
      isKnownDev: boolean;
    }>();

    for (const [storageKey, accountInfo] of accountEntries) {
      const address = storageKey.args[0]?.toString();
      if (!address) continue;

      const knownDev = knownDevByAddress.get(address);
      const label = knownDev ? `${knownDev.name} (${truncateAddress(address)})` : truncateAddress(address);
      const freeBalance = extractFreeBalance(accountInfo.toJSON());

      networkAccountsMap.set(address, {
        address,
        label,
        freeBalance,
        isKnownDev: Boolean(knownDev),
      });
    }

    for (const dev of devAccounts) {
      if (networkAccountsMap.has(dev.address)) continue;
      networkAccountsMap.set(dev.address, {
        address: dev.address,
        label: `${dev.name} (${truncateAddress(dev.address)})`,
        freeBalance: '0',
        isKnownDev: true,
      });
    }

    const networkAccounts = Array.from(networkAccountsMap.values()).sort((a, b) => {
      if (a.isKnownDev !== b.isKnownDev) {
        return a.isKnownDev ? -1 : 1;
      }
      return a.label.localeCompare(b.label);
    });

    const onChainAddresses = new Set(
      accountEntries
        .map(([storageKey]) => storageKey.args[0]?.toString())
        .filter((address): address is string => Boolean(address)),
    );

    const signerOptions = devAccounts.map((dev) => ({
      uri: dev.uri,
      address: dev.address,
      label: `${dev.name} (${truncateAddress(dev.address)})`,
      isOnChain: onChainAddresses.has(dev.address),
    }));

    return { networkAccounts, signerOptions };
  } finally {
    if (api) {
      await api.disconnect().catch(() => undefined);
    } else {
      await provider.disconnect().catch(() => undefined);
    }
  }
}

export async function GET(request: NextRequest) {
  const nodeName = request.nextUrl.searchParams.get('node')?.trim();
  if (!nodeName) {
    return NextResponse.json({ error: 'Missing node name.' }, { status: 400 });
  }

  const { signal, cleanup } = createTimeoutSignal(request.signal, INSPECTOR_TIMEOUT_MS);

  try {
    const [rawNodeInfo, nodeKeys, reservedPeers, presetKeys, transferOptions] = await Promise.all([
      fetchNodeInfo(nodeName, signal),
      fetchJson<string[]>(`${ORCHESTRATOR_URL}/nodes/${nodeName}/keys`, signal).catch(() => []),
      fetchJson<string[]>(`${ORCHESTRATOR_URL}/nodes/${nodeName}/reserved-peers`, signal).catch(() => []),
      fetchJson<Array<{ name: string; key: string }>>(`${ORCHESTRATOR_URL}/network-keys`, signal).catch(() => []),
      getTransferAccountOptions(nodeName, signal).catch(() => ({
        networkAccounts: [],
        signerOptions: [],
      })),
    ]);
    const nodeInfo = await filterBlockedPeers(nodeName, rawNodeInfo, signal);

    return NextResponse.json({
      nodeInfo,
      nodeKeys,
      reservedPeers,
      presetKeys,
      networkAccounts: transferOptions.networkAccounts,
      signerOptions: transferOptions.signerOptions,
    });
  } catch (error) {
    if (isAbortError(error)) {
      if (request.signal.aborted) {
        return new Response(null, { status: 499 });
      }

      return NextResponse.json(
        { error: `Inspector request timed out after ${INSPECTOR_TIMEOUT_MS / 1000} seconds.` },
        { status: 504 },
      );
    }

    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load node inspector.' },
      { status: 500 },
    );
  } finally {
    cleanup();
  }
}
