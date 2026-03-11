'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { ArrowLeft, Server, Activity, Clock, Layers, Wallet, AlertCircle, ShieldCheck, RefreshCw } from 'lucide-react';
import { fetchNodes, OrchestratorNode } from '../actions/orchestrator';
import { getClusterInfo, ClusterInfo, getBlocks, BlockHistoryItem } from '../actions/cluster-info';

const KNOWN_ACCOUNTS: Record<string, string> = {
    '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY': 'Alice',
    '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty': 'Bob',
    '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y': 'Charlie',
    '5DAAnrj7VHTznn2AWBemMuyBwZWs6FNFjdyVXUeYum3PTXFy': 'Dave',
    '5HGjWAeFDfFCWPsjFQdVV2Msvz2XtMktvgocEZcCj68kUMaw': 'Eve',
    '5CiPPseXPECbkjWUhREmbXynUV2cW9rZ1hN2zL43Q5y4gTfX': 'Ferdie',
};

type BalanceUnit = 'base' | 'unit';

const UNIT_BASE = BigInt('1000000000000');

function formatShortAccount(accountId: string): string {
    return `${accountId.slice(0, 6)}...${accountId.slice(-6)}`;
}

function getAccountDisplay(accountId: string): string {
    const knownName = KNOWN_ACCOUNTS[accountId];
    return knownName ? `${knownName} (${formatShortAccount(accountId)})` : formatShortAccount(accountId);
}

function getAccountLabel(accountId: string): string | null {
    return KNOWN_ACCOUNTS[accountId] ?? null;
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

export default function ClusterPage() {
    const [nodes, setNodes] = useState<OrchestratorNode[]>([]);
    const [selectedNode, setSelectedNode] = useState<string>('');
    const [clusterInfo, setClusterInfo] = useState<ClusterInfo | null>(null);
    const [blocks, setBlocks] = useState<BlockHistoryItem[]>([]);
    const [pageHashes, setPageHashes] = useState<(string | undefined)[]>([]);
    const [nextPageHash, setNextPageHash] = useState<string | undefined>(undefined);
    const [isBlocksLoading, setIsBlocksLoading] = useState(false);
    const [currentPageIndex, setCurrentPageIndex] = useState(0);
    const [isLoading, setIsLoading] = useState(false);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [balanceUnit, setBalanceUnit] = useState<BalanceUnit>('unit');

    // Initial fetch of active nodes
    useEffect(() => {
        fetchNodes().then(n => {
            const activeNodes = n.filter(x => x.active);
            setNodes(activeNodes);
            if (activeNodes.length > 0) {
                setSelectedNode(activeNodes[0].name);
            }
        }).catch(err => {
            console.error("Failed to fetch nodes", err);
        });
    }, []);

    const loadClusterData = useCallback(async (
        nodeName: string,
        {
            reset = false,
            showLoading = false,
            showRefreshing = false,
            blockStartHash,
        }: {
            reset?: boolean;
            showLoading?: boolean;
            showRefreshing?: boolean;
            blockStartHash?: string;
        } = {},
    ) => {
        if (!nodeName) return;

        if (showLoading) {
            setIsLoading(true);
            setClusterInfo(null);
            setBlocks([]);
        }
        if (showRefreshing) {
            setIsRefreshing(true);
        }

        setError(null);

        try {
            const [info, blocksData] = await Promise.all([
                getClusterInfo(nodeName),
                getBlocks(nodeName, reset ? undefined : blockStartHash, 10).catch(err => {
                    console.error("Error fetching blocks", err);
                    return { blocks: [], nextHash: undefined };
                })
            ]);

            setClusterInfo(info);
            setBlocks(blocksData.blocks);
            setNextPageHash(blocksData.nextHash);

            if (reset) {
                setPageHashes([undefined]);
                setCurrentPageIndex(0);
            }
        } catch (err) {
            console.error("Error fetching cluster info", err);
            setError(err instanceof Error ? err.message : 'Failed to fetch cluster info');
        } finally {
            if (showLoading) {
                setIsLoading(false);
            }
            if (showRefreshing) {
                setIsRefreshing(false);
            }
        }
    }, []);

    useEffect(() => {
        if (!selectedNode) return;

        void loadClusterData(selectedNode, {
            reset: true,
            showLoading: true,
        });
    }, [loadClusterData, selectedNode]);

    const loadPage = async (pageIndex: number, hash?: string) => {
        if (!selectedNode) return;
        setIsBlocksLoading(true);
        try {
            const data = await getBlocks(selectedNode, hash, 10);
            setBlocks(data.blocks);
            setNextPageHash(data.nextHash);

            // If we are moving forward to a brand new page
            setPageHashes(prev => {
                if (pageIndex >= prev.length) {
                    return [...prev, hash];
                }
                return prev;
            });
            setCurrentPageIndex(pageIndex);
        } catch (error) {
            console.error("Failed to load blocks", error);
        } finally {
            setIsBlocksLoading(false);
        }
    };

    const handleNextPage = () => {
        if (nextPageHash) {
            loadPage(currentPageIndex + 1, nextPageHash);
        }
    };

    const handlePrevPage = () => {
        if (currentPageIndex > 0) {
            const prevIndex = currentPageIndex - 1;
            loadPage(prevIndex, pageHashes[prevIndex]);
        }
    };

    const handleRefresh = () => {
        if (!selectedNode || isRefreshing || isLoading) return;

        void loadClusterData(selectedNode, {
            showRefreshing: true,
            blockStartHash: pageHashes[currentPageIndex],
        });
    };

    return (
        <div className="w-screen min-h-screen bg-black text-white relative selection:bg-pink-500/30 overflow-y-auto">
            {/* Background Effects */}
            <div className="pointer-events-none fixed inset-0 z-0">
                <div className="absolute top-[-20%] left-[-10%] w-[50%] h-[50%] bg-purple-900/10 rounded-full blur-[150px]"></div>
                <div className="absolute top-[20%] right-[-10%] w-[50%] h-[50%] bg-blue-900/10 rounded-full blur-[150px]"></div>
            </div>

            <div className="relative z-10 container mx-auto px-6 py-8">
                {/* Header */}
                <header className="flex items-center justify-between mb-12">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                        <Link href="/" className="p-3 bg-white/5 hover:bg-white/10 rounded-full transition-colors group self-start sm:self-auto">
                            <ArrowLeft size={20} className="text-gray-400 group-hover:text-white transition-colors" />
                        </Link>
                        <div>
                            <h1 className="text-4xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-r from-white via-blue-100 to-purple-200 drop-shadow-lg">
                                Cluster Info
                            </h1>
                            <p className="text-gray-400 text-sm font-light mt-1">
                                Real-time metrics and chain state from active nodes
                            </p>
                        </div>
                    </div>

                    {/* Node Selector */}
                    <div className="flex items-center gap-3 bg-white/5 p-2 rounded-2xl border border-white/10 backdrop-blur-md shadow-lg">
                        <Server size={18} className="text-blue-400 ml-2" />
                        <select
                            value={selectedNode}
                            onChange={(e) => setSelectedNode(e.target.value)}
                            className="bg-transparent text-white border-none outline-none pr-4 py-2 cursor-pointer appearance-none text-sm font-medium w-[150px] sm:w-[200px]"
                        >
                            <option value="" disabled>Select a node</option>
                            {nodes.map(node => (
                                <option key={node.name} value={node.name} className="bg-gray-900">
                                    {node.name}
                                </option>
                            ))}
                        </select>
                        <button
                            type="button"
                            onClick={handleRefresh}
                            disabled={!selectedNode || isRefreshing || isLoading}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-gray-300 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50"
                            title="Refresh cluster info"
                        >
                            <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
                            <span>{isRefreshing ? 'Refreshing' : 'Refresh'}</span>
                        </button>
                    </div>
                </header>

                {error && (
                    <div className="mb-8 p-4 bg-red-500/10 border border-red-500/20 rounded-xl flex items-center gap-3 text-red-400">
                        <AlertCircle size={20} />
                        <p>{error}</p>
                    </div>
                )}

                {isLoading && (
                    <div className="flex justify-center items-center py-20">
                        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 border-t-transparent shadow-[0_0_15px_rgba(59,130,246,0.5)]"></div>
                    </div>
                )}

                {!isLoading && !clusterInfo && !error && nodes.length === 0 && (
                    <div className="flex flex-col justify-center items-center py-20 text-gray-500">
                        <Server size={48} className="mb-4 opacity-20" />
                        <p className="text-lg">No active nodes available</p>
                        <p className="text-sm mt-2">Go back to the canvas and create a node first.</p>
                    </div>
                )}

                {clusterInfo && !isLoading && !error && (
                    <div className="space-y-8 animate-in fade-in duration-500">
                        {/* System Info Cards */}
                        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl backdrop-blur-md shadow-xl flex items-center gap-4 hover:bg-white/10 transition-colors">
                                <div className="p-4 bg-purple-500/20 rounded-xl text-purple-400 shadow-[0_0_15px_rgba(168,85,247,0.2)]">
                                    <Activity size={24} />
                                </div>
                                <div>
                                    <div className="text-sm font-medium text-gray-400">System Name</div>
                                    <div className="text-xl font-bold mt-1 text-white">{clusterInfo.nodeInfo.name}</div>
                                </div>
                            </div>

                            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl backdrop-blur-md shadow-xl flex items-center gap-4 hover:bg-white/10 transition-colors">
                                <div className="p-4 bg-blue-500/20 rounded-xl text-blue-400 shadow-[0_0_15px_rgba(59,130,246,0.2)]">
                                    <Server size={24} />
                                </div>
                                <div>
                                    <div className="text-sm font-medium text-gray-400">Version</div>
                                    <div className="text-xl font-bold mt-1 text-white">{clusterInfo.nodeInfo.version.split('-')[0]}</div>
                                </div>
                            </div>

                            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl backdrop-blur-md shadow-xl flex items-center gap-4 hover:bg-white/10 transition-colors">
                                <div className="p-4 bg-green-500/20 rounded-xl text-green-400 shadow-[0_0_15px_rgba(34,197,94,0.2)]">
                                    <Clock size={24} />
                                </div>
                                <div>
                                    <div className="text-sm font-medium text-gray-400">Block Time</div>
                                    <div className="text-xl font-bold mt-1 text-white">{(clusterInfo.nodeInfo.blockTime / 1000).toFixed(1)}s</div>
                                </div>
                            </div>

                            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl backdrop-blur-md shadow-xl flex flex-col justify-center gap-1 hover:bg-white/10 transition-colors xl:col-span-2">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 bg-yellow-500/20 rounded-lg text-yellow-400 shadow-[0_0_10px_rgba(234,179,8,0.2)]">
                                        <ShieldCheck size={18} />
                                    </div>
                                    <div className="text-sm font-medium text-gray-400">Current Session</div>
                                </div>
                                <div className="text-2xl font-bold mt-2 text-white flex items-baseline gap-2">
                                    #{clusterInfo.sessionInfo.currentIndex}
                                    <span className="text-xs font-normal text-gray-400">({clusterInfo.sessionInfo.validators.length} active)</span>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    {clusterInfo.sessionInfo.validators.length > 0 ? (
                                        clusterInfo.sessionInfo.validators.map(v => (
                                            <span key={v} className="rounded-full border border-yellow-500/20 bg-yellow-500/10 px-3 py-1.5 text-xs font-semibold text-yellow-100">
                                                {getAccountLabel(v) || 'Unknown validator'}
                                            </span>
                                        ))
                                    ) : (
                                        <span className="text-gray-500 italic">No active validators found</span>
                                    )}
                                </div>
                            </div>

                            <div className="bg-white/5 border border-white/10 p-6 rounded-2xl backdrop-blur-md shadow-xl flex flex-col justify-center gap-1 hover:bg-white/10 transition-colors">
                                <div className="flex items-center gap-3">
                                    <div className="p-2 bg-cyan-500/20 rounded-lg text-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.2)]">
                                        <ShieldCheck size={18} />
                                    </div>
                                    <div className="text-sm font-medium text-gray-400">Membership</div>
                                </div>
                                <div className="text-2xl font-bold mt-2 text-white flex items-baseline gap-2">
                                    {clusterInfo.membershipInfo.members.length}
                                    <span className="text-xs font-normal text-gray-400">registered</span>
                                </div>
                                <div className="mt-3 flex flex-wrap gap-2">
                                    {clusterInfo.membershipInfo.members.length > 0 ? (
                                        clusterInfo.membershipInfo.members.map(member => (
                                            <span key={member} className="rounded-full border border-cyan-500/20 bg-cyan-500/10 px-3 py-1.5 text-xs font-semibold text-cyan-100">
                                                {getAccountLabel(member) || 'Unknown member'}
                                            </span>
                                        ))
                                    ) : (
                                        <span className="text-gray-500 italic">No membership entries found</span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Split View: Blocks and Balances */}
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">

                            {/* Blocks History */}
                            <div className="bg-white/5 border border-white/10 rounded-2xl backdrop-blur-md shadow-xl overflow-hidden flex flex-col h-[600px]">
                                <div className="p-6 border-b border-white/10 flex items-center gap-3 bg-white/[0.02]">
                                    <div className="p-2 bg-purple-500/20 rounded-lg">
                                        <Layers className="text-purple-400" size={20} />
                                    </div>
                                    <h2 className="text-lg font-bold">Recent Blocks</h2>
                                    {isBlocksLoading && (
                                        <div className="ml-auto animate-spin rounded-full h-4 w-4 border-b-2 border-purple-500"></div>
                                    )}
                                </div>
                                <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                                    <div className={isBlocksLoading ? "opacity-50 pointer-events-none space-y-3" : "space-y-3 transition-opacity"}>
                                        {blocks.map((block, i) => (
                                            <div key={block.hash} className="bg-black/40 border border-white/5 p-4 rounded-xl flex flex-col gap-2 hover:bg-white/10 transition-all group">
                                                <div className="flex justify-between items-center mb-1">
                                                    <span className="text-sm font-bold text-gray-200 flex items-center gap-2">
                                                        <span className="w-2 h-2 rounded-full bg-purple-500 shadow-[0_0_8px_rgba(168,85,247,0.8)]"></span>
                                                        Block #{block.number.toLocaleString()}
                                                    </span>
                                                    <div className="flex items-center gap-2">
                                                        {block.isFinalized ? (
                                                            <span className="text-[10px] bg-green-500/20 text-green-400 border border-green-500/30 px-2 py-0.5 rounded-full font-medium">Finalized</span>
                                                        ) : (
                                                            <span className="text-[10px] bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 px-2 py-0.5 rounded-full font-medium">Unfinalized</span>
                                                        )}
                                                        {i === 0 && <span className="text-[10px] bg-blue-500/20 text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded-full font-medium">Latest</span>}
                                                    </div>
                                                </div>
                                                {block.timestamp && (
                                                    <div className="text-xs text-gray-400 font-mono truncate bg-black/50 p-2 rounded-lg border border-white/5">
                                                        <span className="text-gray-500 mr-2 text-[10px] uppercase tracking-wider">Time</span>
                                                        {new Date(block.timestamp).toLocaleString()}
                                                    </div>
                                                )}
                                                <div className="text-xs text-gray-400 font-mono truncate bg-black/50 p-2 rounded-lg border border-white/5">
                                                    <span className="text-gray-500 mr-2 text-[10px] uppercase tracking-wider">Hash</span>
                                                    {block.hash}
                                                </div>
                                                <div className="text-xs text-gray-400 font-mono truncate bg-black/50 p-2 rounded-lg border border-white/5">
                                                    <span className="text-gray-500 mr-2 text-[10px] uppercase tracking-wider">Prev</span>
                                                    {block.parentHash}
                                                </div>
                                                {block.author && (
                                                    <div className="text-xs text-blue-300 font-mono truncate bg-blue-900/20 p-2 rounded-lg border border-blue-500/20">
                                                        <span className="text-blue-500/70 mr-2 text-[10px] uppercase tracking-wider">Author</span>
                                                        {KNOWN_ACCOUNTS[block.author] || block.author}
                                                    </div>
                                                )}

                                                {/* Extrinsics Section */}
                                                {block.extrinsics && block.extrinsics.length > 0 && (
                                                    <div className="mt-2 pt-3 border-t border-white/10">
                                                        <div className="text-[10px] uppercase tracking-wider text-gray-500 mb-2">Extrinsics ({block.extrinsics.length})</div>
                                                        <div className="space-y-1.5">
                                                            {block.extrinsics.map(ext => (
                                                                <div key={ext.hash} className="flex items-center gap-2 text-[11px] bg-black/30 px-2 py-1.5 rounded border border-white/5 hover:border-white/20 transition-colors">
                                                                    <span
                                                                        className={`w-1.5 h-1.5 rounded-full ${ext.isSigned ? 'bg-blue-400 shadow-[0_0_5px_rgba(96,165,250,0.5)]' : 'bg-gray-500'}`}
                                                                        title={ext.isSigned ? "Signed Transaction" : "Unsigned Transaction"}
                                                                    ></span>
                                                                    <span className="text-gray-300 font-medium">{ext.section}.<span className="text-white">{ext.method}</span></span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                        {blocks.length === 0 && !isBlocksLoading && (
                                            <div className="text-center p-8 text-gray-500">No blocks found</div>
                                        )}
                                    </div>
                                </div>
                                {/* Pagination Controls */}
                                <div className="p-4 border-t border-white/10 flex justify-between items-center bg-black/20">
                                    <button
                                        onClick={handlePrevPage}
                                        disabled={currentPageIndex === 0 || isBlocksLoading}
                                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 transition-colors border border-white/5"
                                    >
                                        Previous
                                    </button>
                                    <span className="text-xs text-gray-500">Page {currentPageIndex + 1}</span>
                                    <button
                                        onClick={handleNextPage}
                                        disabled={!nextPageHash || isBlocksLoading}
                                        className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:hover:bg-white/5 transition-colors border border-white/5"
                                    >
                                        Next
                                    </button>
                                </div>
                            </div>

                            {/* Account Balances */}
                            <div className="bg-white/5 border border-white/10 rounded-2xl backdrop-blur-md shadow-xl overflow-hidden flex flex-col h-[600px]">
                                <div className="p-6 border-b border-white/10 flex items-center gap-3 bg-white/[0.02]">
                                    <div className="p-2 bg-green-500/20 rounded-lg">
                                        <Wallet className="text-green-400" size={20} />
                                    </div>
                                    <h2 className="text-lg font-bold">Account Balances</h2>
                                    <div className="inline-flex rounded-lg border border-white/10 bg-black/30 p-1">
                                        <button
                                            type="button"
                                            onClick={() => setBalanceUnit('base')}
                                            className={`px-2.5 py-1 text-[11px] rounded-md transition-colors ${balanceUnit === 'base' ? 'bg-green-500/20 text-green-200' : 'text-gray-400 hover:text-white'}`}
                                        >
                                            Base
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setBalanceUnit('unit')}
                                            className={`px-2.5 py-1 text-[11px] rounded-md transition-colors ${balanceUnit === 'unit' ? 'bg-green-500/20 text-green-200' : 'text-gray-400 hover:text-white'}`}
                                        >
                                            UNIT
                                        </button>
                                    </div>
                                    <span className="ml-auto text-xs font-medium bg-white/10 border border-white/10 px-3 py-1 rounded-full text-gray-300">
                                        {clusterInfo.accountBalances.length} Accounts
                                    </span>
                                </div>
                                <div className="flex-1 overflow-y-auto p-0 custom-scrollbar">
                                    <table className="w-full text-left border-collapse">
                                        <thead className="bg-[#0f1115] sticky top-0 z-10 shadow-md">
                                            <tr>
                                                <th className="pb-3 pt-4 px-6 text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-white/10">Account ID</th>
                                                <th className="pb-3 pt-4 px-6 text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-white/10 text-right">Free</th>
                                                <th className="pb-3 pt-4 px-6 text-xs font-semibold text-gray-400 uppercase tracking-wider border-b border-white/10 text-right">Reserved</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-white/5">
                                            {clusterInfo.accountBalances.map((account) => {
                                                const displayAccount = getAccountDisplay(account.accountId);
                                                const isValidator = clusterInfo.sessionInfo.validators.includes(account.accountId);
                                                const isMember = clusterInfo.membershipInfo.members.includes(account.accountId);

                                                return (
                                                    <tr key={account.accountId} className="hover:bg-white/5 transition-colors group">
                                                        <td className="py-4 px-6 text-sm font-mono text-gray-300">
                                                            <div className="flex items-center gap-2">
                                                                <span className="max-w-[150px] truncate" title={account.accountId}>{displayAccount}</span>
                                                                {isMember && (
                                                                    <span className="text-[10px] bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 px-2 py-0.5 rounded-full font-medium">
                                                                        Member
                                                                    </span>
                                                                )}
                                                                {isValidator && (
                                                                    <span className="text-[10px] bg-yellow-500/20 text-yellow-400 border border-yellow-500/30 px-2 py-0.5 rounded-full font-medium flex items-center gap-1">
                                                                        <ShieldCheck size={10} />
                                                                        Active
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="py-4 px-6 text-sm font-mono text-white text-right font-medium">
                                                            {formatBalanceValue(account.free, balanceUnit)}
                                                        </td>
                                                        <td className="py-4 px-6 text-sm font-mono text-gray-500 text-right">
                                                            {formatBalanceValue(account.reserved, balanceUnit)}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            {clusterInfo.accountBalances.length === 0 && (
                                                <tr>
                                                    <td colSpan={3} className="py-12 text-center text-sm text-gray-500 italic">
                                                        <Wallet className="mx-auto mb-3 opacity-20" size={32} />
                                                        No accounts found
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
