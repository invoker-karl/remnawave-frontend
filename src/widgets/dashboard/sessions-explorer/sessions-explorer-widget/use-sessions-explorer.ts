import { ConnectionsByNodeResultCommand, GetNodesCommand } from '@remnawave/backend-contract'
import { useCallback, useEffect, useRef, useState } from 'react'

import { instance } from '@shared/api/axios'
import { useConnectionsByNodeResultMutation, useConnectionsByNode } from '@shared/api/hooks'

type NodeType = GetNodesCommand.Response['response'][number]
type NodeIpEntry = NonNullable<
    ConnectionsByNodeResultCommand.Response['response']['result']
>['users'][number]['ips'][number]

type PollResult = NonNullable<ConnectionsByNodeResultCommand.Response['response']['result']>

export interface AggregatedUserNode {
    countryCode: string
    ips: NodeIpEntry[]
    nodeName: string
    nodeUuid: string
}

export interface ExplorerUserInfo {
    onlineAt: string | null
    status: string
    trafficLimitBytes: number
    usedTrafficBytes: number
    username: string
}

export interface AggregatedUser {
    nodes: AggregatedUserNode[]
    totalIps: number
    uniqueIps: number
    userId: number
    userInfo?: ExplorerUserInfo
}

export interface ExplorerStats {
    nodesFailed: number
    nodesScanned: number
    totalIps: number
    totalUsers: number
    uniqueIps: number
}

export interface ActiveNodeInfo {
    countryCode: string
    name: string
    uuid: string
}

export interface ExplorerProgress {
    activeNodes: ActiveNodeInfo[]
    completed: number
    failed: number
    total: number
}

export type ExplorerPhase = 'completed' | 'failed' | 'idle' | 'running'

const MAX_CONCURRENT = 10
const POLL_INTERVAL = 1000

function delay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, ms)
        const onAbort = () => {
            clearTimeout(timer)
            reject(new DOMException('Aborted', 'AbortError'))
        }
        signal.addEventListener('abort', onAbort, { once: true })
    })
}

async function runWithConcurrency<T>(
    items: T[],
    fn: (item: T) => Promise<void>,
    maxConcurrent: number,
    signal: AbortSignal
): Promise<void> {
    const pool = new Set<Promise<void>>()

    for (const item of items) {
        if (signal.aborted) break

        const p = fn(item).then(() => {
            pool.delete(p)
        })
        pool.add(p)

        if (pool.size >= maxConcurrent) {
            await Promise.race(pool) // eslint-disable-line no-await-in-loop
        }
    }

    await Promise.all(pool)
}

function isAbortError(err: unknown): boolean {
    if (err instanceof DOMException && err.name === 'AbortError') return true
    if (err && typeof err === 'object' && 'code' in err) {
        return (err as { code: string }).code === 'ERR_CANCELED'
    }
    return false
}

interface NodeResult {
    countryCode: string
    nodeName: string
    nodeUuid: string
    users: Array<{ ips: NodeIpEntry[]; userId: number }>
}

function aggregateResults(results: NodeResult[], userMap: Record<number, ExplorerUserInfo>) {
    const userMapAgg = new Map<number, AggregatedUser>()
    const globalIpSet = new Set<string>()
    let totalIpCount = 0

    for (const nr of results) {
        for (const u of nr.users) {
            let agg = userMapAgg.get(u.userId)
            if (!agg) {
                agg = {
                    userId: u.userId,
                    userInfo: userMap[u.userId],
                    totalIps: 0,
                    uniqueIps: 0,
                    nodes: []
                }
                userMapAgg.set(u.userId, agg)
            }
            agg.nodes.push({
                nodeUuid: nr.nodeUuid,
                nodeName: nr.nodeName,
                ips: u.ips,
                countryCode: nr.countryCode
            })
            agg.totalIps += u.ips.length
            totalIpCount += u.ips.length
            for (const ip of u.ips) {
                globalIpSet.add(ip.ip)
            }
        }
    }

    for (const agg of userMapAgg.values()) {
        const s = new Set<string>()
        for (const n of agg.nodes) {
            for (const ip of n.ips) {
                s.add(ip.ip)
            }
        }
        agg.uniqueIps = s.size
    }

    const sorted = [...userMapAgg.values()].sort((a, b) => b.uniqueIps - a.uniqueIps)

    return { sorted, totalIpCount, uniqueIpCount: globalIpSet.size }
}

async function fetchUsersInfoMap(signal: AbortSignal): Promise<Record<number, ExplorerUserInfo>> {
    try {
        const resp = await instance.get<{
            response?: {
                users?: Array<{
                    id: number
                    status?: string
                    trafficLimitBytes?: number
                    userTraffic?: { onlineAt?: string | null; usedTrafficBytes?: number }
                    username: string
                }>
            }
        }>('/api/users', { params: { size: 500 }, signal })
        const list = resp.data?.response?.users ?? []
        const out: Record<number, ExplorerUserInfo> = {}
        for (const u of list) {
            out[u.id] = {
                username: u.username,
                status: u.status ?? 'ACTIVE',
                trafficLimitBytes: Number(u.trafficLimitBytes ?? 0),
                usedTrafficBytes: Number(u.userTraffic?.usedTrafficBytes ?? 0),
                onlineAt: u.userTraffic?.onlineAt ?? null
            }
        }
        return out
    } catch {
        return {}
    }
}

export function useSessionsExplorer(nodes: NodeType[] | undefined) {
    const [phase, setPhase] = useState<ExplorerPhase>('idle')
    const [progress, setProgress] = useState<ExplorerProgress>({
        completed: 0,
        failed: 0,
        total: 0,
        activeNodes: []
    })
    const [aggregatedUsers, setAggregatedUsers] = useState<AggregatedUser[]>([])
    const [stats, setStats] = useState<ExplorerStats | null>(null)
    const [isRefreshing, setIsRefreshing] = useState(false)
    const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null)

    const { mutateAsync: createNodeJob } = useConnectionsByNode()
    const { mutateAsync: connectionsByNodeResult } = useConnectionsByNodeResultMutation()

    const abortRef = useRef<AbortController | null>(null)
    const nodesRef = useRef(nodes)
    const userMapRef = useRef<Record<number, ExplorerUserInfo>>({})
    const phaseRef = useRef<ExplorerPhase>(phase)

    useEffect(() => {
        nodesRef.current = nodes
    }, [nodes])

    useEffect(() => {
        phaseRef.current = phase
    }, [phase])

    useEffect(() => {
        return () => {
            abortRef.current?.abort()
        }
    }, [])

    const onlineNodes = nodes?.filter((n) => n.isConnected && !n.isDisabled) ?? []

    const start = useCallback(async (options?: { silent?: boolean }) => {
        const targetNodes = nodesRef.current?.filter((n) => n.isConnected && !n.isDisabled) ?? []
        if (targetNodes.length === 0) return

        const silent = Boolean(options?.silent && phaseRef.current === 'completed')

        abortRef.current?.abort()
        const ac = new AbortController()
        abortRef.current = ac
        const { signal } = ac

        const total = targetNodes.length
        if (silent) {
            setIsRefreshing(true)
        } else {
            setPhase('running')
            setProgress({ completed: 0, failed: 0, total, activeNodes: [] })
            setAggregatedUsers([])
            setStats(null)
        }

        const results: NodeResult[] = []
        let completed = 0
        let failed = 0
        const activeNodesMap = new Map<string, ActiveNodeInfo>()

        const syncProgress = () => {
            if (silent) return
            setProgress({
                completed,
                failed,
                total,
                activeNodes: [...activeNodesMap.values()]
            })
        }

        const pollUntilDone = async (jobId: string): Promise<null | PollResult> => {
            await delay(POLL_INTERVAL, signal)
            const resp = await connectionsByNodeResult({ route: { jobId }, query: { signal } })

            if (resp.isFailed || (resp.isCompleted && !resp.result?.success)) {
                return null
            }

            if (resp.isCompleted && resp.result) {
                return resp.result
            }

            if (signal.aborted) return null
            return pollUntilDone(jobId)
        }

        const processNode = async (node: NodeType) => {
            activeNodesMap.set(node.uuid, {
                name: node.name,
                countryCode: node.countryCode,
                uuid: node.uuid
            })
            syncProgress()

            try {
                const { jobId } = await createNodeJob({ route: { nodeUuid: node.uuid } })
                const pollResult = await pollUntilDone(jobId)

                if (pollResult) {
                    results.push({
                        nodeUuid: node.uuid,
                        nodeName: node.name,
                        users: pollResult.users,
                        countryCode: node.countryCode
                    })
                    completed++
                } else {
                    failed++
                }
            } catch (err: unknown) {
                if (isAbortError(err)) throw err
                failed++
            } finally {
                activeNodesMap.delete(node.uuid)
                syncProgress()
            }
        }

        try {
            const usersPromise = fetchUsersInfoMap(signal)
            await runWithConcurrency(targetNodes, processNode, MAX_CONCURRENT, signal)
            const fetchedUserMap = await usersPromise

            if (signal.aborted) return
            if (Object.keys(fetchedUserMap).length > 0) {
                userMapRef.current = fetchedUserMap
            }

            if (silent && failed === total) {
                setIsRefreshing(false)
                return
            }

            const { sorted, totalIpCount, uniqueIpCount } = aggregateResults(
                results,
                userMapRef.current
            )

            setAggregatedUsers(sorted)
            setStats({
                totalIps: totalIpCount,
                uniqueIps: uniqueIpCount,
                totalUsers: sorted.length,
                nodesScanned: completed,
                nodesFailed: failed
            })
            setLastUpdatedAt(Date.now())
            setPhase(failed === total ? 'failed' : 'completed')
        } catch (err: unknown) {
            if (isAbortError(err)) return
            if (!silent) {
                setPhase('failed')
            }
        } finally {
            setIsRefreshing(false)
        }
    }, [connectionsByNodeResult, createNodeJob])

    const reset = useCallback(() => {
        abortRef.current?.abort()
        abortRef.current = null
        setIsRefreshing(false)
        setLastUpdatedAt(null)
        setPhase('idle')
        setProgress({ completed: 0, failed: 0, total: 0, activeNodes: [] })
        setAggregatedUsers([])
        setStats(null)
    }, [])

    return {
        phase,
        progress,
        aggregatedUsers,
        stats,
        onlineNodes,
        isRefreshing,
        lastUpdatedAt,
        start,
        reset
    }
}
