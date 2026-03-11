'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import GraphCanvas, { ViewMode } from './components/GraphCanvas';
import CreateNodeModal from "./components/CreateNodeModal";
import InsertKeysModal from "./components/InsertKeysModal";
import { X, Plus, Activity, AlertCircle, LayoutDashboard, Network, WifiOff, Timer, ArrowDownUp, Trash2, ShieldCheck, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { deleteNode, fetchNodes, type NetworkKey, type OrchestratorNode } from './actions/orchestrator';
import ValidatorManager from './components/ValidatorManager';
import { blockConnectivity, deleteNetworkPolicy, clearAllPolicies, listNetworkPolicies, type NetworkPolicy } from './actions/network';
import type { NodeInfo } from './actions/node-rpc';
import {
  signAndSubmitTransfer,
  type NetworkAccountOption,
  type SignerOption,
  type SubmitTransferResult,
} from './actions/transactions';

type BalanceUnit = 'base' | 'unit';

const UNIT_BASE = BigInt('1000000000000');
const DEFAULT_TRANSFER_AMOUNT_BASE = '1000000000000';

interface InspectorPayload {
  nodeInfo: NodeInfo;
  nodeKeys: string[];
  reservedPeers: string[];
  presetKeys: NetworkKey[];
  networkAccounts: NetworkAccountOption[];
  signerOptions: SignerOption[];
}

function formatBalanceValue(rawBalance: string, balanceUnit: BalanceUnit): string {
  const normalized = rawBalance.trim();
  if (!normalized || !/^\d+$/.test(normalized)) {
    return rawBalance;
  }

  const value = BigInt(normalized);

  if (balanceUnit === 'base') {
    return value.toLocaleString('en-US');
  }

  const whole = value / UNIT_BASE;
  const fraction = value % UNIT_BASE;
  const fractionText = fraction.toString().padStart(12, '0').replace(/0+$/, '').slice(0, 4);

  return fractionText ? `${whole.toLocaleString('en-US')}.${fractionText} UNIT` : `${whole.toLocaleString('en-US')} UNIT`;
}

function parseBaseAmountInput(rawAmount: string, allowZero = false): string {
  const trimmed = rawAmount.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new Error('Amount must be a positive integer in base units.');
  }

  const amount = BigInt(trimmed);
  if (!allowZero && amount <= BigInt(0)) {
    throw new Error('Amount must be greater than zero.');
  }

  return amount.toString();
}

function parseUnitAmountInput(rawAmount: string, allowZero = false): string {
  const trimmed = rawAmount.trim();
  const match = trimmed.match(/^(\d+)(?:\.(\d{0,12}))?$/);
  if (!match) {
    throw new Error('Amount must be a positive number in UNIT with up to 12 decimal places.');
  }

  const [, wholePart, fractionalPart = ''] = match;
  const whole = BigInt(wholePart);
  const fractional = fractionalPart.padEnd(12, '0');
  const amount = whole * UNIT_BASE + BigInt(fractional || '0');

  if (!allowZero && amount <= BigInt(0)) {
    throw new Error('Amount must be greater than zero.');
  }

  return amount.toString();
}

function formatUnitAmountInput(rawAmountBase: string): string {
  const normalized = parseBaseAmountInput(rawAmountBase, true);
  const value = BigInt(normalized);
  const whole = value / UNIT_BASE;
  const fraction = value % UNIT_BASE;
  const fractionText = fraction.toString().padStart(12, '0').replace(/0+$/, '');

  return fractionText ? `${whole.toString()}.${fractionText}` : whole.toString();
}

export default function Home() {
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [validatorSelectedNode, setValidatorSelectedNode] = useState<string>('');
  const [isAddNodeModalOpen, setIsAddNodeModalOpen] = useState(false);
  const [isInsertKeysModalOpen, setIsInsertKeysModalOpen] = useState(false);

  const [nodeInfo, setNodeInfo] = useState<NodeInfo | null>(null);
  const [isFetchingInfo, setIsFetchingInfo] = useState(false);
  const [isRefreshingInspector, setIsRefreshingInspector] = useState(false);
  const [nodeKeys, setNodeKeys] = useState<string[]>([]);
  const [, setIsFetchingKeys] = useState(false);

  const [presetKeys, setPresetKeys] = useState<NetworkKey[]>([]);

  const [reservedPeers, setReservedPeers] = useState<string[]>([]);

  // Trigger to force GraphCanvas to reload
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  // Deletion modal state
  const [nodeToDelete, setNodeToDelete] = useState<string | null>(null);
  const [isDeletingNode, setIsDeletingNode] = useState(false);

  // Transaction submission state
  const [signerUri, setSignerUri] = useState('//Alice');
  const [destination, setDestination] = useState('');
  const [amount, setAmount] = useState(DEFAULT_TRANSFER_AMOUNT_BASE);
  const [isSubmittingTx, setIsSubmittingTx] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [txResult, setTxResult] = useState<SubmitTransferResult | null>(null);

  const [networkAccounts, setNetworkAccounts] = useState<NetworkAccountOption[]>([]);
  const [signerOptions, setSignerOptions] = useState<SignerOption[]>([]);
  const [isFetchingAccounts, setIsFetchingAccounts] = useState(false);
  const [balanceUnit, setBalanceUnit] = useState<BalanceUnit>('base');
  const inspectorRequestRef = useRef<AbortController | null>(null);
  const inspectorRequestIdRef = useRef(0);
  const previousBalanceUnitRef = useRef<BalanceUnit>('base');

  const loadSelectedNodeData = useCallback(async (
    nodeName: string,
    {
      showLoading = false,
      showRefreshing = false,
      refreshGraph = false,
    }: {
      showLoading?: boolean;
      showRefreshing?: boolean;
      refreshGraph?: boolean;
    } = {},
  ) => {
    inspectorRequestRef.current?.abort();
    const controller = new AbortController();
    inspectorRequestRef.current = controller;
    const requestId = inspectorRequestIdRef.current + 1;
    inspectorRequestIdRef.current = requestId;

    if (showLoading) setIsFetchingInfo(true);
    if (showRefreshing) setIsRefreshingInspector(true);
    if (showLoading) setIsFetchingKeys(true);
    setIsFetchingAccounts(true);

    try {
      const response = await fetch(`/api/node-inspector?node=${encodeURIComponent(nodeName)}`, {
        cache: 'no-store',
        signal: controller.signal,
      });

      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(body?.error ?? 'Failed to load node inspector.');
      }

      const payload = await response.json() as InspectorPayload;
      if (controller.signal.aborted || inspectorRequestIdRef.current !== requestId) {
        return;
      }

      setNodeInfo(payload.nodeInfo);
      setNodeKeys(payload.nodeKeys);
      setReservedPeers(payload.reservedPeers);
      setPresetKeys(payload.presetKeys);
      setNetworkAccounts(payload.networkAccounts);
      setSignerOptions(payload.signerOptions);

      setSignerUri((current) => {
        if (payload.signerOptions.some((option) => option.uri === current)) {
          return current;
        }
        return payload.signerOptions[0]?.uri ?? '//Alice';
      });

      setDestination((current) => {
        if (payload.networkAccounts.some((account) => account.address === current)) {
          return current;
        }
        return payload.networkAccounts[0]?.address ?? '';
      });

      if (refreshGraph) {
        setRefreshTrigger((prev) => prev + 1);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        return;
      }

      console.error('Failed to load node inspector', error);
      if (showLoading) {
        setNodeInfo(null);
        setNodeKeys([]);
        setReservedPeers([]);
        setPresetKeys([]);
        setNetworkAccounts([]);
        setSignerOptions([]);
      }
    } finally {
      if (inspectorRequestRef.current === controller) {
        inspectorRequestRef.current = null;
      }
      if (inspectorRequestIdRef.current !== requestId) {
        return;
      }
      if (showLoading) setIsFetchingInfo(false);
      if (showRefreshing) setIsRefreshingInspector(false);
      if (showLoading) setIsFetchingKeys(false);
      setIsFetchingAccounts(false);
    }
  }, []);

  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval>;

    if (selectedNode) {
      setTxError(null);
      setTxResult(null);
      setNetworkAccounts([]);
      setSignerOptions([]);
      setDestination('');
      void loadSelectedNodeData(selectedNode, {
        showLoading: true,
      });

      intervalId = setInterval(() => {
        void loadSelectedNodeData(selectedNode);
      }, 5000);

    } else {
      setNodeInfo(null);
      setNodeKeys([]);
      setPresetKeys([]);
      setReservedPeers([]);
      setNetworkAccounts([]);
      setSignerOptions([]);
      setDestination('');
      setIsRefreshingInspector(false);
      inspectorRequestRef.current?.abort();
      inspectorRequestRef.current = null;
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [loadSelectedNodeData, selectedNode]);

  useEffect(() => {
    return () => {
      inspectorRequestRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    const previousUnit = previousBalanceUnitRef.current;
    if (previousUnit === balanceUnit) {
      return;
    }

    setAmount((current) => {
      const trimmed = current.trim();
      if (!trimmed) {
        return current;
      }

      try {
        const baseAmount = previousUnit === 'base'
          ? parseBaseAmountInput(trimmed, true)
          : parseUnitAmountInput(trimmed, true);

        return balanceUnit === 'base'
          ? baseAmount
          : formatUnitAmountInput(baseAmount);
      } catch {
        return current;
      }
    });

    previousBalanceUnitRef.current = balanceUnit;
  }, [balanceUnit]);

  const handleInspect = (nodeName: string) => {
    setSelectedNode(nodeName);
  };

  const handleRefreshInspector = useCallback(() => {
    if (!selectedNode || isRefreshingInspector) return;

    void loadSelectedNodeData(selectedNode, {
      showRefreshing: true,
      refreshGraph: true,
    });
  }, [isRefreshingInspector, loadSelectedNodeData, selectedNode]);

  const executeDeleteNode = async () => {
    if (!nodeToDelete) return;
    setIsDeletingNode(true);
    try {
      await deleteNode(nodeToDelete);
      if (selectedNode === nodeToDelete) {
        setSelectedNode(null); // Close inspector if deleted node was inspected
      }
      setNodeToDelete(null); // Close modal
      setRefreshTrigger(prev => prev + 1); // Refresh graph
    } catch (error) {
      alert("Failed to delete node: " + error);
    } finally {
      setIsDeletingNode(false);
    }
  };

  const handleSubmitTransfer = useCallback(async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedNode) return;
    if (!destination) {
      setTxError('Select a destination account.');
      return;
    }

    setIsSubmittingTx(true);
    setTxError(null);
    setTxResult(null);

    try {
      const amountBaseUnits = balanceUnit === 'base'
        ? parseBaseAmountInput(amount)
        : parseUnitAmountInput(amount);

      const result = await signAndSubmitTransfer({
        endpoint: `ws://${selectedNode}.blockchain-playground.svc.cluster.local:9944`,
        signerUri,
        destination,
        amount: amountBaseUnits,
      });

      setTxResult(result);
      setRefreshTrigger((prev) => prev + 1);

      void loadSelectedNodeData(selectedNode);
    } catch (error) {
      setTxError(error instanceof Error ? error.message : 'Failed to submit transaction.');
    } finally {
      setIsSubmittingTx(false);
    }
  }, [amount, balanceUnit, destination, loadSelectedNodeData, selectedNode, signerUri]);



  const selectedSigner = signerOptions.find((option) => option.uri === signerUri);
  const selectedSignerAccount = selectedSigner
    ? networkAccounts.find((account) => account.address === selectedSigner.address) ?? null
    : null;
  const selectedDestinationAccount = networkAccounts.find((account) => account.address === destination) ?? null;

  const [viewMode, setViewMode] = useState<ViewMode>('peer');
  const [networkSource, setNetworkSource] = useState<string>('');
  const [networkDestination, setNetworkDestination] = useState<string>('');
  const [networkPolicies, setNetworkPolicies] = useState<NetworkPolicy[]>([]);
  const [latencyMs, setLatencyMs] = useState<number>(100);
  const [lossPercent, setLossPercent] = useState<number>(20);
  const [networkLoading, setNetworkLoading] = useState<string | null>(null);
  const [networkMessage, setNetworkMessage] = useState<string | null>(null);
  const [activeNodeNames, setActiveNodeNames] = useState<string[]>([]);
  const [allNodes, setAllNodes] = useState<OrchestratorNode[]>([]);

  const getErrorMessage = (error: unknown): string => {
    if (error instanceof Error) return error.message;
    return String(error);
  };

  useEffect(() => {
    fetchNodes().then(nodes => {
      setAllNodes(nodes);
      setActiveNodeNames(nodes.filter(n => n.active).map(n => n.name));
      setSelectedNode((current) => (current && nodes.some((node) => node.name === current) ? current : null));
      setValidatorSelectedNode((current) => (current && nodes.some((node) => node.name === current) ? current : ''));
    }).catch(console.error);

    if (viewMode === 'network') {
      listNetworkPolicies().then(setNetworkPolicies).catch(console.error);
    }
  }, [viewMode, refreshTrigger]);

  const handleViewModeChange = (mode: ViewMode) => {
    setViewMode(mode);
    if (mode === 'network' && selectedNode && !networkSource) {
      setNetworkSource(selectedNode);
    }
    if (mode === 'validator' && selectedNode) {
      setValidatorSelectedNode(selectedNode);
    }
  };

  const handleNetworkSelect = (source: string, dest: string) => {
    setNetworkSource(source);
    setNetworkDestination(dest);
  };

  const ensureValidNetworkPair = (): string | null => {
    if (!networkSource || !networkDestination) return 'Select both source and destination nodes.';
    if (networkSource === networkDestination) return 'Source and destination must be different.';
    return null;
  };

  const applyPolicyWithReplace = async (
    policyType: NetworkPolicy['policy_type'],
    applyFn: () => Promise<{ message: string }>,
    loadingKey: string,
  ) => {
    const error = ensureValidNetworkPair();
    if (error) { setNetworkMessage(error); return; }

    setNetworkLoading(loadingKey);
    try {
      const existing = networkPolicies.find(
        p => p.policy_type === policyType &&
          ((p.source_node === networkSource && p.destination_node === networkDestination) ||
            (p.source_node === networkDestination && p.destination_node === networkSource))
      );
      if (existing) await deleteNetworkPolicy(existing.name);

      const res = await applyFn();
      setNetworkMessage(res.message);
      setRefreshTrigger(p => p + 1);
    } catch (error) {
      setNetworkMessage(getErrorMessage(error));
    } finally {
      setNetworkLoading(null);
    }
  };

  const handleBlockConnectivity = () => applyPolicyWithReplace('connectivity-block', () => blockConnectivity(networkSource, networkDestination), 'block');
  const handleDeletePolicy = async (name: string) => {
    setNetworkLoading(`delete-${name}`);
    try {
      await deleteNetworkPolicy(name);
      setNetworkMessage(`Deleted policy: ${name}`);
      setRefreshTrigger(p => p + 1);
    } catch (error) {
      setNetworkMessage(getErrorMessage(error));
    } finally {
      setNetworkLoading(null);
    }
  };

  const handleClearPolicies = async () => {
    if (!confirm('Clear all policies?')) return;
    setNetworkLoading('clear-all');
    try {
      await clearAllPolicies();
      setNetworkMessage('All policies cleared.');
      setRefreshTrigger(p => p + 1);
    } catch (error) {
      setNetworkMessage(getErrorMessage(error));
    } finally {
      setNetworkLoading(null);
    }
  };

  const networkPolicySummaries = Array.from(
    networkPolicies.reduce((acc, policy) => {
      const pairKey = [policy.source_node, policy.destination_node].sort().join('|');
      const key = `${policy.policy_type}:${pairKey}`;
      if (!acc.has(key)) acc.set(key, policy);
      return acc;
    }, new Map<string, NetworkPolicy>()).values()
  ).sort((a, b) => {
    if (a.policy_type !== b.policy_type) return a.policy_type.localeCompare(b.policy_type);
    return [a.source_node, a.destination_node].sort().join('|').localeCompare([b.source_node, b.destination_node].sort().join('|'));
  });

  const selectedPairPolicies = networkSource && networkDestination ? networkPolicySummaries.filter(p =>
    (p.source_node === networkSource && p.destination_node === networkDestination) ||
    (p.source_node === networkDestination && p.destination_node === networkSource)
  ) : [];

  const otherPolicies = networkPolicySummaries.filter(p => !selectedPairPolicies.includes(p));

  const policyBadgeColor = (type: string) => {
    switch (type) {
      case 'connectivity-block': return 'bg-red-500/20 text-red-300 border-red-500/30';
      case 'latency': return 'bg-yellow-500/20 text-yellow-300 border-yellow-500/30';
      case 'packet-loss': return 'bg-orange-500/20 text-orange-300 border-orange-500/30';
      default: return 'bg-gray-500/20 text-gray-300 border-gray-500/30';
    }
  };


  return (
    <div className="w-screen h-screen bg-black text-white overflow-hidden relative selection:bg-pink-500/30">

      {/* Background Effects */}
      <div className="pointer-events-none absolute inset-0 z-0">
        <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-purple-900/20 rounded-full blur-[150px]"></div>
        <div className="absolute bottom-[-20%] right-[-10%] w-[50%] h-[50%] bg-pink-900/20 rounded-full blur-[150px]"></div>
      </div>

      {/* Main Graph Canvas */}
      <main className="absolute inset-0 z-10">
        <GraphCanvas
          onInspectNode={handleInspect}
          onDeleteNode={setNodeToDelete}
          refreshTrigger={refreshTrigger}
          viewMode={viewMode}
          externalSelectedNodeId={viewMode === 'validator' ? (validatorSelectedNode || null) : selectedNode}
          networkSource={networkSource}
          networkDestination={networkDestination}
          onNetworkSelect={handleNetworkSelect}
          onViewModeChange={handleViewModeChange}
          onValidatorNodeSelect={setValidatorSelectedNode}
        />
      </main>

      {/* Floating Header */}
      <header className="absolute top-6 left-6 z-20 pointer-events-none">
        <h1 className="text-4xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white via-pink-100 to-purple-200 drop-shadow-lg">
          Substrate Visualizer
        </h1>
        <p className="text-gray-400 text-sm font-light mt-1 drop-shadow">
          Force-directed network topology
        </p>
      </header>

      {/* Floating Toolbar */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-20 flex gap-4 bg-gray-900/80 backdrop-blur-md px-6 py-3 rounded-full border border-white/10 shadow-2xl shadow-pink-500/10">
        <button
          onClick={() => setIsAddNodeModalOpen(true)}
          className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-full text-sm font-medium transition-colors"
        >
          <Plus size={16} className="text-green-400" />
          Add Node
        </button>
        <div className="w-px h-6 bg-white/10 my-auto"></div>
        <Link
          href="/cluster"
          className="flex items-center gap-2 px-4 py-2 bg-white/5 hover:bg-white/10 rounded-full text-sm font-medium transition-colors"
        >
          <LayoutDashboard size={16} className="text-purple-400" />
          Cluster Info
        </Link>
      </div>

      {/* Side Panels */}

      {/* Node Inspector Panel */}
      <div className={`absolute top-0 right-0 h-full w-[450px] bg-gray-950/95 backdrop-blur-xl border-l border-white/10 shadow-2xl transition-transform duration-300 z-30 flex flex-col ${(viewMode === 'peer' && selectedNode) || viewMode === 'network' || viewMode === 'validator' ? 'translate-x-0' : 'translate-x-full'}`}>
        {viewMode === 'peer' && selectedNode && (
          <>
            <div className="flex items-center justify-between p-6 border-b border-white/10">
              <div className="flex items-center gap-3">
                <Activity className="text-purple-400" />
                <h2 className="text-xl font-bold">Node Inspector</h2>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleRefreshInspector}
                  disabled={isRefreshingInspector}
                  className="inline-flex items-center gap-2 px-3 py-2 text-sm text-gray-300 hover:text-white rounded-full hover:bg-white/10 transition-colors disabled:opacity-60"
                  title="Refresh node inspector"
                >
                  <RefreshCw size={16} className={isRefreshingInspector ? 'animate-spin' : ''} />
                  <span>{isRefreshingInspector ? 'Refreshing' : 'Refresh'}</span>
                </button>
                <button
                  onClick={() => setSelectedNode(null)}
                  className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
              {isFetchingInfo && (
                <div className="text-gray-400 animate-pulse">Loading node data...</div>
              )}

              {!isFetchingInfo && nodeInfo && (
                <div className="space-y-6">
                  {/* Identity */}
                  {/* Identity */}
                  <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                    <h3 className="text-sm text-gray-400 mb-2 flex items-center justify-between">
                      <span>Identity</span>
                    </h3>
                    <div className="text-lg font-bold">{nodeInfo.name}</div>
                    <div className="text-sm text-gray-500 mt-1">Chain: <span className="text-white">{nodeInfo.chain}</span></div>
                    <div className="text-sm text-gray-500">Version: <span className="text-white">{nodeInfo.version}</span></div>
                    <div className="text-xs text-gray-500 mt-2 truncate" title={nodeInfo.localPeerId}>
                      Peer ID: {nodeInfo.localPeerId}
                      {presetKeys.find(k => k.key === nodeInfo.localPeerId)?.name && (
                        <span className="ml-2 bg-blue-500/20 text-blue-300 px-1.5 py-0.5 rounded border border-blue-500/30">
                          {presetKeys.find(k => k.key === nodeInfo.localPeerId)?.name}
                        </span>
                      )}
                    </div>

                    {/* Node Keys */}
                    {nodeKeys.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-white/10">
                        <div className="text-xs text-gray-400 mb-1.5 flex justify-between items-center">
                          <span>Session Keys</span>
                          <span className="bg-white/10 px-1.5 rounded text-[10px]">{nodeKeys.length} active</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {nodeKeys.map((key, i) => (
                            <span key={i} className="text-xs font-mono bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded border border-purple-500/30">
                              {key}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="mt-4 pt-4 border-t border-white/10">
                      <button
                        onClick={() => setIsInsertKeysModalOpen(true)}
                        className="w-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 py-2 rounded-lg text-sm font-medium transition-colors border border-blue-500/20"
                      >
                        Insert Session Keys
                      </button>
                    </div>
                  </div>

                  {/* Network */}
                  <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                    <h3 className="text-sm text-gray-400 mb-2">Network Status</h3>
                    <div className="flex items-center gap-2 mb-2">
                      <div className={`w-2 h-2 rounded-full ${nodeInfo.health.isSyncing ? 'bg-yellow-500 animate-pulse' : 'bg-green-500'}`} />
                      <span className="font-medium">{nodeInfo.health.isSyncing ? 'Syncing' : 'Connected'}</span>
                    </div>
                    <div className="text-sm text-gray-500">Peers: <span className="text-white">{nodeInfo.health.peers}</span></div>
                  </div>

                  {/* Latest Block */}
                  <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                    <h3 className="text-sm text-gray-400 mb-2">Latest Block</h3>
                    <div className="text-2xl font-bold mb-2">#{parseInt(nodeInfo.latestBlock.number, 16).toLocaleString()}</div>
                    <div className="text-xs text-gray-500 truncate">Hash: {nodeInfo.latestBlock.hash}</div>
                  </div>



                  {/* Submit Transaction */}
                  <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                    <div className="flex items-start justify-between gap-3 mb-3">
                      <div>
                        <h3 className="text-sm text-gray-400 mb-1">Submit Transaction</h3>
                        <div className="text-xs text-gray-500">
                          {isFetchingAccounts ? 'Discovering on-chain accounts...' : `${networkAccounts.length} accounts discovered`}
                        </div>
                      </div>
                      <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-1">
                        <button
                          type="button"
                          onClick={() => setBalanceUnit('base')}
                          className={`px-2.5 py-1 text-[11px] rounded-md transition-colors ${balanceUnit === 'base' ? 'bg-pink-500/20 text-pink-200' : 'text-gray-400 hover:text-white'}`}
                        >
                          Base
                        </button>
                        <button
                          type="button"
                          onClick={() => setBalanceUnit('unit')}
                          className={`px-2.5 py-1 text-[11px] rounded-md transition-colors ${balanceUnit === 'unit' ? 'bg-pink-500/20 text-pink-200' : 'text-gray-400 hover:text-white'}`}
                        >
                          UNIT
                        </button>
                      </div>
                    </div>
                    <div className="mb-3 rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-3 py-2 text-[11px] text-cyan-100">
                      1 UNIT = 1,000,000,000,000 base units. The amount field follows the selected unit and is converted to base units on submit.
                    </div>
                    <form onSubmit={handleSubmitTransfer} className="space-y-3">
                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Signer Account</label>
                        <select
                          value={signerUri}
                          onChange={(event) => setSignerUri(event.target.value)}
                          disabled={isFetchingAccounts || signerOptions.length === 0}
                          className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-pink-500"
                        >
                          {signerOptions.length === 0 && (
                            <option value="">No signers available</option>
                          )}
                          {signerOptions.map((option) => (
                            <option key={option.uri} value={option.uri}>
                              {option.label}{option.isOnChain ? '' : ' [not on-chain]'}
                            </option>
                          ))}
                        </select>
                        {selectedSigner && (
                          <div className="text-[11px] text-gray-500 mt-1 truncate" title={selectedSigner.address}>
                            {selectedSigner.address}
                          </div>
                        )}
                        {selectedSignerAccount && (
                          <div className="mt-1 text-[11px] text-gray-400">
                            Balance: <span className="text-white">{formatBalanceValue(selectedSignerAccount.freeBalance, balanceUnit)}</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">Destination Account</label>
                        <select
                          value={destination}
                          onChange={(event) => setDestination(event.target.value)}
                          disabled={isFetchingAccounts || networkAccounts.length === 0}
                          className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-pink-500"
                        >
                          {networkAccounts.length === 0 && (
                            <option value="">No accounts discovered</option>
                          )}
                          {networkAccounts.map((account) => (
                            <option key={account.address} value={account.address}>
                              {account.label}
                            </option>
                          ))}
                        </select>
                        {selectedDestinationAccount && (
                          <div className="mt-1 text-[11px] text-gray-400">
                            Balance: <span className="text-white">{formatBalanceValue(selectedDestinationAccount.freeBalance, balanceUnit)}</span>
                          </div>
                        )}
                      </div>

                      <div>
                        <label className="text-xs text-gray-400 mb-1 block">
                          Amount ({balanceUnit === 'base' ? 'base units' : 'UNIT'})
                        </label>
                        <input
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                          inputMode={balanceUnit === 'base' ? 'numeric' : 'decimal'}
                          placeholder={balanceUnit === 'base' ? DEFAULT_TRANSFER_AMOUNT_BASE : '1'}
                          className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-pink-500"
                        />
                      </div>

                      <button
                        type="submit"
                        disabled={isSubmittingTx || !destination || !signerUri}
                        className="w-full bg-green-500/10 hover:bg-green-500/20 text-green-400 py-2 rounded-lg text-sm font-medium transition-colors border border-green-500/20 disabled:opacity-60"
                      >
                        {isSubmittingTx ? 'Submitting...' : 'Sign & Submit'}
                      </button>
                    </form>

                    {txError && (
                      <div className="mt-3 text-xs text-red-300 bg-red-500/10 border border-red-500/20 rounded-lg p-2">
                        {txError}
                      </div>
                    )}

                    {txResult && (
                      <div className="mt-3 text-xs text-green-300 bg-green-500/10 border border-green-500/20 rounded-lg p-2 space-y-1">
                        <div>Status: {txResult.status}</div>
                        <div className="truncate">Hash: {txResult.extrinsicHash}</div>
                        <div className="truncate">Block: {txResult.blockHash}</div>
                      </div>
                    )}
                  </div>

                  {/* Connected Peers */}
                  <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                    <h3 className="text-sm text-gray-400 mb-3 flex items-center justify-between">
                      <span>Connected Peers</span>
                      <span className="bg-white/10 px-2 py-0.5 rounded text-xs">{nodeInfo.connectedPeers.length}</span>
                    </h3>

                    {nodeInfo.connectedPeers.length === 0 ? (
                      <div className="text-sm text-gray-500 italic">No peers connected</div>
                    ) : (
                      <div className="space-y-3">
                        {nodeInfo.connectedPeers.map((peer, idx) => {
                          const isReserved = reservedPeers.some(rp => rp.endsWith(peer.peerId));
                          return (
                            <div key={idx} className="bg-black/40 p-3 rounded-lg border border-white/5">
                              <div className="flex justify-between items-start mb-1">
                                <span className="text-xs text-white/50 bg-white/10 px-1.5 py-0.5 rounded capitalize">{peer.roles}</span>
                                <span className="text-xs text-gray-500">Block #{peer.bestNumber.toLocaleString()}</span>
                              </div>
                              <div className="flex items-center gap-2 mt-2">
                                <div className="text-xs text-gray-400 truncate font-mono" title={peer.peerId}>
                                  ID: {peer.peerId}
                                </div>
                                {isReserved && (
                                  <span className="text-[10px] font-medium bg-blue-500/20 text-blue-300 px-1.5 py-0.5 rounded border border-blue-500/30">
                                    Reserved
                                  </span>
                                )}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {!isFetchingInfo && !nodeInfo && (
                <div className="text-red-400 flex items-center gap-2">
                  <AlertCircle size={20} />
                  Failed to connect to node endpoint. Node might be starting up or inactive.
                </div>
              )}
            </div>
          </>
        )}

        {/* Network Config Tab */}
        {viewMode === 'network' && (
          <>
            <div className="flex items-center justify-between p-6 border-b border-white/10">
              <div className="flex items-center gap-3">
                <Network className="text-cyan-400" />
                <h2 className="text-xl font-bold">Network Config</h2>
              </div>
              <button
                onClick={() => setViewMode('peer')}
                className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                title="Close network config"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
              <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                <h3 className="text-sm font-semibold text-slate-200 mb-3">Target Nodes</h3>
                <div className="flex items-center gap-3">
                  <select
                    value={networkSource}
                    onChange={(e) => setNetworkSource(e.target.value)}
                    className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500/50"
                  >
                    <option value="">Node A</option>
                    {activeNodeNames.map((name) => (
                      <option key={name} value={name} disabled={name === networkDestination}>{name}</option>
                    ))}
                  </select>
                  <ArrowDownUp size={14} className="text-slate-500 shrink-0" />
                  <select
                    value={networkDestination}
                    onChange={(e) => setNetworkDestination(e.target.value)}
                    className="flex-1 bg-black/40 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-cyan-500/50"
                  >
                    <option value="">Node B</option>
                    {activeNodeNames.map((name) => (
                      <option key={name} value={name} disabled={name === networkSource}>{name}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                <div className="mb-3">
                  <h3 className="text-sm font-semibold text-slate-200">Apply Policy</h3>
                  <p className="mt-1 text-[11px] text-slate-500">Latency and packet loss are coming soon.</p>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={networkLoading === 'block' || !networkSource || !networkDestination}
                      onClick={handleBlockConnectivity}
                      className="flex-1 flex items-center justify-center gap-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                    >
                      <WifiOff size={13} /> Block
                    </button>
                    <button
                      type="button"
                      disabled
                      className="flex-1 flex items-center justify-center gap-1.5 bg-white/[0.03] text-slate-500 border border-white/10 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-100 disabled:cursor-not-allowed"
                    >
                      <Timer size={13} /> Latency
                    </button>
                    <input
                      type="number"
                      min="1"
                      value={latencyMs}
                      onChange={(e) => setLatencyMs(Number(e.target.value))}
                      disabled
                      className="w-16 bg-black/20 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-center text-slate-500 focus:outline-none disabled:cursor-not-allowed"
                      title="Latency (ms)"
                    />
                    <span className="text-[10px] text-slate-500">ms</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled
                      className="flex-1 flex items-center justify-center gap-1.5 bg-white/[0.03] text-slate-500 border border-white/10 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-100 disabled:cursor-not-allowed"
                    >
                      <Activity size={13} /> Packet Loss
                    </button>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      value={lossPercent}
                      onChange={(e) => setLossPercent(Number(e.target.value))}
                      disabled
                      className="w-16 bg-black/20 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-center text-slate-500 focus:outline-none disabled:cursor-not-allowed"
                      title="Packet Loss (%)"
                    />
                    <span className="text-[10px] text-slate-500">%</span>
                  </div>
                </div>
                {networkMessage && (
                  <div className="mt-3 text-[11px] text-cyan-300 bg-cyan-950/50 p-2 rounded border border-cyan-900/50 text-center">
                    {networkMessage}
                  </div>
                )}
              </div>

              {networkSource && networkDestination && selectedPairPolicies.length > 0 && (
                <div className="bg-cyan-950/20 p-4 rounded-xl border border-cyan-500/20 relative">
                  <h3 className="text-sm font-semibold text-cyan-200 mb-3">Policies for Selected Pair</h3>
                  <div className="space-y-2">
                    {selectedPairPolicies.map((policy) => {
                      const isLoading = networkLoading === `delete-${policy.name}`;
                      return (
                        <div key={policy.name} className="flex justify-between items-center bg-black/40 p-2 rounded-lg border border-white/5 group">
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${policyBadgeColor(policy.policy_type)}`}>
                                {policy.policy_type.replace('connectivity-', '')}
                              </span>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => handleDeletePolicy(policy.name)}
                            className="p-1.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-400 rounded transition-colors disabled:opacity-50"
                            title="Remove policy"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {otherPolicies.length > 0 && (
                <div className="bg-white/5 p-4 rounded-xl border border-white/10 relative">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-semibold text-slate-200">
                      {selectedPairPolicies.length > 0 ? "Other Active Policies" : "Active Policies"}
                    </h3>
                    <button
                      type="button"
                      disabled={networkLoading === 'clear-all'}
                      onClick={handleClearPolicies}
                      className="text-[10px] text-red-400 hover:text-red-300 transition-colors uppercase tracking-wider font-semibold disabled:opacity-50"
                    >
                      Clear All
                    </button>
                  </div>
                  <div className="space-y-2 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
                    {otherPolicies.map((policy) => {
                      const isLoading = networkLoading === `delete-${policy.name}`;
                      return (
                        <div key={policy.name} className="flex justify-between items-center bg-black/40 p-2 rounded-lg border border-white/5 group">
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span className={`text-[10px] px-1.5 py-0.5 rounded border ${policyBadgeColor(policy.policy_type)}`}>
                                {policy.policy_type.replace('connectivity-', '')}
                              </span>
                            </div>
                            <div className="text-xs text-slate-400 font-mono">
                              {policy.source_node} <span className="text-slate-600">↔</span> {policy.destination_node}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isLoading}
                            onClick={() => handleDeletePolicy(policy.name)}
                            className="p-1.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-400 rounded transition-colors disabled:opacity-50"
                            title="Remove policy"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {/* Validator Config Tab */}
        {viewMode === 'validator' && (
          <>
            <div className="flex items-center justify-between p-6 border-b border-white/10">
              <div className="flex items-center gap-3">
                <ShieldCheck className="text-purple-400" />
                <h2 className="text-xl font-bold">Validator Control</h2>
              </div>
              <button
                onClick={() => setViewMode('peer')}
                className="p-2 text-gray-400 hover:text-white rounded-full hover:bg-white/10 transition-colors"
                title="Close validator config"
              >
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-6 custom-scrollbar">
              <ValidatorManager
                nodes={allNodes}
                selectedNode={validatorSelectedNode}
                onSelectedNodeChange={setValidatorSelectedNode}
                onRefresh={() => setRefreshTrigger(p => p + 1)}
              />
            </div>
          </>
        )}
      </div>

      {/* Add Node Modal */}
      <CreateNodeModal
        isOpen={isAddNodeModalOpen}
        onClose={() => setIsAddNodeModalOpen(false)}
        onSuccess={() => setRefreshTrigger(prev => prev + 1)}
      />

      <InsertKeysModal
        isOpen={isInsertKeysModalOpen}
        nodeName={selectedNode}
        onClose={() => setIsInsertKeysModalOpen(false)}
        onSuccess={() => {
          setRefreshTrigger(prev => prev + 1);
          if (selectedNode) {
            void loadSelectedNodeData(selectedNode, {
              showRefreshing: true,
            });
          }
        }}
      />

      {/* Delete Confirmation Modal */}
      {
        nodeToDelete && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
            <div className="bg-gray-950/95 border border-red-500/20 rounded-2xl w-full max-w-md flex flex-col shadow-2xl shadow-red-900/20">
              <div className="flex items-center gap-3 p-6 border-b border-white/10 text-red-400">
                <AlertCircle size={24} />
                <h2 className="text-xl font-bold text-white">Delete Node</h2>
              </div>
              <div className="p-6 text-gray-300">
                Are you sure you want to permanently delete the node <span className="text-white font-bold">{nodeToDelete}</span>?
                This action cannot be undone.
              </div>
              <div className="p-6 pt-0 flex justify-end gap-3 border-t border-white/10 mt-2 pt-4">
                <button
                  type="button"
                  onClick={() => setNodeToDelete(null)}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 rounded-lg text-sm font-medium transition-colors"
                  disabled={isDeletingNode}
                >
                  Cancel
                </button>
                <button
                  onClick={executeDeleteNode}
                  disabled={isDeletingNode}
                  className="px-4 py-2 bg-red-500/20 hover:bg-red-500/40 text-red-500 border border-red-500/50 rounded-lg text-sm font-bold transition-colors disabled:opacity-50 flex items-center gap-2"
                >
                  {isDeletingNode ? "Deleting..." : "Delete Node"}
                </button>
              </div>
            </div>
          </div>
        )
      }

    </div >
  );
}
