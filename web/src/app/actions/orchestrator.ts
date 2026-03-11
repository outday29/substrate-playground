'use server'

export interface OrchestratorNode {
    name: string;
    active: boolean;
    is_validator: boolean;
}

interface CreateNodeResponse {
    name: string;
    status: string;
    message: string;
    rpc_url: string;
    bootnode: string;
    forward_command: string;
}

interface OrchestratorResponse {
    nodes: OrchestratorNode[];
}

export interface FetchNodesResult {
    nodes: OrchestratorNode[];
    error: string | null;
}

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_URL || 'http://localhost:3001';

export async function fetchNodes(): Promise<OrchestratorNode[]> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            const errorText = await res.text();
            console.error('Failed to fetch nodes:', res.status, res.statusText, errorText);
            return [];
        }

        const data: OrchestratorResponse = await res.json();
        return data.nodes;
    } catch (error) {
        console.error('Error fetching nodes from orchestrator:', error);
        return [];
    }
}

export async function fetchNodesWithDiagnostics(): Promise<FetchNodesResult> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            const errorText = await res.text();
            return {
                nodes: [],
                error: `HTTP ${res.status} ${res.statusText}: ${errorText}`,
            };
        }

        const data: OrchestratorResponse = await res.json();
        return {
            nodes: data.nodes,
            error: null,
        };
    } catch (error) {
        return {
            nodes: [],
            error: `Network error: ${error instanceof Error ? error.message : String(error)}`,
        };
    }
}

export interface NetworkKey {
    name: string;
    key: string;
}

export async function fetchNetworkKeys(): Promise<NetworkKey[]> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/network-keys`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            console.error('Failed to fetch network keys:', res.status, res.statusText);
            return [];
        }

        return await res.json();
    } catch (error) {
        console.error('Error fetching network keys:', error);
        return [];
    }
}

export async function createNode(name?: string, bootnodes?: string[], validator?: boolean, networkKey?: string): Promise<CreateNodeResponse> {
    console.log(`[createNode action] Called with name: ${name}, URL: ${ORCHESTRATOR_URL}`);
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                name: name || null,
                bootnodes: bootnodes || null,
                validator: validator || false,
                network_key: networkKey || null,
            }),
            cache: 'no-store',
        });

        console.log(`[createNode action] Response status: ${res.status}`);

        if (!res.ok) {
            const errorText = await res.text();
            console.error(`[createNode action] Error response: ${errorText}`);
            throw new Error(`Failed to create node: ${res.statusText} - ${errorText}`);
        }

        const data = await res.json();
        console.log(`[createNode action] Success response:`, data);
        return data;
    } catch (e) {
        console.error(`[createNode action] Threw exception:`, e);
        throw e;
    }
}

export async function stopNode(name: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/stop`, {
        method: 'POST',
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to stop node: ${res.statusText} - ${errorText}`);
    }
}

export async function startNode(name: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/start`, {
        method: 'POST',
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to start node: ${res.statusText} - ${errorText}`);
    }
}

export async function restartNode(name: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/restart`, {
        method: 'POST',
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to restart node: ${res.statusText} - ${errorText}`);
    }
}

export async function deleteNode(name: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}`, {
        method: 'DELETE',
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to delete node: ${res.statusText} - ${errorText}`);
    }
}

export async function insertKeys(name: string, keyType?: string, suri?: string, publicKey?: string, identity?: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/keys`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            key_type: keyType || null,
            suri: suri || null,
            public_key: publicKey || null,
            identity: identity || null,
        }),
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to insert keys: ${res.statusText} - ${errorText}`);
    }
}

export async function getInsertedKeys(name: string): Promise<string[]> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/keys`, {
        method: 'GET',
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to fetch insert keys: ${res.statusText} - ${errorText}`);
    }

    return res.json();
}


export async function registerValidator(name: string, identity: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/register`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            identity,
        }),
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to register validator: ${res.statusText} - ${errorText}`);
    }
}

export async function addReservedPeers(name: string, peers: string[]): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/peers`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            peers,
        }),
        cache: 'no-store',
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to add reserved peers: ${res.statusText} - ${errorText}`);
    }
}


export async function getReservedPeers(name: string): Promise<string[]> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/reserved-peers`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            const errorText = await res.text();
            console.error('Failed to fetch reserved peers:', res.status, res.statusText, errorText);
            return [];
        }

        const data: string[] = await res.json();
        return data;
    } catch (error) {
        console.error('Error fetching reserved peers:', error);
        return [];
    }
}

export async function getLocalPeerId(name: string): Promise<string | null> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/local-peer-id`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            const errorText = await res.text();
            console.error('Failed to fetch local peer ID:', res.status, res.statusText, errorText);
            return null;
        }

        const data: string = await res.json();
        return data;
    } catch (error) {
        console.error('Error fetching local peer ID:', error);
        return null;
    }
}

export async function getPeers(name: string): Promise<string[]> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/peers`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            const errorText = await res.text();
            console.error('Failed to fetch peers:', res.status, res.statusText, errorText);
            return [];
        }

        const data: string[] = await res.json();
        return data;
    } catch (error) {
        console.error('Error fetching peers:', error);
        return [];
    }
}

export interface ActiveValidatorsResponse {
    validators: string[];
}

export async function getActiveValidators(name: string): Promise<string[]> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/nodes/${name}/active-validators`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            const errorText = await res.text();
            console.error('Failed to fetch active validators:', res.status, res.statusText, errorText);
            return [];
        }

        const data: ActiveValidatorsResponse = await res.json();
        return data.validators;
    } catch (error) {
        console.error('Error fetching active validators:', error);
        return [];
    }
}
