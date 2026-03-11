export interface NetworkPolicyLike {
    policy_type: string;
    source_node: string;
    destination_node: string;
}

export function networkPairKey(source: string, destination: string): string {
    return [source, destination].sort().join('|');
}

export function buildBlockedPairSet(policies: NetworkPolicyLike[]): Set<string> {
    return new Set(
        policies
            .filter((policy) => policy.policy_type === 'connectivity-block')
            .map((policy) => networkPairKey(policy.source_node, policy.destination_node)),
    );
}

export function hasBlockedPair(
    blockedPairs: Set<string>,
    source: string,
    destination: string,
): boolean {
    return blockedPairs.has(networkPairKey(source, destination));
}

export function blockedNeighborsForNode(
    nodeName: string,
    policies: NetworkPolicyLike[],
): string[] {
    return policies.flatMap((policy) => {
        if (policy.policy_type !== 'connectivity-block') {
            return [];
        }

        if (policy.source_node === nodeName) {
            return [policy.destination_node];
        }

        if (policy.destination_node === nodeName) {
            return [policy.source_node];
        }

        return [];
    });
}
