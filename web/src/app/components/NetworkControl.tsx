'use client';

import { useState, useEffect } from 'react';
import { OrchestratorNode } from '../actions/orchestrator';
import {
    blockConnectivity,
    addLatency,
    addPacketLoss,
    listNetworkPolicies,
    deleteNetworkPolicy,
    clearAllPolicies,
    NetworkPolicy,
} from '../actions/network';

interface NetworkControlProps {
    nodes: OrchestratorNode[];
    onRefresh: () => void;
}

export default function NetworkControl({ nodes, onRefresh }: NetworkControlProps) {
    const [policies, setPolicies] = useState<NetworkPolicy[]>([]);
    const [sourceNode, setSourceNode] = useState<string>('');
    const [destNode, setDestNode] = useState<string>('');
    const [latencyMs, setLatencyMs] = useState<number>(100);
    const [lossPercent, setLossPercent] = useState<number>(20);
    const [loading, setLoading] = useState<string | null>(null);
    const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

    const loadPolicies = async () => {
        try {
            const list = await listNetworkPolicies();
            setPolicies(list);
        } catch (e) {
            console.error('Failed to fetch policies', e);
        }
    };

    useEffect(() => {
        loadPolicies();
        const interval = setInterval(loadPolicies, 5000);
        return () => clearInterval(interval);
    }, []);

    const showMessage = (type: 'success' | 'error', text: string) => {
        setMessage({ type, text });
        setTimeout(() => setMessage(null), 5000);
    };

    const handleBlockConnectivity = async () => {
        if (!sourceNode || !destNode) {
            showMessage('error', 'Please select both source and destination nodes');
            return;
        }
        if (sourceNode === destNode) {
            showMessage('error', 'Source and destination must be different');
            return;
        }

        setLoading('block');
        try {
            const result = await blockConnectivity(sourceNode, destNode);
            showMessage('success', result.message);
            await loadPolicies();
        } catch (e: any) {
            showMessage('error', e.message || 'Failed to block connectivity');
        } finally {
            setLoading(null);
        }
    };

    const handleAddLatency = async () => {
        if (!sourceNode || !destNode) {
            showMessage('error', 'Please select both source and destination nodes');
            return;
        }
        if (sourceNode === destNode) {
            showMessage('error', 'Source and destination must be different');
            return;
        }

        setLoading('latency');
        try {
            const result = await addLatency(sourceNode, destNode, latencyMs);
            showMessage('success', result.message);
            await loadPolicies();
        } catch (e: any) {
            showMessage('error', e.message || 'Failed to add latency');
        } finally {
            setLoading(null);
        }
    };

    const handleAddPacketLoss = async () => {
        if (!sourceNode || !destNode) {
            showMessage('error', 'Please select both source and destination nodes');
            return;
        }
        if (sourceNode === destNode) {
            showMessage('error', 'Source and destination must be different');
            return;
        }

        setLoading('packet-loss');
        try {
            const result = await addPacketLoss(sourceNode, destNode, lossPercent);
            showMessage('success', result.message);
            await loadPolicies();
        } catch (e: any) {
            showMessage('error', e.message || 'Failed to add packet loss');
        } finally {
            setLoading(null);
        }
    };

    const handleDeletePolicy = async (policyName: string) => {
        setLoading(`delete-${policyName}`);
        try {
            await deleteNetworkPolicy(policyName);
            showMessage('success', `Deleted policy: ${policyName}`);
            await loadPolicies();
        } catch (e: any) {
            showMessage('error', e.message || 'Failed to delete policy');
        } finally {
            setLoading(null);
        }
    };

    const handleClearAll = async () => {
        if (!confirm('Are you sure you want to clear ALL network policies?')) {
            return;
        }

        setLoading('clear-all');
        try {
            await clearAllPolicies();
            showMessage('success', 'All policies cleared');
            await loadPolicies();
        } catch (e: any) {
            showMessage('error', e.message || 'Failed to clear policies');
        } finally {
            setLoading(null);
        }
    };

    const activeNodes = nodes.filter((n) => n.active);

    return (
        <div className="space-y-8">
            {/* Message Banner */}
            {message && (
                <div
                    className={`p-4 rounded-lg border ${message.type === 'success'
                        ? 'bg-green-900/20 border-green-500/30 text-green-300'
                        : 'bg-red-900/20 border-red-500/30 text-red-300'
                        } animate-in fade-in slide-in-from-top-2 duration-300`}
                >
                    {message.text}
                </div>
            )}

            {/* Node Selection */}
            <div className="bg-white/5 backdrop-blur-sm p-6 rounded-xl border border-white/10">
                <h2 className="text-2xl font-bold mb-4 text-pink-400">Select Nodes</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-400 mb-2">
                            Source Node
                        </label>
                        <select
                            value={sourceNode}
                            onChange={(e) => setSourceNode(e.target.value)}
                            className="w-full px-4 py-2 bg-black/50 border border-white/20 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-pink-500"
                        >
                            <option value="">Select source...</option>
                            {activeNodes.map((node) => (
                                <option key={node.name} value={node.name}>
                                    {node.name}
                                </option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="block text-sm font-medium text-gray-400 mb-2">
                            Destination Node
                        </label>
                        <select
                            value={destNode}
                            onChange={(e) => setDestNode(e.target.value)}
                            className="w-full px-4 py-2 bg-black/50 border border-white/20 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                        >
                            <option value="">Select destination...</option>
                            {activeNodes.map((node) => (
                                <option key={node.name} value={node.name}>
                                    {node.name}
                                </option>
                            ))}
                        </select>
                    </div>
                </div>

                {sourceNode && destNode && (
                    <div className="mt-4 p-3 bg-purple-900/20 border border-purple-500/30 rounded-lg">
                        <p className="text-sm text-purple-300">
                            <span className="font-semibold">{sourceNode}</span> → <span className="font-semibold">{destNode}</span>
                        </p>
                    </div>
                )}
            </div>

            {/* Network Control Actions */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {/* Block Connectivity */}
                <div className="bg-gradient-to-br from-red-900/20 to-pink-900/20 backdrop-blur-sm p-6 rounded-xl border border-red-500/30">
                    <h3 className="text-xl font-bold mb-3 text-red-400">Block Connectivity</h3>
                    <p className="text-sm text-gray-400 mb-4">
                        Prevent P2P communication between selected nodes
                    </p>
                    <button
                        onClick={handleBlockConnectivity}
                        disabled={loading !== null}
                        className="w-full px-4 py-3 bg-red-600 hover:bg-red-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg font-semibold transition-all transform hover:scale-105"
                    >
                        {loading === 'block' ? 'Applying...' : 'Block Connection'}
                    </button>
                </div>

                {/* Add Latency */}
                <div className="bg-gradient-to-br from-yellow-900/20 to-orange-900/20 backdrop-blur-sm p-6 rounded-xl border border-yellow-500/30">
                    <h3 className="text-xl font-bold mb-3 text-yellow-400">Add Latency</h3>
                    <p className="text-sm text-gray-400 mb-4">Inject network delay between nodes</p>
                    <div className="mb-4">
                        <label className="block text-sm font-medium text-gray-400 mb-2">
                            Latency (ms)
                        </label>
                        <input
                            type="number"
                            value={latencyMs}
                            onChange={(e) => setLatencyMs(Number(e.target.value))}
                            min="1"
                            max="10000"
                            className="w-full px-4 py-2 bg-black/50 border border-white/20 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-yellow-500"
                        />
                    </div>
                    <button
                        onClick={handleAddLatency}
                        disabled={loading !== null}
                        className="w-full px-4 py-3 bg-yellow-600 hover:bg-yellow-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg font-semibold transition-all transform hover:scale-105"
                    >
                        {loading === 'latency' ? 'Applying...' : 'Add Latency'}
                    </button>
                </div>

                {/* Add Packet Loss */}
                <div className="bg-gradient-to-br from-purple-900/20 to-blue-900/20 backdrop-blur-sm p-6 rounded-xl border border-purple-500/30">
                    <h3 className="text-xl font-bold mb-3 text-purple-400">Add Packet Loss</h3>
                    <p className="text-sm text-gray-400 mb-4">Simulate unreliable network conditions</p>
                    <div className="mb-4">
                        <label className="block text-sm font-medium text-gray-400 mb-2">
                            Loss Percentage (%)
                        </label>
                        <input
                            type="number"
                            value={lossPercent}
                            onChange={(e) => setLossPercent(Number(e.target.value))}
                            min="1"
                            max="100"
                            className="w-full px-4 py-2 bg-black/50 border border-white/20 rounded-lg text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                        />
                    </div>
                    <button
                        onClick={handleAddPacketLoss}
                        disabled={loading !== null}
                        className="w-full px-4 py-3 bg-purple-600 hover:bg-purple-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg font-semibold transition-all transform hover:scale-105"
                    >
                        {loading === 'packet-loss' ? 'Applying...' : 'Add Packet Loss'}
                    </button>
                </div>
            </div>

            {/* Active Policies */}
            <div className="bg-white/5 backdrop-blur-sm p-6 rounded-xl border border-white/10">
                <div className="flex justify-between items-center mb-4">
                    <h2 className="text-2xl font-bold text-pink-400">Active Network Policies</h2>
                    {policies.length > 0 && (
                        <button
                            onClick={handleClearAll}
                            disabled={loading !== null}
                            className="px-4 py-2 bg-red-600/80 hover:bg-red-700 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg text-sm font-semibold transition-all"
                        >
                            {loading === 'clear-all' ? 'Clearing...' : 'Clear All'}
                        </button>
                    )}
                </div>

                {policies.length === 0 ? (
                    <div className="text-center py-12 text-gray-500">
                        <p className="text-lg">No active network policies</p>
                        <p className="text-sm mt-2">Use the controls above to create network disruptions</p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {policies.map((policy) => (
                            <div
                                key={policy.name}
                                className="flex items-center justify-between p-4 bg-black/30 rounded-lg border border-white/10 hover:border-white/20 transition-all"
                            >
                                <div className="flex-1">
                                    <div className="flex items-center gap-3 mb-1">
                                        <span
                                            className={`px-2 py-1 rounded text-xs font-semibold ${policy.policy_type === 'connectivity-block'
                                                ? 'bg-red-900/50 text-red-300'
                                                : policy.policy_type === 'latency'
                                                    ? 'bg-yellow-900/50 text-yellow-300'
                                                    : 'bg-purple-900/50 text-purple-300'
                                                }`}
                                        >
                                            {policy.policy_type.replace('-', ' ').toUpperCase()}
                                        </span>
                                        <span className="font-mono text-sm text-gray-400">{policy.name}</span>
                                    </div>
                                    <p className="text-sm text-gray-300">
                                        <span className="text-pink-400 font-semibold">{policy.source_node}</span>
                                        {' → '}
                                        <span className="text-purple-400 font-semibold">{policy.destination_node}</span>
                                        {policy.details && <span className="text-gray-500 ml-2">({policy.details})</span>}
                                    </p>
                                </div>
                                <button
                                    onClick={() => handleDeletePolicy(policy.name)}
                                    disabled={loading === `delete-${policy.name}`}
                                    className="px-4 py-2 bg-red-600/50 hover:bg-red-600 disabled:bg-gray-700 disabled:cursor-not-allowed rounded-lg text-sm font-semibold transition-all"
                                >
                                    {loading === `delete-${policy.name}` ? 'Deleting...' : 'Delete'}
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
