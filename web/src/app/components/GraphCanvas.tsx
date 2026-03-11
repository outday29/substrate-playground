'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, Simulation, SimulationLinkDatum, SimulationNodeDatum } from 'd3-force';
import { Link2, Network, Plus, ShieldCheck, Square, Trash2, Unlink, ZoomIn, ZoomOut } from 'lucide-react';
import {
    addReservedPeers,
    fetchNodesWithDiagnostics,
    getLocalPeerId,
    getPeers,
    getReservedPeers,
    OrchestratorNode,
    startNode,
    stopNode,
} from '../actions/orchestrator';
import {
    listNetworkPolicies,
    NetworkPolicy,
} from '../actions/network';
import { buildBlockedPairSet, hasBlockedPair } from '../lib/network-policy';

type NodeStatus = 'Running' | 'Stopped';
export type ViewMode = 'peer' | 'network' | 'validator';

type CanvasNode = {
    id: string;
    label: string;
    status: NodeStatus;
    isValidator: boolean;
    peerCount: number;
};

type EdgeKind = 'peer' | 'reserved-peer' | 'policy-block' | 'policy-latency' | 'policy-packet-loss' | 'policy-multiple';

type CanvasEdge = {
    id: string;
    source: string;
    target: string;
    kind: EdgeKind;
    label?: string;
};

type GraphSnapshot = {
    nodes: CanvasNode[];
    edges: CanvasEdge[];
};

type LoadState = {
    nodeCount: number;
    edgeCount: number;
    lastUpdated: string | null;
    error: string | null;
};

type SimNode = CanvasNode & SimulationNodeDatum;

type SimLink = SimulationLinkDatum<SimNode> & {
    id: string;
    kind: EdgeKind;
    label?: string;
};

const NODE_RADIUS = 42;

function normalizeSnapshot(snapshot: GraphSnapshot): GraphSnapshot {
    const nodeIds = new Set(snapshot.nodes.map((node) => node.id));
    const seenEdges = new Set<string>();
    const filteredEdges: CanvasEdge[] = [];

    snapshot.edges.forEach((edge) => {
        if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) return;

        const undirectedPair = [edge.source, edge.target].sort().join('|');
        const uniqueKey = `${edge.kind}:${undirectedPair}`;
        if (seenEdges.has(uniqueKey)) return;

        seenEdges.add(uniqueKey);
        filteredEdges.push(edge);
    });

    return {
        nodes: snapshot.nodes,
        edges: filteredEdges,
    };
}

function topologySignature(snapshot: GraphSnapshot): string {
    const nodeSig = snapshot.nodes
        .map((node) => `${node.id}:${node.status}:${node.isValidator ? 'v' : 'f'}`)
        .sort()
        .join(',');

    const edgeSig = snapshot.edges
        .map((edge) => `${edge.kind}:${[edge.source, edge.target].sort().join('|')}:${edge.label ?? ''}`)
        .sort()
        .join(',');

    return `${nodeSig}__${edgeSig}`;
}

function toErrorText(error: unknown): string {
    if (error instanceof Error) return error.message;
    return String(error);
}

function edgeStyle(kind: EdgeKind): { stroke: string; strokeWidth: number; dashArray?: string } {
    if (kind === 'reserved-peer') return { stroke: '#f472b6', strokeWidth: 4, dashArray: '8 5' };
    if (kind === 'policy-block') return { stroke: '#ef4444', strokeWidth: 5, dashArray: '12 7' };
    if (kind === 'policy-latency') return { stroke: '#eab308', strokeWidth: 4 };
    if (kind === 'policy-packet-loss') return { stroke: '#a855f7', strokeWidth: 4, dashArray: '3 6' };
    if (kind === 'policy-multiple') return { stroke: '#f97316', strokeWidth: 4, dashArray: '8 4' };
    return { stroke: '#38bdf8', strokeWidth: 3 };
}

function resolveLinkNode(endpoint: string | number | SimNode, nodes: SimNode[]): SimNode | undefined {
    if (typeof endpoint === 'object') return endpoint;
    if (typeof endpoint === 'string') return nodes.find((node) => node.id === endpoint);
    return nodes[endpoint];
}

export default function GraphCanvas({
    onInspectNode,
    onDeleteNode,
    refreshTrigger = 0,
    viewMode,
    externalSelectedNodeId,
    networkSource,
    networkDestination,
    onNetworkSelect,
    onViewModeChange,
    onValidatorNodeSelect,
}: {
    onInspectNode: (nodeName: string) => void;
    onDeleteNode?: (nodeName: string) => void;
    refreshTrigger?: number;
    viewMode: ViewMode;
    externalSelectedNodeId?: string | null;
    networkSource: string;
    networkDestination: string;
    onNetworkSelect: (source: string, dest: string) => void;
    onViewModeChange: (mode: ViewMode) => void;
    onValidatorNodeSelect?: (nodeName: string) => void;
}) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const svgRef = useRef<SVGSVGElement | null>(null);
    const simulationRef = useRef<Simulation<SimNode, SimLink> | null>(null);
    const topologyRef = useRef<string>('');
    const settleTimeoutRef = useRef<number | null>(null);
    const nodesRef = useRef<SimNode[]>([]);
    const linksRef = useRef<SimLink[]>([]);

    const [snapshot, setSnapshot] = useState<GraphSnapshot>({ nodes: [], edges: [] });
    const [, setTick] = useState(0);
    const [viewport, setViewport] = useState({ width: 1200, height: 700 });
    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

    const [linkMode, setLinkMode] = useState(false);
    const [linkSource, setLinkSource] = useState<string | null>(null);

    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);
    const [scale, setScale] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [loadState, setLoadState] = useState<LoadState>({
        nodeCount: 0,
        edgeCount: 0,
        lastUpdated: null,
        error: null,
    });

    const translateX = (viewport.width * (1 - scale)) / 2 + pan.x;
    const translateY = (viewport.height * (1 - scale)) / 2 + pan.y;

    const nodeMap = useMemo(() => {
        const map = new Map<string, CanvasNode>();
        snapshot.nodes.forEach((node) => map.set(node.id, node));
        return map;
    }, [snapshot.nodes]);

    const setupSimulation = useCallback((nextSnapshot: GraphSnapshot) => {
        const normalized = normalizeSnapshot(nextSnapshot);
        const nextTopology = topologySignature(normalized);
        const topologyChanged = topologyRef.current !== nextTopology;

        if (!topologyChanged) {
            const nextNodeById = new Map(normalized.nodes.map((node) => [node.id, node] as const));
            const mergedNodes: SimNode[] = [];
            nodesRef.current.forEach((oldNode) => {
                const next = nextNodeById.get(oldNode.id);
                if (!next) return;
                mergedNodes.push({
                    ...oldNode,
                    ...next,
                    vx: 0,
                    vy: 0,
                });
            });

            const nodeById = new Map(mergedNodes.map((node) => [node.id, node] as const));
            const mergedLinks: SimLink[] = normalized.edges.map((edge) => ({
                id: edge.id,
                source: nodeById.get(edge.source) ?? edge.source,
                target: nodeById.get(edge.target) ?? edge.target,
                kind: edge.kind,
                label: edge.label,
            }));

            nodesRef.current = mergedNodes;
            linksRef.current = mergedLinks;
            setSnapshot(normalized);
            setTick((value) => value + 1);

            setLoadState({
                nodeCount: normalized.nodes.length,
                edgeCount: normalized.edges.length,
                lastUpdated: new Date().toLocaleTimeString(),
                error: null,
            });

            return;
        }

        const previousPositions = new Map<string, { x: number; y: number }>();
        nodesRef.current.forEach((node) => {
            if (typeof node.x === 'number' && typeof node.y === 'number') {
                previousPositions.set(node.id, { x: node.x, y: node.y });
            }
        });

        const centerX = viewport.width / 2;
        const centerY = viewport.height / 2;

        const simNodes: SimNode[] = normalized.nodes.map((node, index) => {
            const prev = previousPositions.get(node.id);
            const angle = (index / Math.max(normalized.nodes.length, 1)) * Math.PI * 2;
            const fallbackX = centerX + Math.cos(angle) * 240;
            const fallbackY = centerY + Math.sin(angle) * 220;

            return {
                ...node,
                x: prev?.x ?? fallbackX,
                y: prev?.y ?? fallbackY,
            };
        });

        const simLinks: SimLink[] = normalized.edges.map((edge) => ({
            id: edge.id,
            source: edge.source,
            target: edge.target,
            kind: edge.kind,
            label: edge.label,
        }));

        simulationRef.current?.stop();

        const minX = NODE_RADIUS + 24;
        const maxX = Math.max(minX, viewport.width - NODE_RADIUS - 24);
        const minY = NODE_RADIUS + 24;
        const maxY = Math.max(minY, viewport.height - NODE_RADIUS - 24);

        const simulation = forceSimulation<SimNode>(simNodes)
            .force('link', forceLink<SimNode, SimLink>(simLinks).id((d) => d.id).distance(170).strength(0.42))
            .force('charge', forceManyBody<SimNode>().strength(-420))
            .force('collide', forceCollide<SimNode>().radius(NODE_RADIUS + 22).strength(0.95))
            .force('center', forceCenter<SimNode>(centerX, centerY))
            .alpha(0.9)
            .alphaDecay(0.08)
            .velocityDecay(0.42)
            .on('tick', () => {
                simNodes.forEach((node) => {
                    if (typeof node.x === 'number') {
                        node.x = Math.max(minX, Math.min(maxX, node.x));
                    }
                    if (typeof node.y === 'number') {
                        node.y = Math.max(minY, Math.min(maxY, node.y));
                    }
                });
                setTick((value) => value + 1);
            });

        if (settleTimeoutRef.current) {
            window.clearTimeout(settleTimeoutRef.current);
        }
        settleTimeoutRef.current = window.setTimeout(() => {
            simulation.stop();
        }, 1800);

        simulationRef.current = simulation;
        nodesRef.current = simNodes;
        linksRef.current = simLinks;
        topologyRef.current = nextTopology;

        setSnapshot(normalized);
        setLoadState({
            nodeCount: normalized.nodes.length,
            edgeCount: normalized.edges.length,
            lastUpdated: new Date().toLocaleTimeString(),
            error: null,
        });

        if (selectedNodeId && !normalized.nodes.some((node) => node.id === selectedNodeId)) {
            setSelectedNodeId(null);
        }

        if (linkSource && !normalized.nodes.some((node) => node.id === linkSource)) {
            setLinkSource(null);
        }
    }, [linkSource, selectedNodeId, viewport.height, viewport.width]);

    const loadNodes = useCallback(async () => {
        try {
            const [nodesResult, currentPolicies] = await Promise.all([
                fetchNodesWithDiagnostics(),
                listNetworkPolicies(),
            ]);

            if (nodesResult.error) {
                setLoadState((prev) => ({
                    ...prev,
                    error: nodesResult.error,
                }));
                return;
            }

            const orchestratorNodes = nodesResult.nodes;
            const runningNodes = orchestratorNodes.filter((n: OrchestratorNode) => n.active);

            const peerData = await Promise.all(
                runningNodes.map(async (node) => {
                    const [localPeerId, peers, reservedPeers] = await Promise.all([
                        getLocalPeerId(node.name),
                        getPeers(node.name),
                        getReservedPeers(node.name),
                    ]);

                    const reservedPeerIds = reservedPeers
                        .map((addr) => {
                            const parts = addr.split('/');
                            return parts[parts.length - 1] ?? '';
                        })
                        .filter(Boolean);

                    return {
                        nodeName: node.name,
                        localPeerId,
                        peers,
                        peerCount: peers.length,
                        reservedPeerIds,
                    };
                }),
            );

            const peerIdToNodeName = new Map<string, string>();
            peerData.forEach((pd) => {
                if (pd.localPeerId) {
                    peerIdToNodeName.set(pd.localPeerId, pd.nodeName);
                }
            });

            const peerEdges: CanvasEdge[] = [];
            const drawn = new Set<string>();
            const blockedPairs = buildBlockedPairSet(currentPolicies);
            const visiblePeerCountMap = new Map<string, number>();

            peerData.forEach((pd) => {
                visiblePeerCountMap.set(
                    pd.nodeName,
                    pd.peers.filter((peerId) => {
                        const targetNode = peerIdToNodeName.get(peerId);
                        return !targetNode || !hasBlockedPair(blockedPairs, pd.nodeName, targetNode);
                    }).length,
                );

                pd.peers.forEach((peerId) => {
                    const targetNode = peerIdToNodeName.get(peerId);
                    if (!targetNode) return;
                    if (hasBlockedPair(blockedPairs, pd.nodeName, targetNode)) return;

                    const edgeKey = [pd.nodeName, targetNode].sort().join('|');
                    if (drawn.has(edgeKey)) return;

                    drawn.add(edgeKey);
                    const isReserved = pd.reservedPeerIds.includes(peerId);

                    peerEdges.push({
                        id: `peer-${edgeKey}`,
                        source: pd.nodeName,
                        target: targetNode,
                        kind: isReserved ? 'reserved-peer' : 'peer',
                        label: isReserved ? 'Reserved' : undefined,
                    });
                });
            });

            const policyGroups = new Map<string, NetworkPolicy[]>();
            currentPolicies.forEach((policy: NetworkPolicy) => {
                const edgeKey = [policy.source_node, policy.destination_node].sort().join('|');
                if (!policyGroups.has(edgeKey)) {
                    policyGroups.set(edgeKey, []);
                }
                policyGroups.get(edgeKey)!.push(policy);
            });

            const policyEdges: CanvasEdge[] = Array.from(policyGroups.entries()).map(([key, policies]) => {
                const source = policies[0].source_node;
                const target = policies[0].destination_node;

                const hasBlock = policies.some(p => p.policy_type === 'connectivity-block');
                const hasLatency = policies.some(p => p.policy_type === 'latency');
                const hasLoss = policies.some(p => p.policy_type === 'packet-loss');

                let kind: EdgeKind = 'policy-block';
                if (policies.length > 1) {
                    kind = 'policy-multiple';
                } else if (hasBlock) {
                    kind = 'policy-block';
                } else if (hasLoss) {
                    kind = 'policy-packet-loss';
                } else if (hasLatency) {
                    kind = 'policy-latency';
                }

                const parts = [];
                if (hasBlock) parts.push('Block');
                if (hasLatency) parts.push('Latency');
                if (hasLoss) parts.push('Loss');

                return {
                    id: `policy-${key}`,
                    source,
                    target,
                    kind,
                    label: parts.join(' + '),
                };
            });

            const nodes: CanvasNode[] = orchestratorNodes.map((node) => ({
                id: node.name,
                label: node.name,
                status: node.active ? 'Running' : 'Stopped',
                isValidator: node.is_validator,
                peerCount: visiblePeerCountMap.get(node.name) ?? 0,
            }));

            setupSimulation({
                nodes,
                edges: viewMode === 'network' ? policyEdges : peerEdges,
            });
        } catch (error) {
            setLoadState((prev) => ({
                ...prev,
                error: toErrorText(error),
            }));
        }
    }, [setupSimulation, viewMode]);

    const connectNodes = useCallback(
        async (source: string, target: string) => {
            setBusy(true);
            try {
                await addReservedPeers(source, [target]);
                setMessage(`Linked ${source} -> ${target}`);
                await loadNodes();
            } catch (error) {
                setMessage(`Failed to link ${source} -> ${target}: ${toErrorText(error)}`);
            } finally {
                setBusy(false);
            }
        },
        [loadNodes],
    );

    const handleStartStop = useCallback(async () => {
        if (!selectedNodeId) return;

        const selected = nodeMap.get(selectedNodeId);
        if (!selected) return;

        setBusy(true);
        try {
            if (selected.status === 'Running') {
                await stopNode(selected.id);
                setMessage(`Stopped ${selected.id}`);
            } else {
                await startNode(selected.id);
                setMessage(`Started ${selected.id}`);
            }

            await loadNodes();
        } catch (error) {
            setMessage(`Failed to change state for ${selected.id}: ${toErrorText(error)}`);
        } finally {
            setBusy(false);
        }
    }, [loadNodes, nodeMap, selectedNodeId]);

    useEffect(() => {
        const container = containerRef.current;
        if (!container) return;

        const observer = new ResizeObserver(() => {
            const rect = container.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                setViewport({ width: rect.width, height: rect.height });
            }
        });

        observer.observe(container);

        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            setViewport({ width: rect.width, height: rect.height });
        }

        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        if (viewMode === 'network') {
            setLinkMode(false);
            setLinkSource(null);
            setSelectedNodeId(null);
        }
    }, [viewMode]);

    useEffect(() => {
        setSelectedNodeId(externalSelectedNodeId ?? null);
    }, [externalSelectedNodeId]);

    useEffect(() => {
        loadNodes();
    }, [loadNodes, refreshTrigger]);

    useEffect(() => {
        const interval = setInterval(loadNodes, 5000);
        return () => clearInterval(interval);
    }, [loadNodes]);

    useEffect(() => {
        if (snapshot.nodes.length === 0) return;

        const simulation = simulationRef.current;
        if (!simulation) return;

        simulation
            .force('center', forceCenter<SimNode>(viewport.width / 2, viewport.height / 2))
            .alpha(0.3)
            .restart();
    }, [snapshot.nodes.length, viewport.height, viewport.width]);

    useEffect(() => {
        return () => {
            if (settleTimeoutRef.current) {
                window.clearTimeout(settleTimeoutRef.current);
            }
            simulationRef.current?.stop();
        };
    }, []);

    const nodes = nodesRef.current;
    const links = linksRef.current;

    const selectedNode = selectedNodeId ? nodeMap.get(selectedNodeId) ?? null : null;
    const selectedNetworkPair =
        viewMode === 'network' && networkSource && networkDestination
            ? {
                source: nodes.find((node) => node.id === networkSource),
                destination: nodes.find((node) => node.id === networkDestination),
            }
            : null;

    return (
        <div ref={containerRef} className="relative w-full h-full">
            <svg
                ref={svgRef}
                className="absolute inset-0 w-full h-full touch-none"
                viewBox={`0 0 ${viewport.width} ${viewport.height}`}
            >
                <g transform={`translate(${translateX} ${translateY}) scale(${scale})`}>
                    {links.map((link) => {
                        const source = resolveLinkNode(link.source, nodes);
                        const target = resolveLinkNode(link.target, nodes);
                        if (!source || !target) return null;

                        const style = edgeStyle(link.kind);
                        const midX = ((source.x ?? 0) + (target.x ?? 0)) / 2;
                        const midY = ((source.y ?? 0) + (target.y ?? 0)) / 2;

                        return (
                            <g
                                key={link.id}
                                onClick={viewMode === 'network' && link.kind.startsWith('policy-') ? () => onNetworkSelect(source.id, target.id) : undefined}
                                className={viewMode === 'network' && link.kind.startsWith('policy-') ? 'cursor-pointer' : ''}
                            >
                                {viewMode === 'network' && link.kind.startsWith('policy-') && (
                                    <line
                                        x1={source.x ?? 0}
                                        y1={source.y ?? 0}
                                        x2={target.x ?? 0}
                                        y2={target.y ?? 0}
                                        stroke="transparent"
                                        strokeWidth={20}
                                    />
                                )}
                                <line
                                    x1={source.x ?? 0}
                                    y1={source.y ?? 0}
                                    x2={target.x ?? 0}
                                    y2={target.y ?? 0}
                                    stroke={style.stroke}
                                    strokeWidth={style.strokeWidth}
                                    strokeDasharray={style.dashArray}
                                    opacity={0.95}
                                />
                                {link.label && (
                                    <text
                                        x={midX}
                                        y={midY - 8}
                                        fill="#f8fafc"
                                        fontSize={11}
                                        textAnchor="middle"
                                        stroke="#020617"
                                        strokeWidth={0.7}
                                        paintOrder="stroke"
                                    >
                                        {link.label}
                                    </text>
                                )}
                            </g>
                        );
                    })}

                    {selectedNetworkPair?.source && selectedNetworkPair?.destination && (
                        <g pointerEvents="none">
                            <line
                                x1={selectedNetworkPair.source.x ?? 0}
                                y1={selectedNetworkPair.source.y ?? 0}
                                x2={selectedNetworkPair.destination.x ?? 0}
                                y2={selectedNetworkPair.destination.y ?? 0}
                                stroke="#22d3ee"
                                strokeWidth={4}
                                opacity={0.95}
                            />
                        </g>
                    )}

                    {nodes.map((node) => {
                        const isSelected = selectedNodeId === node.id;
                        const isLinkSource = linkSource === node.id;
                        const isNetworkSource = viewMode === 'network' && networkSource === node.id;
                        const isNetworkDestination = viewMode === 'network' && networkDestination === node.id;
                        const fill = node.status !== 'Running' ? '#52525b' : node.isValidator ? '#2563eb' : '#16a34a';

                        let stroke = node.status !== 'Running' ? '#a1a1aa' : node.isValidator ? '#93c5fd' : '#86efac';
                        if (isSelected) stroke = '#f59e0b';
                        if (isLinkSource) stroke = '#fb923c';
                        if (isNetworkSource) stroke = '#fbbf24';
                        if (isNetworkDestination) stroke = '#ec4899';

                        return (
                            <g
                                key={node.id}
                                transform={`translate(${node.x ?? 0} ${node.y ?? 0})`}
                                onClick={() => {
                                    setSelectedNodeId(node.id);

                                    if (viewMode === 'network') {
                                        if (node.status !== 'Running') {
                                            setMessage('Network policies can only be edited for running nodes.');
                                            return;
                                        }

                                        let newSource = networkSource;
                                        let newDestination = networkDestination;

                                        if (!networkSource || (networkSource && networkDestination)) {
                                            newSource = node.id;
                                            newDestination = '';
                                        } else if (networkSource === node.id) {
                                            newSource = '';
                                            newDestination = '';
                                        } else {
                                            newDestination = node.id;
                                        }

                                        onNetworkSelect(newSource, newDestination);
                                        return;
                                    }

                                    if (viewMode === 'validator') {
                                        onValidatorNodeSelect?.(node.id);
                                        return;
                                    }

                                    if (!linkMode) {
                                        onInspectNode(node.id);
                                        return;
                                    }

                                    if (!linkSource) {
                                        setLinkSource(node.id);
                                        setMessage(`Source selected: ${node.id}. Select target node.`);
                                        return;
                                    }

                                    if (linkSource === node.id) {
                                        setLinkSource(null);
                                        setMessage('Link source cleared.');
                                        return;
                                    }

                                    void connectNodes(linkSource, node.id);
                                    setLinkSource(null);
                                }}
                                className="cursor-pointer"
                            >
                                <circle
                                    r={NODE_RADIUS}
                                    fill={fill}
                                    stroke={stroke}
                                    strokeWidth={isLinkSource || isSelected || isNetworkSource || isNetworkDestination ? 6 : 4}
                                />
                                <text
                                    y={4}
                                    textAnchor="middle"
                                    fill="#ffffff"
                                    fontWeight={700}
                                    fontSize={14}
                                    stroke="#020617"
                                    strokeWidth={1.2}
                                    paintOrder="stroke"
                                >
                                    {node.label}
                                </text>
                            </g>
                        );
                    })}
                </g>
            </svg>

            <div
                className="pointer-events-none absolute inset-0 opacity-25"
                style={{
                    backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(148,163,184,0.45) 1px, transparent 0)',
                    backgroundSize: '18px 18px',
                }}
            />

            <div className="pointer-events-none absolute top-24 left-6 z-20 flex gap-3">
                <div className="pointer-events-auto bg-slate-950/85 border border-white/10 rounded-xl px-4 py-3 text-xs text-slate-300 backdrop-blur-md min-w-[220px]">
                    <div className="font-semibold text-slate-100 mb-2">{viewMode === 'peer' ? 'Peer Connectivity' : 'Network Connectivity'}</div>
                    <div className="flex items-center gap-2"><span className="inline-block w-2.5 h-2.5 rounded-full bg-blue-500" />Validator</div>
                    <div className="flex items-center gap-2"><span className="inline-block w-2.5 h-2.5 rounded-full bg-green-500" />Full Node</div>
                    <div className="flex items-center gap-2"><span className="inline-block w-2.5 h-2.5 rounded-full bg-zinc-500" />Stopped</div>
                    {viewMode === 'peer' ? (
                        <div className="mt-2 text-[11px] text-slate-400">Dashed pink link = reserved peer</div>
                    ) : (
                        <div className="mt-2 text-[11px] text-slate-400">Solid cyan line = selected pair. Red line = partition policy.</div>
                    )}
                    <div className="mt-2 pt-2 border-t border-white/10 text-[11px] text-slate-400">
                        {loadState.nodeCount} nodes · {loadState.edgeCount} links
                        {loadState.lastUpdated ? ` · ${loadState.lastUpdated}` : ''}
                    </div>
                </div>

                <div className="pointer-events-auto bg-slate-950/85 border border-white/10 rounded-xl p-2 backdrop-blur-md flex flex-col gap-2">
                    <button
                        type="button"
                        onClick={() => setScale((value) => Math.min(2.2, value * 1.12))}
                        className="p-2 rounded-md bg-white/5 hover:bg-white/10 text-white transition-colors"
                        title="Zoom in"
                    >
                        <ZoomIn size={15} />
                    </button>
                    <button
                        type="button"
                        onClick={() => setScale((value) => Math.max(0.45, value / 1.12))}
                        className="p-2 rounded-md bg-white/5 hover:bg-white/10 text-white transition-colors"
                        title="Zoom out"
                    >
                        <ZoomOut size={15} />
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setScale(1);
                            setPan({ x: 0, y: 0 });
                        }}
                        className="px-2 py-1 text-[11px] rounded-md bg-white/5 hover:bg-white/10 text-white transition-colors"
                        title="Fit graph"
                    >
                        Fit
                    </button>
                </div>
            </div>

            <div className="pointer-events-none absolute bottom-[6.75rem] left-1/2 -translate-x-1/2 z-20">
                <div className="pointer-events-auto bg-slate-950/85 border border-white/10 rounded-full px-3 py-2 backdrop-blur-md flex items-center gap-2">
                    <div className="flex items-center gap-1 bg-black/30 rounded-full p-1 border border-white/10">
                        <button
                            type="button"
                            onClick={() => onViewModeChange('peer')}
                            className={`px-3 py-1.5 rounded-full text-sm transition-colors ${viewMode === 'peer' ? 'bg-white/15 text-white' : 'text-slate-300 hover:bg-white/10'}`}
                        >
                            Peer
                        </button>
                        <button
                            type="button"
                            onClick={() => onViewModeChange('network')}
                            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-sm transition-colors ${viewMode === 'network' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-300 hover:bg-white/10'}`}
                        >
                            <Network size={13} />
                            Network
                        </button>
                        <button
                            type="button"
                            onClick={() => onViewModeChange('validator')}
                            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-sm transition-colors ${viewMode === 'validator' ? 'bg-purple-500/20 text-purple-300' : 'text-slate-300 hover:bg-white/10'}`}
                        >
                            <ShieldCheck size={13} />
                            Validator
                        </button>
                    </div>

                    {viewMode === 'peer' && (
                        <>
                            <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                    setLinkMode((current) => {
                                        const next = !current;
                                        if (!next) {
                                            setLinkSource(null);
                                            setMessage('Link mode disabled.');
                                        } else {
                                            setMessage('Link mode enabled. Select source, then target.');
                                        }
                                        return next;
                                    });
                                }}
                                className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm transition-colors ${linkMode ? 'bg-orange-500/25 text-orange-300 border border-orange-400/30' : 'bg-white/5 text-white hover:bg-white/10 border border-white/10'}`}
                            >
                                {linkMode ? <Unlink size={14} /> : <Link2 size={14} />}
                                {linkMode ? 'Cancel Linking' : 'Link Nodes'}
                            </button>

                            {linkMode && (
                                <div className="text-xs text-slate-300">
                                    {linkSource ? `Source: ${linkSource}. Select target.` : 'Select source node'}
                                </div>
                            )}
                        </>
                    )}

                    {viewMode === 'network' && (
                        <div className="text-xs text-slate-300">
                            {networkSource && networkDestination
                                ? `Pair: ${networkSource} <-> ${networkDestination}`
                                : networkSource
                                    ? `Source: ${networkSource}. Select destination.`
                                    : 'Select source and destination nodes'}
                        </div>
                    )}
                </div>
            </div>            {viewMode === 'peer' && selectedNode && (
                <div className="absolute bottom-[7.25rem] left-6 z-20 w-72 bg-slate-950/90 border border-white/10 rounded-xl p-4 backdrop-blur-lg">
                    <div className="text-xs uppercase tracking-wide text-slate-400 mb-1">Selected Node</div>
                    <div className="text-lg font-semibold text-white mb-1">{selectedNode.label}</div>
                    <div className="text-xs text-slate-300 mb-3">
                        {selectedNode.isValidator ? 'Validator' : 'Full Node'} · {selectedNode.status} · {selectedNode.peerCount} peers
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            onClick={handleStartStop}
                            disabled={busy}
                            className={`col-span-2 flex items-center justify-center gap-1 px-2 py-2 rounded-md text-xs font-medium ${selectedNode.status === 'Running' ? 'bg-red-500/20 text-red-300 hover:bg-red-500/30' : 'bg-green-500/20 text-green-300 hover:bg-green-500/30'} disabled:opacity-60`}
                        >
                            {selectedNode.status === 'Running' ? <Square size={12} /> : <Plus size={12} />}
                            {selectedNode.status === 'Running' ? 'Stop' : 'Start'}
                        </button>
                        <button
                            type="button"
                            onClick={() => selectedNodeId && onDeleteNode?.(selectedNodeId)}
                            className="col-span-2 flex items-center justify-center gap-1 px-2 py-2 rounded-md bg-rose-500/20 text-rose-300 hover:bg-rose-500/30 text-xs font-medium"
                        >
                            <Trash2 size={12} /> Delete Node
                        </button>
                    </div>
                </div>
            )}

            {loadState.nodeCount === 0 && !loadState.error && (
                <div className="absolute inset-x-0 top-20 z-20 mx-auto w-fit bg-black/75 border border-white/10 rounded-lg px-4 py-2 text-xs text-slate-300 backdrop-blur-sm">
                    No nodes received from orchestrator yet.
                </div>
            )}

            {loadState.error && (
                <div className="absolute top-16 right-4 z-20 max-w-sm bg-rose-950/70 border border-rose-500/30 rounded-lg px-3 py-2 text-xs text-rose-200 backdrop-blur-sm">
                    Graph load error: {loadState.error}
                </div>
            )}

            {message && (
                <div className="absolute top-4 right-4 z-20 max-w-sm bg-black/70 border border-white/10 rounded-lg px-3 py-2 text-xs text-slate-200 backdrop-blur-sm">
                    {message}
                </div>
            )}
        </div>
    );
}
