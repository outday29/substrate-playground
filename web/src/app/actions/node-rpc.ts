'use server'

interface RpcResponse<T> {
    jsonrpc: string;
    result: T;
    id: number;
    error?: {
        code: number;
        message: string;
    };
}

export interface NodeInfo {
    name: string;
    chain: string;
    version: string;
    localPeerId: string;
    health: {
        peers: number;
        isSyncing: boolean;
        shouldHavePeers: boolean;
    };
    connectedPeers: {
        peerId: string;
        roles: string;
        bestHash: string;
        bestNumber: number;
    }[];
    latestBlock: {
        number: string;
        hash: string;
        parentHash: string;
        stateRoot: string;
        extrinsicsRoot: string;
    };
}

async function callRpc<T>(endpoint: string, method: string, params: any[] = []): Promise<T> {
    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                method,
                params,
            }),
            cache: 'no-store', // Ensure we always get fresh data
        });

        if (!res.ok) {
            throw new Error(`HTTP error! status: ${res.status}`);
        }

        const data: RpcResponse<T> = await res.json();
        if (data.error) {
            throw new Error(data.error.message);
        }

        return data.result;
    } catch (error) {
        console.error(`RPC Error (${method}):`, error);
        throw error;
    }
}

export async function fetchNodeInfo(endpoint: string): Promise<NodeInfo> {
    // Ensure protocol is present
    if (!endpoint.startsWith('http')) {
        endpoint = `http://${endpoint}`;
    }

    // Parallelize calls for efficiency
    const [name, chain, version, localPeerId, health, header, peers] = await Promise.all([
        callRpc<string>(endpoint, 'system_name'),
        callRpc<string>(endpoint, 'system_chain'),
        callRpc<string>(endpoint, 'system_version'),
        callRpc<string>(endpoint, 'system_localPeerId'),
        callRpc<any>(endpoint, 'system_health'),
        callRpc<any>(endpoint, 'chain_getHeader'),
        callRpc<any[]>(endpoint, 'system_peers'),
    ]);

    return {
        name,
        chain,
        version,
        localPeerId,
        health: {
            peers: health.peers,
            isSyncing: health.isSyncing,
            shouldHavePeers: health.shouldHavePeers,
        },
        connectedPeers: peers ? peers.map(p => ({
            peerId: p.peerId,
            roles: p.roles,
            bestHash: p.bestHash,
            bestNumber: p.bestNumber,
        })) : [],
        latestBlock: {
            number: header.number, // Hex string
            hash: await callRpc<string>(endpoint, 'chain_getBlockHash'), // Get hash of latest block
            parentHash: header.parentHash,
            stateRoot: header.stateRoot,
            extrinsicsRoot: header.extrinsicsRoot,
        },
    };
}
