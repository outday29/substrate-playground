'use client';

import { useState, useTransition } from 'react';
import { insertKeys } from '../actions/orchestrator';

interface InsertKeysModalProps {
    isOpen: boolean;
    nodeName: string | null;
    onClose: () => void;
    onSuccess: () => void;
}

const IDENTITIES = ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve', 'Ferdie'];

export default function InsertKeysModal({ isOpen, nodeName, onClose, onSuccess }: InsertKeysModalProps) {
    const [selectedIdentity, setSelectedIdentity] = useState(IDENTITIES[0]);
    const [isSubmitting, startTransition] = useTransition();
    const [error, setError] = useState<string | null>(null);

    if (!isOpen || !nodeName) return null;

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError(null);

        startTransition(async () => {
            try {
                await insertKeys(nodeName, undefined, undefined, undefined, selectedIdentity);
                setSelectedIdentity(IDENTITIES[0]);
                onSuccess();
                onClose();
            } catch (err: any) {
                setError(err.message || 'Failed to insert keys');
            }
        });
    };

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <div className="bg-[#1a1b26] border border-white/10 rounded-2xl w-full max-w-md shadow-2xl p-6 relative animate-in zoom-in-95 duration-200">
                <button
                    onClick={onClose}
                    className="absolute top-4 right-4 text-gray-400 hover:text-white transition-colors"
                >
                    <svg className="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                </button>

                <h2 className="text-2xl font-bold text-white mb-2">Insert Session Keys</h2>
                <p className="text-gray-400 mb-6 font-mono text-sm break-all">Target: {nodeName}</p>

                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Identity Selection */}
                    <div className="space-y-2">
                        <label className="text-sm font-medium text-gray-400">Predefined Identity</label>
                        <select
                            value={selectedIdentity}
                            onChange={(e) => setSelectedIdentity(e.target.value)}
                            className="w-full bg-black/40 border border-white/10 rounded-lg px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-purple-500 transition-all appearance-none cursor-pointer"
                        >
                            {IDENTITIES.map((identity) => (
                                <option key={identity} value={identity}>
                                    {identity}
                                </option>
                            ))}
                        </select>
                        <p className="text-xs text-gray-500 mt-2">
                            Selecting an identity calculates and injects both Aura and Grandpa keys automatically into the node's local keystore.
                        </p>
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
                            className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold py-2 px-6 rounded-lg transition-all shadow-lg shadow-blue-900/20 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            {isSubmitting ? 'Inserting...' : 'Insert Keys'}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
