'use server'

import { ApiPromise, HttpProvider } from '@polkadot/api';

interface NumberLike {
    toNumber(): number;
}

interface StringLike {
    toString(): string;
}

interface AccountDataLike {
    free?: StringLike;
    reserved?: StringLike;
}

interface HashLike {
    toHex(): string;
}

interface ExtrinsicLike {
    hash: HashLike;
    method: {
        method: StringLike;
        section: StringLike;
        args: unknown[];
    };
    isSigned: boolean;
}

interface DerivedBlockLike {
    block: {
        header: {
            number: NumberLike;
            parentHash: HashLike;
        };
        extrinsics: ExtrinsicLike[];
    };
    author?: StringLike;
}

function hasToNumber(value: unknown): value is NumberLike {
    return typeof value === 'object' && value !== null && 'toNumber' in value && typeof value.toNumber === 'function';
}

function getAccountData(accountInfo: unknown): AccountDataLike | null {
    if (typeof accountInfo !== 'object' || accountInfo === null || !('data' in accountInfo)) {
        return null;
    }

    const data = accountInfo.data;
    return typeof data === 'object' && data !== null ? (data as AccountDataLike) : null;
}

function toStringArray(value: unknown): string[] {
    return Array.isArray(value) ? value.map((item) => String(item)) : [];
}

export interface ClusterNodeInfo {
    name: string;
    version: string;
    blockTime: number;
}

export interface ExtrinsicInfo {
    hash: string;
    method: string;
    section: string;
    isSigned: boolean;
}

export interface BlockHistoryItem {
    number: number;
    hash: string;
    parentHash: string;
    extrinsics: ExtrinsicInfo[];
    author?: string;
    isFinalized: boolean;
    timestamp?: number;
}

export interface AccountBalance {
    accountId: string;
    free: string;
    reserved: string;
}

export interface SessionInfo {
    currentIndex: number;
    validators: string[];
}

export interface MembershipInfo {
    members: string[];
}

export interface ClusterInfo {
    nodeInfo: ClusterNodeInfo;
    accountBalances: AccountBalance[];
    sessionInfo: SessionInfo;
    membershipInfo: MembershipInfo;
}

export async function getClusterInfo(nodeName: string): Promise<ClusterInfo> {
    const provider = new HttpProvider(`http://${nodeName}.blockchain-playground.svc.cluster.local:9944`);
    const api = await ApiPromise.create({ provider, noInitWarn: true });

    try {
        // 1. Node Info
        const [name, version] = await Promise.all([
            api.rpc.system.name(),
            api.rpc.system.version()
        ]);

        let blockTime = 6000;
        if (api.consts.babe && api.consts.babe.expectedBlockTime) {
            blockTime = hasToNumber(api.consts.babe.expectedBlockTime)
                ? api.consts.babe.expectedBlockTime.toNumber()
                : blockTime;
        } else if (api.consts.timestamp && api.consts.timestamp.minimumPeriod) {
            blockTime = hasToNumber(api.consts.timestamp.minimumPeriod)
                ? api.consts.timestamp.minimumPeriod.toNumber() * 2
                : blockTime;
        }

        const nodeInfo: ClusterNodeInfo = {
            name: name.toString(),
            version: version.toString(),
            blockTime,
        };

        // 2. (Moved to getBlocks)

        // 3. Account Balances
        const accountBalances: AccountBalance[] = [];
        const entries = await api.query.system.account.entries();

        entries.forEach(([key, accountInfo]) => {
            const accountId = key.args[0].toString();
            const data = getAccountData(accountInfo);
            if (data) {
                accountBalances.push({
                    accountId,
                    free: data.free ? data.free.toString() : '0',
                    reserved: data.reserved ? data.reserved.toString() : '0'
                });
            }
        });

        // 4. Session Info
        let sessionInfo: SessionInfo = { currentIndex: 0, validators: [] };
        if (api.query.session) {
            const currentIndex = await api.query.session.currentIndex();
            const validators = await api.query.session.validators();
            sessionInfo = {
                currentIndex: hasToNumber(currentIndex) ? currentIndex.toNumber() : 0,
                validators: toStringArray(validators),
            };
        }

        // 5. Membership Info
        let membershipInfo: MembershipInfo = { members: [] };
        const membershipQuery = api.query.membership as { members?: () => Promise<unknown> } | undefined;
        if (membershipQuery?.members) {
            const members = await membershipQuery.members();
            membershipInfo = {
                members: toStringArray(members),
            };
        }

        return {
            nodeInfo,
            accountBalances,
            sessionInfo,
            membershipInfo,
        };
    } catch (error) {
        console.error("Failed to get cluster info:", error);
        throw error; // Let frontend handle gracefully
    } finally {
        await api.disconnect();
    }
}

export async function getBlocks(nodeName: string, startHash?: string, count: number = 10): Promise<{ blocks: BlockHistoryItem[], nextHash?: string }> {
    const provider = new HttpProvider(`http://${nodeName}.blockchain-playground.svc.cluster.local:9944`);
    const api = await ApiPromise.create({ provider, noInitWarn: true });

    try {
        const blocksHistory: BlockHistoryItem[] = [];
        let currentHash: string | undefined = startHash ?? (await api.rpc.chain.getBlockHash()).toHex();

        const finalizedHash = await api.rpc.chain.getFinalizedHead();
        const finalizedHeader = await api.rpc.chain.getHeader(finalizedHash);
        const finalizedNumber = finalizedHeader.number.toNumber();

        for (let i = 0; i < count; i++) {
            if (!currentHash) break;

            try {
                const signedBlock = await api.derive.chain.getBlock(currentHash) as unknown as DerivedBlockLike;
                if (!signedBlock) break;

                const header = signedBlock.block.header;
                const author = signedBlock.author?.toString();
                const blockNumber = header.number.toNumber();

                const extrinsics: ExtrinsicInfo[] = signedBlock.block.extrinsics.map(ext => ({
                    hash: ext.hash.toHex(),
                    method: ext.method.method.toString(),
                    section: ext.method.section.toString(),
                    isSigned: ext.isSigned
                }));

                const timestampExt = signedBlock.block.extrinsics.find(
                    ext => ext.method.section === 'timestamp' && ext.method.method === 'set'
                );
                let timestamp: number | undefined;
                const timestampArg = timestampExt?.method.args[0];
                if (hasToNumber(timestampArg)) {
                    timestamp = timestampArg.toNumber();
                }

                blocksHistory.push({
                    number: blockNumber,
                    hash: currentHash,
                    parentHash: header.parentHash.toHex(),
                    extrinsics,
                    author,
                    isFinalized: blockNumber <= finalizedNumber,
                    timestamp
                });

                if (blockNumber === 0) {
                    currentHash = undefined;
                    break;
                }
                currentHash = header.parentHash.toHex();
            } catch (e) {
                console.error("Error fetching block", currentHash, e);
                break;
            }
        }

        return {
            blocks: blocksHistory,
            nextHash: currentHash
        };
    } catch (error) {
        console.error("Failed to get blocks:", error);
        throw error;
    } finally {
        await api.disconnect();
    }
}
