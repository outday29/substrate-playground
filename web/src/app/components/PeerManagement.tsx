'use client';

import { useState, useEffect } from 'react';
import { fetchNodes, addReservedPeers, OrchestratorNode } from '../actions/orchestrator';

interface PeerManagementProps {
    currentNode: string;
}

export default function PeerManagement({ currentNode }: PeerManagementProps) {
    const [availablePeers, setAvailablePeers] = useState<OrchestratorNode[]>([]);
    const [selectedPeers, setSelectedPeers] = useState<string[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [message, setMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);

    useEffect(() => {
        async function loadPeers() {
            try {
                const nodes = await fetchNodes();
                // Filter out current node
                setAvailablePeers(nodes.filter(n => n.name !== currentNode));
            } catch (e) {
                console.error("Failed to load nodes", e);
            }
        }
        loadPeers();
    }, [currentNode]);

    const handleTogglePeer = (peerName: string) => {
        if (selectedPeers.includes(peerName)) {
            setSelectedPeers(selectedPeers.filter(p => p !== peerName));
        } else {
            setSelectedPeers([...selectedPeers, peerName]);
        }
    };

    const handleAddPeers = async () => {
        if (selectedPeers.length === 0) return;

        setIsLoading(true);
        setMessage(null);

        try {
            await addReservedPeers(currentNode, selectedPeers);
            setMessage({ type: 'success', text: `Successfully added ${selectedPeers.length} peer(s).` });
            setSelectedPeers([]);
        } catch (e: any) {
            setMessage({ type: 'error', text: e.message || "Failed to add peers." });
        } finally {
            setIsLoading(false);
        }
    };

    if (availablePeers.length === 0) {
        return (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-6 backdrop-blur-md">
                <h3 className="text-gray-400 font-medium mb-4 uppercase tracking-wider text-xs">Peer Management</h3>
                <p className="text-gray-500 text-sm">No other nodes available to peer with.</p>
            </div>
        );
    }

    return (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-6 backdrop-blur-md">
            <h3 className="text-gray-400 font-medium mb-4 uppercase tracking-wider text-xs">Peer Management</h3>

            <div className="space-y-4">
                <div className="space-y-2">
                    <p className="text-sm text-gray-300">Select nodes to add as reserved peers:</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                        {availablePeers.map(peer => (
                            <label key={peer.name} className={`flex items-center space-x-3 p-3 rounded-lg border cursor-pointer transition-all ${selectedPeers.includes(peer.name) ? 'bg-pink-500/20 border-pink-500/50' : 'bg-black/20 border-white/5 hover:border-white/20'}`}>
                                <input
                                    type="checkbox"
                                    checked={selectedPeers.includes(peer.name)}
                                    onChange={() => handleTogglePeer(peer.name)}
                                    className="form-checkbox h-5 w-5 text-pink-500 rounded border-gray-600 bg-gray-700 focus:ring-pink-500"
                                />
                                <span className={peer.active ? 'text-white' : 'text-gray-500'}>
                                    {peer.name}
                                    {!peer.active && <span className="ml-2 text-xs text-red-400">(Inactive)</span>}
                                </span>
                            </label>
                        ))}
                    </div>
                </div>

                <div className="flex items-center gap-4">
                    <button
                        onClick={handleAddPeers}
                        disabled={selectedPeers.length === 0 || isLoading}
                        className="bg-pink-600 hover:bg-pink-500 text-white font-bold py-2 px-6 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isLoading ? 'Adding...' : 'Add Selected Peers'}
                    </button>

                    {message && (
                        <span className={`text-sm ${message.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>
                            {message.text}
                        </span>
                    )}
                </div>
            </div>
        </div>
    );
}
