'use server'

export interface NetworkPolicy {
    name: string;
    policy_type: string;
    source_node: string;
    destination_node: string;
    details?: string;
}

interface NetworkPolicyResponse {
    policy_name: string;
    status: string;
    message: string;
}

interface ListPoliciesResponse {
    policies: NetworkPolicy[];
}

const ORCHESTRATOR_URL = process.env.ORCHESTRATOR_URL || 'http://localhost:3001';

export async function blockConnectivity(sourceNode: string, destNode: string): Promise<NetworkPolicyResponse> {
    const res = await fetch(`${ORCHESTRATOR_URL}/network/block`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            source_node: sourceNode,
            destination_node: destNode,
        }),
        cache: 'no-store',
    });

    if (!res.ok) {
        throw new Error(`Failed to block connectivity: ${res.statusText}`);
    }

    return await res.json();
}

export async function addLatency(sourceNode: string, destNode: string, latencyMs: number): Promise<NetworkPolicyResponse> {
    const res = await fetch(`${ORCHESTRATOR_URL}/network/latency`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            source_node: sourceNode,
            destination_node: destNode,
            latency_ms: latencyMs,
        }),
        cache: 'no-store',
    });

    if (!res.ok) {
        throw new Error(`Failed to add latency: ${res.statusText}`);
    }

    return await res.json();
}

export async function addPacketLoss(sourceNode: string, destNode: string, lossPercent: number): Promise<NetworkPolicyResponse> {
    const res = await fetch(`${ORCHESTRATOR_URL}/network/packet-loss`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            source_node: sourceNode,
            destination_node: destNode,
            loss_percent: lossPercent,
        }),
        cache: 'no-store',
    });

    if (!res.ok) {
        throw new Error(`Failed to add packet loss: ${res.statusText}`);
    }

    return await res.json();
}

export async function listNetworkPolicies(): Promise<NetworkPolicy[]> {
    try {
        const res = await fetch(`${ORCHESTRATOR_URL}/network/policies`, {
            cache: 'no-store',
        });

        if (!res.ok) {
            console.error('Failed to fetch network policies:', res.status, res.statusText);
            return [];
        }

        const data: ListPoliciesResponse = await res.json();
        return data.policies;
    } catch (error) {
        console.error('Error fetching network policies:', error);
        return [];
    }
}

export async function deleteNetworkPolicy(policyName: string): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/network/policies/${policyName}`, {
        method: 'DELETE',
        cache: 'no-store',
    });

    if (!res.ok) {
        throw new Error(`Failed to delete policy: ${res.statusText}`);
    }
}

export async function clearAllPolicies(): Promise<void> {
    const res = await fetch(`${ORCHESTRATOR_URL}/network/policies`, {
        method: 'DELETE',
        cache: 'no-store',
    });

    if (!res.ok) {
        throw new Error(`Failed to clear policies: ${res.statusText}`);
    }
}
