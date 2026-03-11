'use client';

import { useState, useTransition, useEffect } from 'react';
import { createNode, OrchestratorNode, fetchNetworkKeys, NetworkKey } from '../actions/orchestrator';
import { fetchNodeInfo } from '../actions/node-rpc';

interface CreateNodeModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
}

export default function CreateNodeModal({ isOpen, onClose, onSuccess }: CreateNodeModalProps) {
    const [name, setName] = useState('');
    const [isValidator, setIsValidator] = useState(true);
    const [selectedBootnodes, setSelectedBootnodes] = useState<Set<string>>(new Set());
    const [networkKeys, setNetworkKeys] = useState<NetworkKey[]>([]);
    const [activeNodes, setActiveNodes] = useState<OrchestratorNode[]>([]);
    const [selectedKey, setSelectedKey] = useState<string>('');
    const [isSubmitting, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (isOpen) {
            fetchNetworkKeys().then(keys => setNetworkKeys(keys));
            import('../actions/orchestrator').then(({ fetchNodes }) => {
                fetchNodes().then(nodes => setActiveNodes(nodes.filter(n => n.active)));
            });
        }
    }, [isOpen]);

    if (!isOpen) return null;

    const handleToggleBootnode = (nodeName: string) => {
        const newSet = new Set(selectedBootnodes);
        if (newSet.has(nodeName)) {
            newSet.delete(nodeName);
        } else {
            newSet.add(nodeName);
        }
        setSelectedBootnodes(newSet);
    };

    const getBootnodeAddress = async (nodeName: string): Promise<string> => {
        // Construct internal K8s URL to fetch RPC
        const internalUrl = `http://${nodeName}.blockchain-playground.svc.cluster.local:9944`;
        try {
            const info = await fetchNodeInfo(internalUrl);
            // Format: /dns4/{node-name}.{namespace}.svc.cluster.local/tcp/30333/p2p/{peer-id}
            // Namespace is hardcoded to 'blockchain-playground' based on our setup
            return `/dns4/${nodeName}-0.${nodeName}.blockchain-playground.svc.cluster.local/tcp/30333/p2p/${info.localPeerId}`;
        } catch (e) {
            console.error(`Failed to fetch info for ${nodeName}`, e);
            throw new Error(`Could not retrieve Peer ID for ${nodeName}`);
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        startTransition(async () => {
            try {
                // 1. Resolve bootnodes
                const bootnodeAddresses: string[] = [];
                for (const nodeName of Array.from(selectedBootnodes)) {
                    const address = await getBootnodeAddress(nodeName);
                    bootnodeAddresses.push(address);
                }

                // 2. Create Node
                await createNode(
                    name || undefined,
                    bootnodeAddresses.length > 0 ? bootnodeAddresses : undefined,
                    isValidator,
                    selectedKey || undefined
                );

                // 3. Cleanup
                setName('');
                setIsValidator(false);
                setSelectedBootnodes(new Set());
                setSelectedKey('');
                onSuccess();
                onClose();
            } catch (err: any) {
                setError(err.message || 'Failed to create node');
            }
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-[#1a1b26] border border-white/10 rounded-2xl w-full max-w-lg shadow-2xl p-6 relative animate-in zoom-in-95 duration-200">
                <button
                    onClick={onClose}
                    className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors"
                >
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>

                <h2 className="text-2xl font-bold text-white mb-6">Create New Node</h2>

                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Name Input */}
                    <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-400">Node Name (Optional)</label>
                        <input
                            type="text"
                            placeholder="e.g. validator-01"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all placeholder:text-gray-600"
                        />
                        <p className="text-xs text-gray-500">Leave empty to generate a random name.</p>
                    </div>

                    {/* Validator Toggle */}
                    <div className="flex items-center gap-3 p-4 bg-pink-500/5 border border-pink-500/20 rounded-xl">
                        <input
                            type="checkbox"
                            id="isValidator"
                            checked={isValidator}
                            onChange={(e) => setIsValidator(e.target.checked)}
                            className="w-5 h-5 rounded border-pink-500/40 text-pink-500 focus:ring-pink-500 bg-black/40"
                        />
                        <label htmlFor="isValidator" className="flex-1 cursor-pointer">
                            <span className="block text-sm font-bold text-pink-400">Run as Validator</span>
                            <span className="block text-xs text-pink-300/60 font-light">Enables --validator flag to participate in consensus</span>
                        </label>
                    </div>

                    {/* Network Key Selection */}
                    <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-400">Network Key (Optional)</label>
                        <select
                            value={selectedKey}
                            onChange={(e) => setSelectedKey(e.target.value)}
                            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all appearance-none cursor-pointer"
                        >
                            <option value="">Auto-generate (Default)</option>
                            {networkKeys.map((k) => (
                                <option key={k.key} value={k.key}>
                                    {k.name} ({k.key.substring(0, 8)}...)
                                </option>
                            ))}
                        </select>
                        <p className="text-xs text-gray-500">
                            Select a predefined network key for predictable peer ID. Reusing keys on active nodes will break connectivity.
                        </p>
                    </div>

                    {/* Bootnode Selection */}
                    <div className="space-y-3">
                        <label className="text-sm font-medium text-gray-400">Select Bootnodes</label>
                        <div className="bg-black/20 rounded-lg border border-white/5 max-h-48 overflow-y-auto p-2 space-y-1">
                            {activeNodes.length === 0 ? (
                                <div className="p-3 text-center text-gray-500 text-sm">No active nodes available.</div>
                            ) : (
                                activeNodes.map(node => (
                                    <label key={node.name} className="flex items-center gap-3 p-2 hover:bg-white/5 rounded cursor-pointer transition-colors">
                                        <input
                                            type="checkbox"
                                            checked={selectedBootnodes.has(node.name)}
                                            onChange={() => handleToggleBootnode(node.name)}
                                            className="w-4 h-4 rounded border-gray-600 text-purple-600 focus:ring-purple-500 bg-gray-700"
                                        />
                                        <span className="text-white font-mono text-sm">{node.name}</span>
                                    </label>
                                ))
                            )}
                        </div>
                        <p className="text-xs text-gray-500">Selected nodes will be used to peer discovery.</p>
                    </div>

                    {/* Error Message */}
                    {error && (
                        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-lg text-red-200 text-sm">
                            {error}
                        </div>
                    )}

                    {/* Actions */}
                    <div className="flex justify-end gap-3 pt-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 rounded-lg text-gray-300 hover:text-white hover:bg-white/5 transition-colors font-medium"
                        >
                            Cancel
                        </button>
                        <button
                            type="submit"
                            disabled={isSubmitting}
                            className="bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold py-2 px-6 rounded-lg transition-all shadow-lg shadow-purple-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isSubmitting ? 'Creating...' : 'Create Node'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
