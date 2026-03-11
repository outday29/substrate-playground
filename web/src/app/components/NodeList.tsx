'use client';

import { useState } from 'react';
import { OrchestratorNode, stopNode, deleteNode } from '../actions/orchestrator';
import CreateNodeModal from './CreateNodeModal';
import InsertKeysModal from './InsertKeysModal';

interface NodeListProps {
    nodes: OrchestratorNode[];
    onRefresh: () => void;
    onInspect: (nodeName: string) => void;
}

export default function NodeList({ nodes, onRefresh, onInspect }: NodeListProps) {
    const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
    const [isInsertModalOpen, setIsInsertModalOpen] = useState(false);
    const [selectedNodeForKeys, setSelectedNodeForKeys] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const activeNodes = nodes.filter(n => n.active);

    const handleStopNode = async (name: string) => {
        if (!confirm(`Are you sure you want to stop ${name}?`)) return;
        try {
            await stopNode(name);
            onRefresh();
        } catch (err: any) {
            setError(err.message || 'Failed to stop node');
        }
    }

    const handleDeleteNode = async (name: string) => {
        if (!confirm(`Are you sure you want to delete ${name}? This action cannot be undone.`)) return;
        try {
            await deleteNode(name);
            onRefresh();
        } catch (err: any) {
            setError(err.message || 'Failed to delete node');
        }
    }

    const handleOpenInsertKeys = (name: string) => {
        setSelectedNodeForKeys(name);
        setIsInsertModalOpen(true);
    };

    return (
        <div className="space-y-6">
            <div className="flex justify-between items-center bg-white/5 p-6 rounded-2xl border border-white/10 backdrop-blur-xl">
                <div>
                    <h2 className="text-2xl font-bold text-white">Your Nodes</h2>
                    <p className="text-gray-400">Manage your Substrate nodes.</p>
                </div>
                <button
                    onClick={() => setIsCreateModalOpen(true)}
                    className="bg-gradient-to-r from-green-600 to-teal-600 hover:from-green-500 hover:to-teal-500 text-white font-bold py-2 px-6 rounded-lg transition-all shadow-lg shadow-green-900/20 transform hover:scale-105"
                >
                    + Create Node
                </button>
            </div>

            {error && (
                <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl text-red-200">
                    {error}
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {nodes.length === 0 ? (
                    <div className="col-span-full py-12 text-center text-gray-500 border border-white/5 rounded-2xl border-dashed">
                        No nodes found. Create one to get started.
                    </div>
                ) : (
                    nodes.map(node => (
                        <div key={node.name} className={`relative p-6 rounded-2xl border transition-all hover:shadow-lg ${node.active ? 'bg-gradient-to-b from-white/5 to-white/0 border-green-500/20 hover:border-green-500/40' : 'bg-white/5 border-red-500/10 hover:border-red-500/30'}`}>

                            <div className="flex justify-between items-start mb-4">
                                <div className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider ${node.active ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                                    <div className={`w-2 h-2 rounded-full ${node.active ? 'bg-green-400 animate-pulse' : 'bg-red-400'}`}></div>
                                    {node.active ? 'Active' : 'Stopped'}
                                </div>
                            </div>

                            <h3 className="text-xl font-bold text-white font-mono mb-6 truncate" title={node.name}>
                                {node.name}
                            </h3>

                            <div className="grid grid-cols-2 gap-2">
                                {node.active && (
                                    <>
                                        <button
                                            onClick={() => onInspect(node.name)}
                                            className="bg-white/10 hover:bg-white/20 text-white py-2 rounded-lg font-medium transition-colors border border-white/5"
                                        >
                                            Inspect
                                        </button>
                                        <button
                                            onClick={() => handleOpenInsertKeys(node.name)}
                                            className="bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 py-2 rounded-lg font-medium transition-colors border border-blue-500/10"
                                        >
                                            Insert Keys
                                        </button>
                                    </>
                                )}

                                {node.active && (
                                    <button
                                        onClick={() => handleStopNode(node.name)}
                                        className="bg-yellow-500/10 hover:bg-yellow-500/20 text-yellow-500 py-2 rounded-lg text-sm font-medium transition-colors border border-yellow-500/10"
                                    >
                                        Stop
                                    </button>
                                )}

                                <button
                                    onClick={() => handleDeleteNode(node.name)}
                                    className={`${node.active ? '' : 'col-span-2'} bg-red-500/10 hover:bg-red-500/20 text-red-500 py-2 rounded-lg text-sm font-medium transition-colors border border-red-500/10`}
                                >
                                    Delete
                                </button>
                            </div>
                        </div>
                    ))
                )}
            </div>

            <CreateNodeModal
                isOpen={isCreateModalOpen}
                onClose={() => setIsCreateModalOpen(false)}
                onSuccess={onRefresh}
            />

            <InsertKeysModal
                isOpen={isInsertModalOpen}
                nodeName={selectedNodeForKeys}
                onClose={() => {
                    setIsInsertModalOpen(false);
                    setSelectedNodeForKeys(null);
                }}
                onSuccess={onRefresh}
            />
        </div>
    );
}
