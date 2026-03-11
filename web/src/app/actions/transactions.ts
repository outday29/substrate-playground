'use server';

import { ApiPromise, WsProvider } from '@polkadot/api';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady } from '@polkadot/util-crypto';
import type { DispatchError } from '@polkadot/types/interfaces';
import type { ISubmittableResult } from '@polkadot/types/types';

export interface SubmitTransferParams {
  endpoint: string;
  signerUri: string;
  destination: string;
  amount: string;
  waitForFinalization?: boolean;
}

export interface NetworkAccountOption {
  address: string;
  label: string;
  freeBalance: string;
  isKnownDev: boolean;
}

export interface SignerOption {
  uri: string;
  address: string;
  label: string;
  isOnChain: boolean;
}

export interface TransferAccountOptions {
  networkAccounts: NetworkAccountOption[];
  signerOptions: SignerOption[];
}

export interface SubmitTransferResult {
  from: string;
  to: string;
  amount: string;
  extrinsicHash: string;
  status: 'inBlock' | 'finalized';
  blockHash: string;
}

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

function parseAmount(rawAmount: string): bigint {
  const trimmed = rawAmount.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('Amount must be a positive integer in base units.');
  }

  const amount = BigInt(trimmed);
  if (amount <= BigInt(0)) {
    throw new Error('Amount must be greater than zero.');
  }

  return amount;
}

function formatDispatchError(api: ApiPromise, dispatchError: DispatchError): string {
  if (dispatchError.isModule) {
    const decoded = api.registry.findMetaError(dispatchError.asModule);
    const docs = decoded.docs.map((doc) => doc.toString()).join(' ');
    return `${decoded.section}.${decoded.name}: ${docs}`;
  }

  return dispatchError.toString();
}

function resolveDestinationAddress(keyring: Keyring, destination: string): string {
  const trimmed = destination.trim();
  if (!trimmed) {
    throw new Error('Destination account is required.');
  }

  // Convenience for local dev accounts like //Bob.
  if (trimmed.startsWith('//')) {
    return keyring.addFromUri(trimmed).address;
  }

  return trimmed;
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
    return toStringValue(accountData.free);
  }

  // Fallback for runtimes exposing total frozen fields differently.
  if ('frozen' in accountData) {
    return toStringValue(accountData.frozen);
  }

  return '0';
}

export async function getTransferAccountOptions(endpointInput: string): Promise<TransferAccountOptions> {
  const endpoint = normalizeWsEndpoint(endpointInput);
  await cryptoWaitReady();

  const provider = new WsProvider(endpoint);
  const api = await ApiPromise.create({ provider, noInitWarn: true });

  try {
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

    const knownDevByAddress = new Map(devAccounts.map((acc) => [acc.address, acc]));
    const accountEntries = await api.query.system.account.entries();

    const networkAccountsMap = new Map<string, NetworkAccountOption>();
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

    // Ensure known dev signers are visible even if not yet present on-chain.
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

    const signerOptions: SignerOption[] = devAccounts.map((dev) => ({
      uri: dev.uri,
      address: dev.address,
      label: `${dev.name} (${truncateAddress(dev.address)})`,
      isOnChain: onChainAddresses.has(dev.address),
    }));

    return { networkAccounts, signerOptions };
  } finally {
    await api.disconnect();
  }
}

export async function signAndSubmitTransfer(
  params: SubmitTransferParams,
): Promise<SubmitTransferResult> {
  const endpoint = normalizeWsEndpoint(params.endpoint);
  const signerUri = params.signerUri.trim();
  if (!signerUri) {
    throw new Error('Signer URI is required.');
  }

  const amount = parseAmount(params.amount);
  const waitForFinalization = params.waitForFinalization ?? false;

  await cryptoWaitReady();

  const provider = new WsProvider(endpoint);
  const api = await ApiPromise.create({ provider, noInitWarn: true });

  try {
    const keyring = new Keyring({
      type: 'sr25519',
      ss58Format: api.registry.chainSS58 ?? 42,
    });
    const signer = keyring.addFromUri(signerUri);
    const destinationAddress = resolveDestinationAddress(keyring, params.destination);
    const extrinsic = api.tx.balances.transferAllowDeath(destinationAddress, amount.toString());

    const result = await new Promise<SubmitTransferResult>((resolve, reject) => {
      let isSettled = false;
      let unsubscribe: (() => void) | undefined;

      const settle = (cb: () => void) => {
        if (isSettled) return;
        isSettled = true;
        if (unsubscribe) {
          unsubscribe();
        }
        cb();
      };

      extrinsic
        .signAndSend(signer, (txResult: ISubmittableResult) => {
          const dispatchError = txResult.dispatchError;
          if (dispatchError) {
            settle(() => reject(new Error(formatDispatchError(api, dispatchError))));
            return;
          }

          if (txResult.status.isInvalid || txResult.status.isDropped || txResult.status.isUsurped) {
            settle(() => reject(new Error(`Transaction failed with status: ${txResult.status.type}`)));
            return;
          }

          if (waitForFinalization && txResult.status.isFinalized) {
            settle(() =>
              resolve({
                from: signer.address,
                to: destinationAddress,
                amount: amount.toString(),
                extrinsicHash: txResult.txHash.toHex(),
                status: 'finalized',
                blockHash: txResult.status.asFinalized.toHex(),
              }),
            );
            return;
          }

          if (!waitForFinalization && txResult.status.isInBlock) {
            settle(() =>
              resolve({
                from: signer.address,
                to: destinationAddress,
                amount: amount.toString(),
                extrinsicHash: txResult.txHash.toHex(),
                status: 'inBlock',
                blockHash: txResult.status.asInBlock.toHex(),
              }),
            );
          }
        })
        .then((unsub) => {
          unsubscribe = unsub;
          if (isSettled) {
            unsubscribe();
          }
        })
        .catch((error: unknown) => {
          settle(() =>
            reject(error instanceof Error ? error : new Error('Failed to sign and send transaction.')),
          );
        });
    });

    return result;
  } finally {
    await api.disconnect();
  }
}
