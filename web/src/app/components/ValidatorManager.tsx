import { useState, useEffect } from 'react';
import { Check, RefreshCw } from 'lucide-react';
import { OrchestratorNode, insertKeys, registerValidator, restartNode } from '../actions/orchestrator';

interface ValidatorManagerProps {
    nodes: OrchestratorNode[];
    selectedNode?: string;
    onSelectedNodeChange?: (nodeName: string) => void;
    onRefresh: () => void;
}

const IDENTITIES = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve', 'Ferdie'];

function getErrorMessage(error: unknown) {
    return error instanceof Error ? error.message : 'Unknown error';
}

export default function ValidatorManager({
    nodes,
    selectedNode: controlledSelectedNode,
    onSelectedNodeChange,
    onRefresh,
}: ValidatorManagerProps) {
    const [selectedNode, setSelectedNode] = useState(controlledSelectedNode ?? '');

    // Keep local UI state aligned with the parent-controlled validator target.
    useEffect(() => {
        setSelectedNode(controlledSelectedNode ?? '');
    }, [controlledSelectedNode]);

    const [selectedIdentity, setSelectedIdentity] = useState('Charlie');
    const [restartAfterInsert, setRestartAfterInsert] = useState(true);
    const [isInserting, setIsInserting] = useState(false);
    const [isRegistering, setIsRegistering] = useState(false);

    const [statusMessage, setStatusMessage] = useState('');
    const statusTone = statusMessage.startsWith('Error')
        ? 'border-red-500/20 bg-red-500/10 text-red-200'
        : statusMessage
            ? 'border-blue-500/20 bg-blue-500/10 text-blue-200'
            : '';

    const selectedNodeMeta = nodes.find((node) => node.name === selectedNode);

    const handleInsertKeys = async () => {
        if (!selectedNode) {
            setStatusMessage('Please select a node first.');
            return;
        }
        setIsInserting(true);
        setStatusMessage('');
        try {
            await insertKeys(selectedNode, '', '', '', selectedIdentity);

            if (restartAfterInsert) {
                await restartNode(selectedNode);
            }

            setStatusMessage(
                restartAfterInsert
                    ? `Keys for ${selectedIdentity} inserted into ${selectedNode}. Restart requested.`
                    : `Keys for ${selectedIdentity} inserted into ${selectedNode}.`,
            );
            onRefresh();
        } catch (error: unknown) {
            setStatusMessage(`Error inserting keys: ${getErrorMessage(error)}`);
        } finally {
            setIsInserting(false);
        }
    };

    const handleRegisterValidator = async () => {
        if (!selectedNode) {
            setStatusMessage('Please select a node first.');
            return;
        }
        setIsRegistering(true);
        setStatusMessage('');
        try {
            await registerValidator(selectedNode, selectedIdentity);
            setStatusMessage(`Validator ${selectedIdentity} registered on-chain for node ${selectedNode}.`);
            onRefresh();
        } catch (error: unknown) {
            setStatusMessage(`Error registering validator: ${getErrorMessage(error)}`);
        } finally {
            setIsRegistering(false);
        }
    };



    return (
        <div className="space-y-6">
            <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h3 className="text-sm text-gray-400 mb-2">Validator Management</h3>
                        <div className="text-lg font-bold text-white">Register New Validator</div>
                        <p className="text-sm text-gray-500 mt-1">
                            Insert session keys on the node, then submit the on-chain validator registration.
                        </p>
                    </div>
                </div>

                {statusMessage && (
                    <div className={`mt-3 inline-flex max-w-full rounded-md border px-3 py-1.5 text-xs font-medium leading-5 ${statusTone}`}>
                        {statusMessage}
                    </div>
                )}

                <div className="mt-4 grid grid-cols-1 gap-4">
                    <div>
                        <label className="text-xs text-gray-400 mb-1 block">Target Node</label>
                        <select
                            value={selectedNode}
                            onChange={(e) => {
                                const nextNode = e.target.value;
                                setSelectedNode(nextNode);
                                onSelectedNodeChange?.(nextNode);
                            }}
                            className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-pink-500"
                        >
                            <option value="">Select a node...</option>
                            {nodes.map(node => (
                                <option key={node.name} value={node.name}>{node.name} ({node.active ? 'Active' : 'Inactive'})</option>
                            ))}
                        </select>
                    </div>

                    <div>
                        <label className="text-xs text-gray-400 mb-1 block">Identity to Register</label>
                        <select
                            value={selectedIdentity}
                            onChange={(e) => setSelectedIdentity(e.target.value)}
                            className="w-full bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-pink-500"
                        >
                            {IDENTITIES.map(id => (
                                <option key={id} value={id}>{id}</option>
                            ))}
                        </select>
                    </div>

                    <label
                        className={`group relative overflow-hidden rounded-xl border px-4 py-4 transition-all cursor-pointer ${restartAfterInsert
                            ? 'border-cyan-500/30 bg-cyan-500/10 shadow-lg shadow-cyan-950/30'
                            : 'border-white/10 bg-black/30 hover:border-white/20 hover:bg-white/5'
                            }`}
                    >
                        <input
                            type="checkbox"
                            checked={restartAfterInsert}
                            onChange={(e) => setRestartAfterInsert(e.target.checked)}
                            className="sr-only"
                        />
                        <div className="flex items-start gap-4">
                            <div className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors ${restartAfterInsert
                                ? 'border-cyan-400/40 bg-cyan-400/15 text-cyan-200'
                                : 'border-white/10 bg-black/40 text-gray-500'
                                }`}>
                                <RefreshCw size={18} className={restartAfterInsert ? '' : 'opacity-70'} />
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-3">
                                    <div>
                                        <div className="text-sm font-medium text-white">Restart node after inserting keys</div>
                                        <p className="mt-1 text-[11px] leading-5 text-gray-400">
                                            Bring the node back up with the updated Aura and Grandpa keys loaded so it can participate in production and GRANDPA finality with the new session material.
                                        </p>
                                    </div>
                                    <div
                                        className={`flex h-6 w-11 shrink-0 items-center rounded-full border px-1 transition-colors ${restartAfterInsert
                                            ? 'border-cyan-400/40 bg-cyan-400/20 justify-end'
                                            : 'border-white/10 bg-white/5 justify-start'
                                            }`}
                                        aria-hidden="true"
                                    >
                                        <span
                                            className={`flex h-4 w-4 items-center justify-center rounded-full transition-all ${restartAfterInsert
                                                ? 'bg-cyan-300 text-cyan-950'
                                                : 'bg-gray-500/80 text-transparent'
                                                }`}
                                        >
                                            <Check size={11} />
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </label>
                </div>

                <div className="mt-4 flex flex-wrap gap-1.5">
                    {selectedNode && (
                        <span className="text-xs font-mono bg-blue-500/20 text-blue-300 px-2 py-0.5 rounded border border-blue-500/30">
                            {selectedNodeMeta?.active ? 'Active node' : 'Inactive node'}: {selectedNode}
                        </span>
                    )}
                    <span className="text-xs font-mono bg-purple-500/20 text-purple-300 px-2 py-0.5 rounded border border-purple-500/30">
                        Identity: {selectedIdentity}
                    </span>
                </div>

                <div className="mt-4 pt-4 border-t border-white/10 grid grid-cols-1 md:grid-cols-2 gap-3">
                    <button
                        onClick={handleInsertKeys}
                        disabled={isInserting || !selectedNode}
                        className="w-full bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 py-2.5 rounded-lg text-sm font-medium transition-colors border border-blue-500/20 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isInserting ? 'Inserting...' : '1. Insert Session Keys'}
                    </button>
                    <button
                        onClick={handleRegisterValidator}
                        disabled={isRegistering || !selectedNode}
                        className="w-full bg-purple-500/20 hover:bg-purple-500/30 text-purple-200 py-2.5 rounded-lg text-sm font-medium transition-colors border border-purple-500/30 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {isRegistering ? 'Registering...' : '2. Register Validator'}
                    </button>
                </div>
            </div>

            <div className="bg-white/5 p-4 rounded-xl border border-white/10">
                <h3 className="text-sm text-gray-400 mb-3">Workflow Notes</h3>
                <div className="space-y-3 text-sm text-gray-300">
                    <div>
                        <span className="inline-flex items-center rounded border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-300">
                            Step 1
                        </span>
                        <p className="mt-2 text-gray-400">
                            Inserts Aura and Grandpa keys into the selected node&apos;s local keystore.
                        </p>
                        <p className="mt-2 text-gray-500">
                            Optionally restarting the node after insertion is useful because the validator process comes back with the updated session keys available to the consensus engines, including GRANDPA finality voting.
                        </p>
                    </div>
                    <div className="pt-3 border-t border-white/10">
                        <span className="inline-flex items-center rounded border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-[11px] font-medium text-purple-300">
                            Step 2
                        </span>
                        <p className="mt-2 text-gray-400">
                            Uses Sudo to add the selected identity to the on-chain validator membership set.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}
