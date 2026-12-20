import { AreaChart } from '@mantine/charts'
import {
    Alert,
    Anchor,
    Avatar,
    Badge,
    Box,
    Button,
    Code,
    Group,
    Loader,
    Modal,
    NumberInput,
    Progress,
    ScrollArea,
    SegmentedControl,
    SimpleGrid,
    Stack,
    Table,
    Text,
    ThemeIcon,
    Tooltip
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { GetBandwidthStatsCommand, GetStatsCommand } from '@remnawave/backend-contract'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import {
    TbActivityHeartbeat,
    TbAlertTriangle,
    TbChartPie,
    TbDashboard,
    TbFileAnalytics,
    TbPlayerStop,
    TbRadar2,
    TbRefresh,
    TbServer,
    TbUsers
} from 'react-icons/tb'

import { showModal } from '@shared/_modals/show-modal'
import { instance } from '@shared/api/axios'
import { ROUTES } from '@shared/constants'
import { CountryFlag } from '@shared/ui/get-country-flag'
import { MetricCardShared } from '@shared/ui/metrics/metric-card'
import { SectionCard } from '@shared/ui/section-card'

import classes from './fleet-overview.module.css'

interface VpsQuotaInfo {
    cycleStart: string
    direction: 'both' | 'rx' | 'tx'
    directionLabel: string
    editable: boolean
    error: string
    limitGib: number
    offsetCycle: string
    offsetGib: number
    rawTs: string
    remainingGib: number | null
    resetDay: number
    source: 'aliyun_cdt' | 'nic' | 'vnstat'
    sourceLabel: string
    sourceType: string
    usedGib: number
    usedPct: number
}

interface MonitorNode {
    address: string
    containerRestarts: number
    containerStatus: string
    cores: number
    countryCode: string
    cpuPct: number
    diskAlert: boolean
    diskAvailMb: number | null
    diskPct: string | null
    diskTotalMb: number
    diskUsedMb: number
    error: string | null
    isConnected: boolean
    logAccessEnabled?: boolean
    logCapMb?: number
    memPct: number
    memTotalMb: number
    memUsedMb: number
    name: string
    ok: boolean
    rxMbps: number
    todayRxBytes: number
    todayTxBytes: number
    txMbps: number
    uuid: string
    vpsQuota?: VpsQuotaInfo
}

interface OverviewResponse {
    lastCollectAt: number | null
    nodes: MonitorNode[]
    summary: {
        diskAlertCount: number
        logEnabledNodes?: number
        offlineNodes?: number
        onlineNodes: number
        todayRxBytes: number
        todayTxBytes: number
        totalNodes: number
        totalRxMbps: number
        totalTxMbps: number
    }
    userRates?: Record<string, { bps: number; mbps: number; ts: number }>
}

interface BandwidthPoint {
    rxMbps: number
    ts: number
    txMbps: number
}

type ChartMode = 'cluster' | 'users'
type ChartRange = '1h' | '24h' | '5h' | '5m'

interface UserBandwidthMeta {
    currentMbps: number
    key: string
    peakMbps: number
    totalBytes: number
    userId: number
    username: string
}

interface UserHistoryResponse {
    bucketSec: number
    earliestTs: number | null
    points: Array<Record<string, number>>
    range: ChartRange
    sampleCount: number
    sampleIntervalSec: number
    userId: string
    users: UserBandwidthMeta[]
}

interface NodesUsersUsageResponse {
    response?: {
        topUsers?: Array<{
            total: number
            username: string
        }>
    }
}

const CHART_MODE_KEY = 'rw_custom_chart_mode'
const CHART_RANGE_KEY = 'rw_custom_chart_range'

const RANGE_LABELS: Record<ChartRange, string> = {
    '5m': '5 分钟',
    '1h': '1 小时',
    '5h': '5 小时',
    '24h': '24 小时'
}

const USER_SERIES_COLORS = [
    'cyan.4',
    'violet.4',
    'teal.4',
    'orange.4',
    'pink.4',
    'yellow.4',
    'blue.4',
    'lime.4'
]

function readSavedChartMode(): ChartMode {
    try {
        const v = window.localStorage.getItem(CHART_MODE_KEY)
        if (v === 'cluster' || v === 'users') return v
    } catch {
        // ignore
    }
    return 'cluster'
}

function readSavedChartRange(): ChartRange {
    try {
        const v = window.localStorage.getItem(CHART_RANGE_KEY)
        if (v === '5m' || v === '1h' || v === '5h' || v === '24h') return v
    } catch {
        // ignore
    }
    return '24h'
}

function formatChartTime(ts: number, range: ChartRange): string {
    return new Date(ts * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        ...(range === '5m' ? { second: '2-digit' } : {}),
        hour12: false
    })
}

interface UserRow {
    id: number
    status: string
    trafficLimitBytes: number
    userTraffic?: {
        lastConnectedNodeUuid?: null | string
        onlineAt?: null | string
        usedTrafficBytes?: number
    }
    username: string
}

interface NodeHealthResponse {
    chatgptCode: string
    chatgptMs: number
    g204Code: string
    g204Ms: number
    ipv4: string
    ipv6: string
    nodeName: string
    nodeUuid: string
    openaiCode: string
    openaiMs: number
    ports: string
}

interface FleetOverviewProps {
    bandwidthStats: GetBandwidthStatsCommand.Response['response']
    onSwitchClassic: () => void
    systemInfo: GetStatsCommand.Response['response']
}

function formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B'
    if (bytes >= 1099511627776) return `${(bytes / 1099511627776).toFixed(2)} TB`
    if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
    return `${(bytes / 1024).toFixed(0)} KB`
}

function formatUserSpeed(bps: number, mbps: number): string {
    if (mbps >= 0.01) return `${mbps.toFixed(2)} Mbps`
    if (bps > 0) return `${Math.max(1, Math.round(bps / 1024))} KB/s`
    return '0.00 Mbps'
}

function formatGib(gib: number): string {
    if (Math.abs(gib) >= 1024) return `${(gib / 1024).toFixed(2)} TiB`
    if (Math.abs(gib) >= 100) return `${gib.toFixed(0)} GiB`
    if (Math.abs(gib) >= 10) return `${gib.toFixed(1)} GiB`
    return `${gib.toFixed(2)} GiB`
}

function formatDiskMb(mb: number): string {
    if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
    return `${mb} MB`
}

function formatShortTime(ts: number): string {
    return new Date(ts * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    })
}

function formatRelativeOnline(
    onlineAt: null | string | undefined,
    nowMs: number
): {
    isLastDay: boolean
    isNow: boolean
    label: string
} {
    if (!onlineAt) return { isNow: false, isLastDay: false, label: '从未在线' }
    const ms = new Date(onlineAt).getTime()
    if (!Number.isFinite(ms)) return { isNow: false, isLastDay: false, label: '-' }
    const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000))
    const isLastDay = diffSec <= 86400
    if (diffSec <= 30) return { isNow: true, isLastDay, label: '在线' }
    if (diffSec < 60) return { isNow: false, isLastDay, label: `${diffSec} 秒前` }
    if (diffSec < 3600) {
        return { isNow: false, isLastDay, label: `${Math.floor(diffSec / 60)} 分钟前` }
    }
    if (diffSec < 86400) {
        return { isNow: false, isLastDay, label: `${Math.floor(diffSec / 3600)} 小时前` }
    }
    return {
        isNow: false,
        isLastDay,
        label: new Date(ms).toLocaleString('zh-CN', {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        })
    }
}

export function FleetOverview({
    bandwidthStats,
    systemInfo,
    onSwitchClassic
}: FleetOverviewProps) {
    const navigate = useNavigate()
    const chartSectionRef = useRef<HTMLDivElement>(null)

    const [overview, setOverview] = useState<OverviewResponse | null>(null)
    const [bwPoints, setBwPoints] = useState<BandwidthPoint[]>([])
    const [userHistory, setUserHistory] = useState<UserHistoryResponse | null>(null)
    const [chartMode, setChartMode] = useState<ChartMode>(readSavedChartMode)
    const [chartRange, setChartRange] = useState<ChartRange>(readSavedChartRange)
    const [selectedUserId, setSelectedUserId] = useState<string>('all')
    const [chartLoading, setChartLoading] = useState(false)
    const [users, setUsers] = useState<UserRow[]>([])
    const [todayUsageByUser, setTodayUsageByUser] = useState<Record<string, number>>({})
    const [monthUsageByUser, setMonthUsageByUser] = useState<Record<string, number>>({})
    const [usageLoaded, setUsageLoaded] = useState(false)
    const [usersSyncedAt, setUsersSyncedAt] = useState<number>(() => Date.now())
    const [loading, setLoading] = useState(true)
    const [closingLogs, setClosingLogs] = useState(false)
    const [userSort, setUserSort] = useState<string>('online')

    const [healthNode, setHealthNode] = useState<{ name: string; uuid: string } | null>(null)
    const [healthData, setHealthData] = useState<NodeHealthResponse | null>(null)
    const [healthError, setHealthError] = useState<string | null>(null)
    const [healthLoading, setHealthLoading] = useState(false)

    const [quotaNode, setQuotaNode] = useState<MonitorNode | null>(null)
    const [quotaLimit, setQuotaLimit] = useState<number>(0)
    const [quotaDir, setQuotaDir] = useState<'both' | 'rx' | 'tx'>('both')
    const [quotaResetDay, setQuotaResetDay] = useState<number>(1)
    const [quotaOffset, setQuotaOffset] = useState<number>(0)
    const [quotaSaving, setQuotaSaving] = useState(false)

    const openQuotaModal = (node: MonitorNode) => {
        const q = node.vpsQuota
        setQuotaNode(node)
        setQuotaLimit(q?.limitGib ?? 0)
        setQuotaDir(q?.direction ?? 'both')
        setQuotaResetDay(q?.resetDay ?? 1)
        setQuotaOffset(q?.offsetGib ?? 0)
    }

    const handleSaveQuota = async () => {
        if (!quotaNode) return
        setQuotaSaving(true)
        try {
            await instance.post('/api/custom-logs/monitor/node-quota', {
                nodeUuid: quotaNode.uuid,
                limitGib: Number(quotaLimit) || 0,
                direction: quotaDir,
                resetDay: Math.max(1, Math.min(28, Number(quotaResetDay) || 1)),
                offsetGib: Number(quotaOffset) || 0
            })
            notifications.show({
                color: 'teal',
                title: '已更新 VPS 流量配额',
                message: `${quotaNode.name} 配额与校准已保存并重新采集`
            })
            setQuotaNode(null)
            void fetchAll(true)
        } catch (err: unknown) {
            notifications.show({
                color: 'red',
                title: '保存配额失败',
                message: err instanceof Error ? err.message : '请求异常'
            })
        } finally {
            setQuotaSaving(false)
        }
    }

    const fetchChart = useCallback(
        async (mode: ChartMode, range: ChartRange, silent = false) => {
            if (!silent) setChartLoading(true)
            try {
                if (mode === 'cluster') {
                    const histRes = await instance.get<{ bandwidth24h: BandwidthPoint[] }>(
                        '/api/custom-logs/monitor/history',
                        { params: { nodeUuid: 'all', range } }
                    )
                    setBwPoints(histRes.data.bandwidth24h ?? [])
                } else {
                    const uRes = await instance.get<UserHistoryResponse>(
                        '/api/custom-logs/monitor/user-history',
                        { params: { range, userId: 'all' } }
                    )
                    setUserHistory(uRes.data)
                }
            } catch {
                // keep previous chart data on transient failure
            } finally {
                if (!silent) setChartLoading(false)
            }
        },
        []
    )

    const fetchAll = useCallback(
        async (silent = false) => {
            if (!silent) setLoading(true)
            try {
                const [ovRes, usersRes, nodesRes] = await Promise.all([
                    instance.get<OverviewResponse>('/api/custom-logs/monitor/overview'),
                    instance.get<{ response?: { users?: UserRow[] } }>('/api/users', {
                        params: { size: 100 }
                    }),
                    instance.get<{ response?: Array<{ uuid: string }> }>('/api/nodes'),
                    fetchChart(chartMode, chartRange, true)
                ])
                setOverview(ovRes.data)
                setUsers(usersRes.data.response?.users ?? [])
                setUsersSyncedAt(Date.now())

                const allNodeUuids = (nodesRes.data.response ?? [])
                    .map((n) => n.uuid)
                    .filter(Boolean)
                const fallbackUuids = (ovRes.data.nodes ?? []).map((n) => n.uuid).filter(Boolean)
                const targetUuids = allNodeUuids.length > 0 ? allNodeUuids : fallbackUuids
                if (targetUuids.length > 0) {
                    try {
                        const todayUtc = new Date().toISOString().slice(0, 10)
                        const monthStartUtc = `${todayUtc.slice(0, 7)}-01`
                        const [todayRes, monthRes] = await Promise.all([
                            instance.post<NodesUsersUsageResponse>(
                                '/api/bandwidth-stats/nodes/users',
                                { nodesUuids: targetUuids },
                                {
                                    params: {
                                        start: todayUtc,
                                        end: todayUtc,
                                        topUsersLimit: 100
                                    }
                                }
                            ),
                            instance.post<NodesUsersUsageResponse>(
                                '/api/bandwidth-stats/nodes/users',
                                { nodesUuids: targetUuids },
                                {
                                    params: {
                                        start: monthStartUtc,
                                        end: todayUtc,
                                        topUsersLimit: 100
                                    }
                                }
                            )
                        ])
                        const todayMap: Record<string, number> = {}
                        for (const item of todayRes.data.response?.topUsers ?? []) {
                            todayMap[item.username] = Number(item.total || 0)
                        }
                        const monthMap: Record<string, number> = {}
                        for (const item of monthRes.data.response?.topUsers ?? []) {
                            monthMap[item.username] = Number(item.total || 0)
                        }
                        setTodayUsageByUser(todayMap)
                        setMonthUsageByUser(monthMap)
                        setUsageLoaded(true)
                    } catch {
                        // keep previous daily/monthly usage on transient failure
                    }
                }
            } catch (err: unknown) {
                if (!silent) {
                    notifications.show({
                        color: 'red',
                        title: '总控台刷新失败',
                        message: err instanceof Error ? err.message : '请求异常'
                    })
                }
            } finally {
                if (!silent) setLoading(false)
            }
        },
        [chartMode, chartRange, fetchChart]
    )

    useEffect(() => {
        void fetchAll(false)
    }, [fetchAll])

    useEffect(() => {
        void fetchChart(chartMode, chartRange, false)
    }, [chartMode, chartRange, fetchChart])

    useEffect(() => {
        const timer = window.setInterval(() => {
            if (!document.hidden && !closingLogs) {
                void fetchAll(true)
            }
        }, 30000)
        return () => window.clearInterval(timer)
    }, [closingLogs, fetchAll])

    useEffect(() => {
        if (chartRange !== '5m') return
        const timer = window.setInterval(() => {
            if (!document.hidden && !closingLogs) {
                void fetchChart(chartMode, chartRange, true)
            }
        }, 15000)
        return () => window.clearInterval(timer)
    }, [chartMode, chartRange, closingLogs, fetchChart])

    const updateChartMode = (mode: ChartMode) => {
        setChartMode(mode)
        try {
            window.localStorage.setItem(CHART_MODE_KEY, mode)
        } catch {
            // ignore
        }
    }

    const updateChartRange = (range: ChartRange) => {
        setChartRange(range)
        try {
            window.localStorage.setItem(CHART_RANGE_KEY, range)
        } catch {
            // ignore
        }
    }

    const handleCloseAllLogs = async () => {
        setClosingLogs(true)
        try {
            await instance.post('/api/custom-logs/toggle', {
                nodeUuid: 'all',
                enabled: false,
                clearOnDisable: true
            })
            notifications.show({
                color: 'teal',
                title: '已关闭并清空访问日志',
                message: '全部在线节点的访问日志已关闭并清空'
            })
            window.setTimeout(() => {
                void fetchAll(true)
            }, 2500)
        } catch (err: unknown) {
            notifications.show({
                color: 'red',
                title: '操作失败',
                message: err instanceof Error ? err.message : '关闭日志失败'
            })
        } finally {
            setClosingLogs(false)
        }
    }

    const runHealthCheck = async (node: { name: string; uuid: string }) => {
        setHealthNode(node)
        setHealthData(null)
        setHealthError(null)
        setHealthLoading(true)
        try {
            const resp = await instance.get<NodeHealthResponse>(
                '/api/custom-logs/monitor/node-health',
                { params: { nodeUuid: node.uuid } }
            )
            setHealthData(resp.data)
        } catch (err: unknown) {
            setHealthError(err instanceof Error ? err.message : '体检失败')
        } finally {
            setHealthLoading(false)
        }
    }

    const nodes = overview?.nodes ?? []
    const summary = overview?.summary
    const offlineNodes = nodes.filter((n) => !n.isConnected)
    const diskAlertNodes = nodes.filter((n) => n.diskAlert)
    const logEnabledCount =
        summary?.logEnabledNodes ?? nodes.filter((n) => n.logAccessEnabled).length

    const nodeByUuid = useMemo(() => {
        const m = new Map<string, MonitorNode>()
        for (const n of nodes) m.set(n.uuid, n)
        return m
    }, [nodes])

    const userRateMap = useMemo(() => {
        const m = new Map<string, { bps: number; mbps: number; ts: number }>()
        const ovRates = overview?.userRates ?? {}
        for (const [uid, val] of Object.entries(ovRates)) {
            m.set(uid, val)
        }
        const latestHistTs = userHistory?.points?.length
            ? Number(userHistory.points[userHistory.points.length - 1]?.ts ?? 0)
            : 0
        for (const u of userHistory?.users ?? []) {
            const key = String(u.userId)
            const existing = m.get(key)
            if (!existing || (latestHistTs > 0 && latestHistTs >= existing.ts)) {
                const mbps = Number(u.currentMbps ?? 0)
                m.set(key, {
                    bps: Math.round((mbps * 1_000_000) / 8),
                    mbps,
                    ts: latestHistTs || existing?.ts || 0
                })
            }
        }
        return m
    }, [overview?.userRates, userHistory])

    const focusUserInChart = useCallback((userId: number) => {
        updateChartMode('users')
        updateChartRange('5m')
        setSelectedUserId(String(userId))
        chartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }, [])

    const sortedUsers = useMemo(() => {
        const list = [...users]
        if (userSort === 'today') {
            list.sort((a, b) => {
                const da = todayUsageByUser[a.username] ?? 0
                const db = todayUsageByUser[b.username] ?? 0
                if (db !== da) return db - da
                const ma = monthUsageByUser[a.username] ?? 0
                const mb = monthUsageByUser[b.username] ?? 0
                if (mb !== ma) return mb - ma
                const ta = a.userTraffic?.onlineAt ? new Date(a.userTraffic.onlineAt).getTime() : 0
                const tb = b.userTraffic?.onlineAt ? new Date(b.userTraffic.onlineAt).getTime() : 0
                return tb - ta
            })
        } else if (userSort === 'month') {
            list.sort((a, b) => {
                const ma = usageLoaded
                    ? (monthUsageByUser[a.username] ?? 0)
                    : Number(a.userTraffic?.usedTrafficBytes ?? 0)
                const mb = usageLoaded
                    ? (monthUsageByUser[b.username] ?? 0)
                    : Number(b.userTraffic?.usedTrafficBytes ?? 0)
                if (mb !== ma) return mb - ma
                const ua = Number(a.userTraffic?.usedTrafficBytes ?? 0)
                const ub = Number(b.userTraffic?.usedTrafficBytes ?? 0)
                if (ub !== ua) return ub - ua
                const ta = a.userTraffic?.onlineAt ? new Date(a.userTraffic.onlineAt).getTime() : 0
                const tb = b.userTraffic?.onlineAt ? new Date(b.userTraffic.onlineAt).getTime() : 0
                return tb - ta
            })
        } else if (userSort === 'speed') {
            list.sort((a, b) => {
                const sa = userRateMap.get(String(a.id))?.bps ?? 0
                const sb = userRateMap.get(String(b.id))?.bps ?? 0
                if (sb !== sa) return sb - sa
                const ta = a.userTraffic?.onlineAt ? new Date(a.userTraffic.onlineAt).getTime() : 0
                const tb = b.userTraffic?.onlineAt ? new Date(b.userTraffic.onlineAt).getTime() : 0
                return tb - ta
            })
        } else {
            list.sort((a, b) => {
                const ta = a.userTraffic?.onlineAt ? new Date(a.userTraffic.onlineAt).getTime() : 0
                const tb = b.userTraffic?.onlineAt ? new Date(b.userTraffic.onlineAt).getTime() : 0
                return tb - ta
            })
        }
        return list
    }, [users, userSort, userRateMap, todayUsageByUser, monthUsageByUser, usageLoaded])

    const enrichedUsers = useMemo(
        () =>
            sortedUsers.map((u) => ({
                user: u,
                rel: formatRelativeOnline(u.userTraffic?.onlineAt, usersSyncedAt)
            })),
        [sortedUsers, usersSyncedAt]
    )

    const hasFullUserSnapshot =
        users.length > 0 && (users.length >= systemInfo.users.totalUsers || users.length < 100)

    const onlineNowCount = hasFullUserSnapshot
        ? enrichedUsers.filter((item) => item.rel.isNow).length
        : systemInfo.onlineStats.onlineNow

    const lastDayCount = hasFullUserSnapshot
        ? enrichedUsers.filter((item) => item.rel.isLastDay).length
        : systemInfo.onlineStats.lastDay

    const totalUsersCount = hasFullUserSnapshot ? users.length : systemInfo.users.totalUsers

    const maxTodayTraffic = useMemo(
        () => Math.max(1, ...users.map((u) => todayUsageByUser[u.username] ?? 0)),
        [users, todayUsageByUser]
    )

    const maxMonthTraffic = useMemo(
        () =>
            Math.max(
                1,
                ...users.map((u) =>
                    usageLoaded
                        ? (monthUsageByUser[u.username] ?? 0)
                        : Number(u.userTraffic?.usedTrafficBytes ?? 0)
                )
            ),
        [users, monthUsageByUser, usageLoaded]
    )

    const chartData = useMemo(
        () =>
            bwPoints.map((p) => ({
                time: formatChartTime(p.ts, chartRange),
                rxMbps: p.rxMbps,
                txMbps: p.txMbps
            })),
        [bwPoints, chartRange]
    )

    const peakRx = useMemo(
        () => (bwPoints.length ? Math.max(...bwPoints.map((p) => p.rxMbps)) : 0),
        [bwPoints]
    )
    const peakTx = useMemo(
        () => (bwPoints.length ? Math.max(...bwPoints.map((p) => p.txMbps)) : 0),
        [bwPoints]
    )

    const userSeriesList = useMemo(() => {
        const list = userHistory?.users ?? []
        return list.map((u, idx) => ({
            ...u,
            color: USER_SERIES_COLORS[idx % USER_SERIES_COLORS.length]
        }))
    }, [userHistory])

    const selectedUserMeta = useMemo(
        () =>
            selectedUserId === 'all'
                ? null
                : userSeriesList.find((u) => String(u.userId) === selectedUserId) ?? null,
        [selectedUserId, userSeriesList]
    )

    const userChartData = useMemo(
        () =>
            (userHistory?.points ?? []).map((pt) => ({
                ...pt,
                time: formatChartTime(Number(pt.ts ?? 0), chartRange)
            })),
        [chartRange, userHistory]
    )

    const visibleUserSeries = useMemo(
        () =>
            selectedUserId === 'all'
                ? userSeriesList
                : userSeriesList.filter((u) => String(u.userId) === selectedUserId),
        [selectedUserId, userSeriesList]
    )

    const userWindowTotalBytes = useMemo(
        () => visibleUserSeries.reduce((acc, u) => acc + (u.totalBytes || 0), 0),
        [visibleUserSeries]
    )

    const userPeakMbps = useMemo(
        () =>
            visibleUserSeries.length
                ? Math.max(...visibleUserSeries.map((u) => u.peakMbps || 0))
                : 0,
        [visibleUserSeries]
    )

    const lastCollectStr = overview?.lastCollectAt
        ? formatShortTime(overview.lastCollectAt)
        : '-'

    const hasAlerts =
        offlineNodes.length > 0 || diskAlertNodes.length > 0 || logEnabledCount > 0

    return (
        <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
                <Group gap="sm">
                    <ThemeIcon
                        gradient={{ deg: 135, from: 'cyan', to: 'teal' }}
                        radius="md"
                        size={36}
                        variant="gradient"
                    >
                        <TbDashboard size={20} />
                    </ThemeIcon>
                    <Stack gap={1}>
                        <Group gap="xs">
                            <Text fw={700} size="lg">
                                个人总控台
                            </Text>
                            <Badge color="teal" size="xs" variant="dot">
                                30s 自动刷新 · {lastCollectStr}
                            </Badge>
                        </Group>
                        <Text c="dimmed" size="xs">
                            节点健康、实时带宽、成员用量与排障日志一屏总览
                        </Text>
                    </Stack>
                </Group>

                <Group gap="xs">
                    <Button
                        color="gray"
                        leftSection={loading ? <Loader size={13} /> : <TbRefresh size={15} />}
                        onClick={() => fetchAll(false)}
                        size="xs"
                        variant="subtle"
                    >
                        刷新
                    </Button>
                    <SegmentedControl
                        data={[
                            { label: '总控台', value: 'fleet' },
                            { label: '原版首页', value: 'classic' }
                        ]}
                        onChange={(v) => {
                            if (v === 'classic') onSwitchClassic()
                        }}
                        size="xs"
                        value="fleet"
                    />
                </Group>
            </Group>

            {hasAlerts && (
                <Box
                    className={`${classes.statusStrip} ${
                        offlineNodes.length > 0 ? classes.statusStripDanger : classes.statusStripWarn
                    }`}
                >
                    <Group justify="space-between" wrap="wrap" gap="xs">
                        <Group gap="xs" wrap="wrap">
                            <TbAlertTriangle
                                color={
                                    offlineNodes.length > 0
                                        ? 'var(--mantine-color-red-4)'
                                        : 'var(--mantine-color-yellow-4)'
                                }
                                size={16}
                            />
                            {offlineNodes.length > 0 && (
                                <Badge color="red" size="sm" variant="light">
                                    节点离线：{offlineNodes.map((n) => n.name).join('、')}
                                </Badge>
                            )}
                            {diskAlertNodes.length > 0 && (
                                <Badge color="orange" size="sm" variant="light">
                                    磁盘告警：
                                    {diskAlertNodes
                                        .map((n) => `${n.name} (${n.diskAvailMb ?? '?'} MB)`)
                                        .join('、')}
                                </Badge>
                            )}
                            {logEnabledCount > 0 && (
                                <Badge color="yellow" size="sm" variant="light">
                                    {logEnabledCount} 台节点常开记录中（大盘上限 100MB / 小盘 30MB 自动裁剪）
                                </Badge>
                            )}
                        </Group>

                        <Group gap="xs">
                            {offlineNodes.length > 0 && (
                                <Button
                                    color="red"
                                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                                    size="compact-xs"
                                    variant="subtle"
                                >
                                    前往排查
                                </Button>
                            )}
                            {logEnabledCount > 0 && (
                                <>
                                    <Button
                                        color="gray"
                                        onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.ACCESS_LOGS)}
                                        size="compact-xs"
                                        variant="subtle"
                                    >
                                        排障日志
                                    </Button>
                                    <Button
                                        color="red"
                                        leftSection={<TbPlayerStop size={13} />}
                                        loading={closingLogs}
                                        onClick={handleCloseAllLogs}
                                        size="compact-xs"
                                        variant="light"
                                    >
                                        一键关闭并清空
                                    </Button>
                                </>
                            )}
                        </Group>
                    </Group>
                </Box>
            )}

            <SimpleGrid cols={{ base: 2, lg: 4 }} spacing="sm">
                <Box
                    className={classes.kpiCard}
                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                >
                    <MetricCardShared
                        iconColor={
                            summary && summary.onlineNodes < summary.totalNodes ? 'orange' : 'teal'
                        }
                        IconComponent={TbServer}
                        iconVariant="soft"
                        subtitle={`今日采集 ${
                            summary
                                ? formatBytes(summary.todayRxBytes + summary.todayTxBytes)
                                : '-'
                        }`}
                        title="在线节点"
                        value={summary ? `${summary.onlineNodes} / ${summary.totalNodes}` : '-'}
                    />
                </Box>

                <Box
                    className={classes.kpiCard}
                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SESSIONS_EXPLORER)}
                >
                    <MetricCardShared
                        iconColor="blue"
                        IconComponent={TbUsers}
                        iconVariant="soft"
                        subtitle={`30s 实时在线 · 今日活跃 ${lastDayCount} 人 · 共 ${totalUsersCount} 人`}
                        title="当前在线用户"
                        value={onlineNowCount}
                    />
                </Box>

                <Box
                    className={classes.kpiCard}
                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                >
                    <MetricCardShared
                        iconColor="cyan"
                        IconComponent={TbActivityHeartbeat}
                        iconVariant="soft"
                        subtitle={`上行 ↑ ${summary ? summary.totalTxMbps.toFixed(2) : '0.00'} Mbps`}
                        title="集群实时带宽"
                        value={`↓ ${summary ? summary.totalRxMbps.toFixed(2) : '0.00'} Mbps`}
                    />
                </Box>

                <Box
                    className={classes.kpiCard}
                    onClick={() => navigate(ROUTES.DASHBOARD.MANAGEMENT.NODES_STATS)}
                >
                    <MetricCardShared
                        iconColor="violet"
                        IconComponent={TbChartPie}
                        iconVariant="soft"
                        subtitle={`本月累计 ${bandwidthStats.bandwidthCalendarMonth.current}`}
                        title="今日代理流量"
                        value={bandwidthStats.bandwidthLastTwoDays.current}
                    />
                </Box>
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, xl: 2 }} spacing="md">
                <SectionCard.Root className={classes.equalCard}>
                    <SectionCard.Section style={{ flex: 1 }}>
                        <Group justify="space-between" mb="sm">
                            <Group gap="xs">
                                <TbServer size={18} />
                                <Text fw={600} size="sm">
                                    节点健康速览（{nodes.length}）
                                </Text>
                            </Group>
                            <Anchor
                                onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                                size="xs"
                            >
                                完整监控 →
                            </Anchor>
                        </Group>

                        <ScrollArea>
                            <Table highlightOnHover verticalSpacing="xs">
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>节点</Table.Th>
                                        <Table.Th>CPU / 内存</Table.Th>
                                        <Table.Th>磁盘余量</Table.Th>
                                        <Table.Th>VPS 余量</Table.Th>
                                        <Table.Th>实时网速</Table.Th>
                                        <Table.Th ta="right">操作</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {nodes.map((node) => (
                                        <Table.Tr key={node.uuid}>
                                            <Table.Td>
                                                <Group gap={8} wrap="nowrap">
                                                    <CountryFlag countryCode={node.countryCode} />
                                                    <Text fw={600} size="xs">
                                                        {node.name}
                                                    </Text>
                                                    <Tooltip
                                                        label={node.isConnected ? '在线' : '离线'}
                                                    >
                                                        <span
                                                            className={
                                                                node.isConnected
                                                                    ? classes.statusDotOnline
                                                                    : classes.statusDotOffline
                                                            }
                                                        />
                                                    </Tooltip>
                                                </Group>
                                            </Table.Td>
                                            <Table.Td>
                                                {node.ok ? (
                                                    <Stack gap={3} w={110}>
                                                        <Group justify="space-between" gap={4}>
                                                            <Text c="dimmed" size="10px">
                                                                CPU
                                                            </Text>
                                                            <Text ff="monospace" size="10px">
                                                                {node.cpuPct.toFixed(0)}%
                                                            </Text>
                                                            <Progress
                                                                color={
                                                                    node.cpuPct > 80
                                                                        ? 'red'
                                                                        : 'cyan'
                                                                }
                                                                size={4}
                                                                style={{ flex: 1 }}
                                                                value={node.cpuPct}
                                                            />
                                                        </Group>
                                                        <Group justify="space-between" gap={4}>
                                                            <Text c="dimmed" size="10px">
                                                                MEM
                                                            </Text>
                                                            <Text ff="monospace" size="10px">
                                                                {node.memPct.toFixed(0)}%
                                                            </Text>
                                                            <Progress
                                                                color={
                                                                    node.memPct > 85
                                                                        ? 'red'
                                                                        : 'blue'
                                                                }
                                                                size={4}
                                                                style={{ flex: 1 }}
                                                                value={node.memPct}
                                                            />
                                                        </Group>
                                                    </Stack>
                                                ) : (
                                                    <Text c="dimmed" size="xs">
                                                        -
                                                    </Text>
                                                )}
                                            </Table.Td>
                                            <Table.Td>
                                                {node.ok && node.diskAvailMb !== null ? (
                                                    <Badge
                                                        color={node.diskAlert ? 'red' : 'gray'}
                                                        size="xs"
                                                        variant={node.diskAlert ? 'filled' : 'light'}
                                                    >
                                                        {formatDiskMb(node.diskAvailMb)}
                                                    </Badge>
                                                ) : (
                                                    <Text c="dimmed" size="xs">
                                                        -
                                                    </Text>
                                                )}
                                            </Table.Td>
                                            <Table.Td style={{ minWidth: 126 }}>
                                                {(() => {
                                                    const q = node.vpsQuota
                                                    if (!q) {
                                                        return (
                                                            <Text c="dimmed" size="xs">
                                                                -
                                                            </Text>
                                                        )
                                                    }
                                                    const srcTag =
                                                        q.source === 'aliyun_cdt'
                                                            ? 'CDT'
                                                            : q.source === 'vnstat'
                                                              ? 'vnStat'
                                                              : '网卡'
                                                    const barColor =
                                                        q.usedPct >= 85
                                                            ? 'red'
                                                            : q.usedPct >= 70
                                                              ? 'orange'
                                                              : 'teal'
                                                    const tip =
                                                        q.source === 'aliyun_cdt'
                                                            ? `阿里云官方 CDT 当月已用 ${q.usedGib.toFixed(2)} GiB / 自动停机阈值 ${q.limitGib.toFixed(0)} GiB · 距停机剩余 ${(q.remainingGib ?? 0).toFixed(2)} GiB${q.rawTs ? `（${q.rawTs}）` : ''}`
                                                            : q.limitGib > 0
                                                              ? `本周期（${q.cycleStart} 起 · 每月 ${q.resetDay} 日重置 · ${q.directionLabel}）已用 ${q.usedGib.toFixed(2)} GiB / 总额 ${q.limitGib.toFixed(0)} GiB · 剩余 ${(q.remainingGib ?? 0).toFixed(2)} GiB（${q.sourceLabel}，点击校准/修改）`
                                                              : `本周期已用 ${q.usedGib.toFixed(2)} GiB（${q.sourceLabel}，点击设置月流量配额）`
                                                    return (
                                                        <Tooltip label={tip} multiline w={280}>
                                                            <Box
                                                                onClick={() => openQuotaModal(node)}
                                                                style={{ cursor: 'pointer' }}
                                                            >
                                                                {q.limitGib > 0 ? (
                                                                    <>
                                                                        <Group
                                                                            gap={6}
                                                                            justify="space-between"
                                                                            wrap="nowrap"
                                                                        >
                                                                            <Text
                                                                                c={
                                                                                    (q.remainingGib ??
                                                                                        0) <= 0
                                                                                        ? 'red'
                                                                                        : barColor ===
                                                                                            'orange'
                                                                                          ? 'orange'
                                                                                          : barColor ===
                                                                                              'red'
                                                                                            ? 'red'
                                                                                            : 'teal'
                                                                                }
                                                                                ff="monospace"
                                                                                fw={600}
                                                                                size="xs"
                                                                                style={{
                                                                                    whiteSpace:
                                                                                        'nowrap'
                                                                                }}
                                                                            >
                                                                                {(q.remainingGib ??
                                                                                    0) <= 0
                                                                                    ? '已超额'
                                                                                    : `剩 ${formatGib(q.remainingGib ?? 0)}`}
                                                                            </Text>
                                                                            <Text
                                                                                c="dimmed"
                                                                                size="10px"
                                                                                style={{
                                                                                    whiteSpace:
                                                                                        'nowrap'
                                                                                }}
                                                                            >
                                                                                {srcTag}
                                                                            </Text>
                                                                        </Group>
                                                                        <Progress
                                                                            color={barColor}
                                                                            mt={3}
                                                                            size={4}
                                                                            value={Math.min(
                                                                                100,
                                                                                Math.max(
                                                                                    0,
                                                                                    q.usedPct
                                                                                )
                                                                            )}
                                                                        />
                                                                    </>
                                                                ) : (
                                                                    <Group
                                                                        gap={6}
                                                                        justify="space-between"
                                                                        wrap="nowrap"
                                                                    >
                                                                        <Text
                                                                            c="dimmed"
                                                                            ff="monospace"
                                                                            size="xs"
                                                                            style={{
                                                                                whiteSpace: 'nowrap'
                                                                            }}
                                                                        >
                                                                            已用{' '}
                                                                            {formatGib(q.usedGib)}
                                                                        </Text>
                                                                        <Text
                                                                            c="blue"
                                                                            size="10px"
                                                                            style={{
                                                                                whiteSpace: 'nowrap'
                                                                            }}
                                                                        >
                                                                            设配额
                                                                        </Text>
                                                                    </Group>
                                                                )}
                                                            </Box>
                                                        </Tooltip>
                                                    )
                                                })()}
                                            </Table.Td>
                                            <Table.Td>
                                                <Group gap={6} wrap="nowrap">
                                                    <Text c="cyan" ff="monospace" size="xs">
                                                        ↓{node.rxMbps.toFixed(2)}
                                                    </Text>
                                                    <Text c="violet" ff="monospace" size="xs">
                                                        ↑{node.txMbps.toFixed(2)}
                                                    </Text>
                                                </Group>
                                            </Table.Td>
                                            <Table.Td ta="right">
                                                <Tooltip label="一键测 Google / OpenAI / 端口">
                                                    <Button
                                                        color="teal"
                                                        disabled={!node.isConnected}
                                                        leftSection={<TbRadar2 size={13} />}
                                                        onClick={() =>
                                                            runHealthCheck({
                                                                uuid: node.uuid,
                                                                name: node.name
                                                            })
                                                        }
                                                        size="compact-xs"
                                                        variant="light"
                                                    >
                                                        体检
                                                    </Button>
                                                </Tooltip>
                                            </Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        </ScrollArea>
                    </SectionCard.Section>
                </SectionCard.Root>

                <SectionCard.Root className={classes.equalCard}>
                    <SectionCard.Section style={{ flex: 1 }}>
                        <Group justify="space-between" mb="sm" wrap="wrap">
                            <Group gap="xs">
                                <TbUsers size={18} />
                                <Text fw={600} size="sm">
                                    用户活跃与用量排行（{users.length}）
                                </Text>
                            </Group>
                            <Group gap="xs">
                                <SegmentedControl
                                    data={[
                                        { label: '按活跃', value: 'online' },
                                        { label: '按网速', value: 'speed' },
                                        { label: '按今日', value: 'today' },
                                        { label: '按本月', value: 'month' }
                                    ]}
                                    onChange={setUserSort}
                                    size="xs"
                                    value={userSort}
                                />
                                <Anchor
                                    onClick={() =>
                                        navigate(ROUTES.DASHBOARD.TOOLS.SESSIONS_EXPLORER)
                                    }
                                    size="xs"
                                >
                                    会话管理器 →
                                </Anchor>
                            </Group>
                        </Group>

                        <ScrollArea.Autosize mah={360}>
                            <Table highlightOnHover verticalSpacing="xs">
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>用户</Table.Th>
                                        <Table.Th>今日 / 本月</Table.Th>
                                        <Table.Th>在用节点</Table.Th>
                                        <Table.Th>最近活跃</Table.Th>
                                        <Table.Th>实时网速</Table.Th>
                                        <Table.Th ta="right">排障</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {enrichedUsers.map(({ user: u, rel }) => {
                                        const used = Number(u.userTraffic?.usedTrafficBytes ?? 0)
                                        const limit = Number(u.trafficLimitBytes ?? 0)
                                        const todayBytes = todayUsageByUser[u.username] ?? 0
                                        const monthBytes = usageLoaded
                                            ? (monthUsageByUser[u.username] ?? 0)
                                            : used
                                        const pct =
                                            userSort === 'today'
                                                ? Math.min(
                                                      100,
                                                      Math.round((todayBytes / maxTodayTraffic) * 100)
                                                  )
                                                : limit > 0
                                                  ? Math.min(100, Math.round((used / limit) * 100))
                                                  : Math.min(
                                                        100,
                                                        Math.round(
                                                            (monthBytes / maxMonthTraffic) * 100
                                                        )
                                                    )
                                        const barColor =
                                            userSort === 'today'
                                                ? 'teal'
                                                : limit > 0 && pct > 85
                                                  ? 'red'
                                                  : 'cyan'
                                        const isDisabled = u.status === 'DISABLED'
                                        const activeNode = u.userTraffic?.lastConnectedNodeUuid
                                            ? nodeByUuid.get(u.userTraffic.lastConnectedNodeUuid)
                                            : undefined
                                        const rate = userRateMap.get(String(u.id))
                                        const rateBps = rate?.bps ?? 0
                                        const rateMbps = rate?.mbps ?? 0
                                        return (
                                            <Table.Tr key={u.id}>
                                                <Table.Td>
                                                    <Group gap={8} wrap="nowrap">
                                                        <Avatar
                                                            color="cyan"
                                                            radius="xl"
                                                            size={22}
                                                            variant="light"
                                                        >
                                                            {u.username.slice(0, 1).toUpperCase()}
                                                        </Avatar>
                                                        <Anchor
                                                            fw={600}
                                                            onClick={() =>
                                                                showModal('users_viewUserModal', {
                                                                    userId: u.id
                                                                })
                                                            }
                                                            size="xs"
                                                        >
                                                            {u.username}
                                                        </Anchor>
                                                        {isDisabled && (
                                                            <Badge
                                                                color="red"
                                                                size="xs"
                                                                variant="filled"
                                                            >
                                                                禁用
                                                            </Badge>
                                                        )}
                                                    </Group>
                                                </Table.Td>
                                                <Table.Td style={{ minWidth: 138 }}>
                                                    <Tooltip
                                                        label={`今日 ${formatBytes(todayBytes)} · 本月 ${formatBytes(monthBytes)} · 累计 ${formatBytes(used)}${limit > 0 ? ` / 限额 ${formatBytes(limit)}` : ''}`}
                                                    >
                                                        <Box>
                                                            <Group
                                                                gap={6}
                                                                justify="space-between"
                                                                wrap="nowrap"
                                                            >
                                                                <Text
                                                                    c={
                                                                        todayBytes > 0
                                                                            ? undefined
                                                                            : 'dimmed'
                                                                    }
                                                                    ff="monospace"
                                                                    fw={600}
                                                                    size="xs"
                                                                    style={{ whiteSpace: 'nowrap' }}
                                                                >
                                                                    {formatBytes(todayBytes)}
                                                                </Text>
                                                                <Text
                                                                    c="dimmed"
                                                                    ff="monospace"
                                                                    size="10px"
                                                                    style={{ whiteSpace: 'nowrap' }}
                                                                >
                                                                    月 {formatBytes(monthBytes)}
                                                                </Text>
                                                            </Group>
                                                            <Progress
                                                                color={barColor}
                                                                mt={3}
                                                                size={4}
                                                                value={pct}
                                                            />
                                                        </Box>
                                                    </Tooltip>
                                                </Table.Td>
                                                <Table.Td>
                                                    {activeNode ? (
                                                        <Tooltip
                                                            label={
                                                                rel.isNow
                                                                    ? '当前正在使用，点击查日志'
                                                                    : '上次使用节点，点击查日志'
                                                            }
                                                        >
                                                            <Badge
                                                                color={rel.isNow ? 'teal' : 'gray'}
                                                                onClick={() =>
                                                                    navigate(
                                                                        `${ROUTES.DASHBOARD.TOOLS.ACCESS_LOGS}?userId=${u.id}&nodeUuid=${activeNode.uuid}`
                                                                    )
                                                                }
                                                                size="xs"
                                                                style={{ cursor: 'pointer' }}
                                                                variant="light"
                                                            >
                                                                <Group gap={4} wrap="nowrap">
                                                                    <CountryFlag
                                                                        countryCode={
                                                                            activeNode.countryCode
                                                                        }
                                                                    />
                                                                    <span>{activeNode.name}</span>
                                                                </Group>
                                                            </Badge>
                                                        </Tooltip>
                                                    ) : (
                                                        <Text c="dimmed" size="xs">
                                                            -
                                                        </Text>
                                                    )}
                                                </Table.Td>
                                                <Table.Td>
                                                    {rel.isNow ? (
                                                        <Badge
                                                            color="teal"
                                                            size="xs"
                                                            variant="light"
                                                        >
                                                            在线
                                                        </Badge>
                                                    ) : (
                                                        <Text c="dimmed" size="xs">
                                                            {rel.label}
                                                        </Text>
                                                    )}
                                                </Table.Td>
                                                <Table.Td>
                                                    <Tooltip label="近 15 秒平均速率（含上下行合计），点击定位该成员 5 分钟趋势">
                                                        {rateBps > 0 || rateMbps > 0 ? (
                                                            <Text
                                                                c={rateMbps >= 1 ? 'cyan' : 'teal'}
                                                                ff="monospace"
                                                                fw={600}
                                                                onClick={() =>
                                                                    focusUserInChart(u.id)
                                                                }
                                                                size="xs"
                                                                style={{
                                                                    cursor: 'pointer',
                                                                    whiteSpace: 'nowrap'
                                                                }}
                                                            >
                                                                {formatUserSpeed(rateBps, rateMbps)}
                                                            </Text>
                                                        ) : rel.isNow ? (
                                                            <Text
                                                                c="dimmed"
                                                                ff="monospace"
                                                                onClick={() =>
                                                                    focusUserInChart(u.id)
                                                                }
                                                                size="xs"
                                                                style={{
                                                                    cursor: 'pointer',
                                                                    whiteSpace: 'nowrap'
                                                                }}
                                                            >
                                                                0.00 Mbps
                                                            </Text>
                                                        ) : (
                                                            <Text
                                                                c="dimmed"
                                                                ff="monospace"
                                                                onClick={() =>
                                                                    focusUserInChart(u.id)
                                                                }
                                                                size="xs"
                                                                style={{ cursor: 'pointer' }}
                                                            >
                                                                -
                                                            </Text>
                                                        )}
                                                    </Tooltip>
                                                </Table.Td>
                                                <Table.Td ta="right">
                                                    <Button
                                                        color="blue"
                                                        leftSection={<TbFileAnalytics size={13} />}
                                                        onClick={() =>
                                                            navigate(
                                                                `${ROUTES.DASHBOARD.TOOLS.ACCESS_LOGS}?userId=${u.id}`
                                                            )
                                                        }
                                                        size="compact-xs"
                                                        variant="subtle"
                                                    >
                                                        查日志
                                                    </Button>
                                                </Table.Td>
                                            </Table.Tr>
                                        )
                                    })}
                                </Table.Tbody>
                            </Table>
                        </ScrollArea.Autosize>
                    </SectionCard.Section>
                </SectionCard.Root>
            </SimpleGrid>

            <Box ref={chartSectionRef}>
                <SectionCard.Root>
                <SectionCard.Section>
                    <Group justify="space-between" mb="xs" wrap="wrap" gap="xs">
                        <Group gap="xs" wrap="wrap">
                            <Text fw={600} size="sm">
                                {RANGE_LABELS[chartRange]}
                                {chartMode === 'cluster'
                                    ? '集群带宽趋势'
                                    : selectedUserMeta
                                      ? ` · ${selectedUserMeta.username} 带宽趋势`
                                      : '成员带宽对比'}
                                （Mbps）
                            </Text>
                            {chartMode === 'cluster' ? (
                                <>
                                    <Badge color="cyan" size="xs" variant="light">
                                        下行峰值 {peakRx.toFixed(2)} Mbps
                                    </Badge>
                                    <Badge color="violet" size="xs" variant="light">
                                        上行峰值 {peakTx.toFixed(2)} Mbps
                                    </Badge>
                                </>
                            ) : (
                                <>
                                    <Badge color="cyan" size="xs" variant="light">
                                        区间合计 {formatBytes(userWindowTotalBytes)}
                                    </Badge>
                                    <Badge color="violet" size="xs" variant="light">
                                        峰值 {userPeakMbps.toFixed(2)} Mbps
                                    </Badge>
                                </>
                            )}
                            {chartLoading && <Loader size={12} />}
                        </Group>

                        <Group gap="xs" wrap="wrap">
                            <SegmentedControl
                                data={[
                                    { label: '按集群', value: 'cluster' },
                                    { label: '按成员', value: 'users' }
                                ]}
                                onChange={(v) => {
                                    if (v === 'cluster' || v === 'users') {
                                        updateChartMode(v)
                                    }
                                }}
                                size="xs"
                                value={chartMode}
                            />
                            <SegmentedControl
                                data={[
                                    { label: '5分钟', value: '5m' },
                                    { label: '1小时', value: '1h' },
                                    { label: '5小时', value: '5h' },
                                    { label: '24小时', value: '24h' }
                                ]}
                                onChange={(v) => {
                                    if (v === '5m' || v === '1h' || v === '5h' || v === '24h') {
                                        updateChartRange(v)
                                    }
                                }}
                                size="xs"
                                value={chartRange}
                            />
                            <Anchor
                                onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                                size="xs"
                            >
                                查看 14 天统计 →
                            </Anchor>
                        </Group>
                    </Group>

                    {chartMode === 'users' && userSeriesList.length > 0 && (
                        <Group gap={6} mb="xs" wrap="wrap">
                            <Badge
                                color={selectedUserId === 'all' ? 'teal' : 'gray'}
                                onClick={() => setSelectedUserId('all')}
                                size="sm"
                                style={{ cursor: 'pointer', textTransform: 'none' }}
                                variant={selectedUserId === 'all' ? 'filled' : 'outline'}
                            >
                                全部成员
                            </Badge>
                            {userSeriesList.map((u) => {
                                const isActive = selectedUserId === String(u.userId)
                                const colorName = u.color.split('.')[0]
                                return (
                                    <Badge
                                        color={colorName}
                                        key={u.userId}
                                        leftSection={
                                            <span
                                                style={{
                                                    display: 'inline-block',
                                                    width: 7,
                                                    height: 7,
                                                    borderRadius: '50%',
                                                    backgroundColor: `var(--mantine-color-${colorName}-4)`
                                                }}
                                            />
                                        }
                                        onClick={() =>
                                            setSelectedUserId((prev) =>
                                                prev === String(u.userId)
                                                    ? 'all'
                                                    : String(u.userId)
                                            )
                                        }
                                        size="sm"
                                        style={{ cursor: 'pointer', textTransform: 'none' }}
                                        variant={isActive ? 'filled' : 'light'}
                                    >
                                        {u.username} · {formatBytes(u.totalBytes)}
                                    </Badge>
                                )
                            })}
                        </Group>
                    )}

                    {chartMode === 'cluster' ? (
                        chartData.length === 0 ? (
                            <Stack align="center" h={205} justify="center">
                                <Text c="dimmed" size="xs">
                                    暂无{RANGE_LABELS[chartRange]}带宽采样数据
                                </Text>
                            </Stack>
                        ) : (
                            <AreaChart
                                areaChartProps={{
                                    margin: { bottom: 6, left: 0, right: 12, top: 8 }
                                }}
                                curveType="monotone"
                                data={chartData}
                                dataKey="time"
                                fillOpacity={0.25}
                                gridAxis="x"
                                h={205}
                                series={[
                                    { name: 'rxMbps', label: '下行 (Mbps)', color: 'cyan.5' },
                                    { name: 'txMbps', label: '上行 (Mbps)', color: 'violet.5' }
                                ]}
                                strokeDasharray="3 3"
                                strokeWidth={2}
                                tickLine="none"
                                tooltipAnimationDuration={120}
                                valueFormatter={(v) => `${Number(v).toFixed(2)} Mbps`}
                                withDots={chartData.length <= 2}
                                withGradient
                                xAxisProps={{
                                    dy: 6,
                                    minTickGap: 36,
                                    tick: { fill: '#94a3b8', fontSize: 11 }
                                }}
                                yAxisProps={{
                                    tick: { fill: '#94a3b8', fontSize: 11 },
                                    tickFormatter: (v: number) => Number(v).toFixed(1),
                                    width: 42
                                }}
                            />
                        )
                    ) : userChartData.length < 2 ? (
                        <Stack align="center" gap={4} h={205} justify="center">
                            <Text c="dimmed" size="xs">
                                按成员每 {userHistory?.sampleIntervalSec ?? 15} 秒采集一次，正在积累首组曲线点，约 30 秒后自动展示…
                            </Text>
                        </Stack>
                    ) : (
                        <AreaChart
                            areaChartProps={{
                                margin: { bottom: 6, left: 0, right: 12, top: 8 }
                            }}
                            curveType="monotone"
                            data={userChartData}
                            dataKey="time"
                            fillOpacity={selectedUserId === 'all' ? 0.14 : 0.25}
                            gridAxis="x"
                            h={205}
                            series={visibleUserSeries.map((u) => ({
                                name: u.key,
                                label: `${u.username} (Mbps)`,
                                color: u.color
                            }))}
                            strokeDasharray="3 3"
                            strokeWidth={2}
                            tickLine="none"
                            tooltipAnimationDuration={120}
                            valueFormatter={(v) => `${Number(v).toFixed(2)} Mbps`}
                            withDots={userChartData.length <= 2}
                            withGradient
                            xAxisProps={{
                                dy: 6,
                                minTickGap: 36,
                                tick: { fill: '#94a3b8', fontSize: 11 }
                            }}
                            yAxisProps={{
                                tick: { fill: '#94a3b8', fontSize: 11 },
                                tickFormatter: (v: number) => Number(v).toFixed(1),
                                width: 42
                            }}
                        />
                    )}
                </SectionCard.Section>
            </SectionCard.Root>
            </Box>

            <Modal
                onClose={() => setHealthNode(null)}
                opened={Boolean(healthNode)}
                size="lg"
                title={healthNode ? `一键体检 · ${healthNode.name}` : '节点出口体检'}
            >
                <Stack gap="md">
                    {healthLoading && !healthData ? (
                        <Group justify="center" py="lg">
                            <Loader size="sm" />
                            <Text size="sm">正在从 {healthNode?.name} 实测出口连通性...</Text>
                        </Group>
                    ) : healthError ? (
                        <Alert color="red" variant="light">
                            <Text size="sm">{healthError}</Text>
                        </Alert>
                    ) : (
                        healthData && (
                            <Stack gap="sm">
                                <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                                    <SectionCard.Root>
                                        <SectionCard.Section>
                                            <Text c="dimmed" size="xs">
                                                Google 204 延迟
                                            </Text>
                                            <Group gap="xs" mt={4}>
                                                <Badge
                                                    color={
                                                        healthData.g204Code === '204'
                                                            ? 'teal'
                                                            : 'red'
                                                    }
                                                    variant="light"
                                                >
                                                    HTTP {healthData.g204Code}
                                                </Badge>
                                                <Text fw={700} size="sm">
                                                    {healthData.g204Ms} ms
                                                </Text>
                                            </Group>
                                        </SectionCard.Section>
                                    </SectionCard.Root>
                                    <SectionCard.Root>
                                        <SectionCard.Section>
                                            <Text c="dimmed" size="xs">
                                                OpenAI API 出口
                                            </Text>
                                            <Group gap="xs" mt={4}>
                                                <Badge
                                                    color={
                                                        healthData.openaiCode === '401' ||
                                                        healthData.openaiCode === '200'
                                                            ? 'teal'
                                                            : healthData.openaiCode === '403'
                                                              ? 'orange'
                                                              : 'red'
                                                    }
                                                    variant="light"
                                                >
                                                    {healthData.openaiCode === '401' ||
                                                    healthData.openaiCode === '200'
                                                        ? `可达 (${healthData.openaiCode})`
                                                        : healthData.openaiCode === '403'
                                                          ? '受限 (403)'
                                                          : `异常 (${healthData.openaiCode})`}
                                                </Badge>
                                                <Text fw={600} size="xs">
                                                    {healthData.openaiMs} ms
                                                </Text>
                                            </Group>
                                        </SectionCard.Section>
                                    </SectionCard.Root>
                                    <SectionCard.Root>
                                        <SectionCard.Section>
                                            <Text c="dimmed" size="xs">
                                                ChatGPT 网页
                                            </Text>
                                            <Group gap="xs" mt={4}>
                                                <Badge
                                                    color={
                                                        healthData.chatgptCode === '200' ||
                                                        healthData.chatgptCode === '301' ||
                                                        healthData.chatgptCode === '302'
                                                            ? 'teal'
                                                            : healthData.chatgptCode === '403'
                                                              ? 'orange'
                                                              : 'red'
                                                    }
                                                    variant="light"
                                                >
                                                    {healthData.chatgptCode === '200' ||
                                                    healthData.chatgptCode === '301' ||
                                                    healthData.chatgptCode === '302'
                                                        ? `可达 (${healthData.chatgptCode})`
                                                        : healthData.chatgptCode === '403'
                                                          ? '受限 (403)'
                                                          : `异常 (${healthData.chatgptCode})`}
                                                </Badge>
                                                <Text fw={600} size="xs">
                                                    {healthData.chatgptMs} ms
                                                </Text>
                                            </Group>
                                        </SectionCard.Section>
                                    </SectionCard.Root>
                                </SimpleGrid>

                                <SectionCard.Root>
                                    <SectionCard.Section>
                                        <Stack gap={6}>
                                            <Group justify="space-between">
                                                <Text c="dimmed" size="xs">
                                                    出口 IPv4 / IPv6
                                                </Text>
                                                <Code>
                                                    {healthData.ipv4} · IPv6: {healthData.ipv6}
                                                </Code>
                                            </Group>
                                            <Group justify="space-between">
                                                <Text c="dimmed" size="xs">
                                                    核心监听端口 (28443 / 22229)
                                                </Text>
                                                <Code>{healthData.ports || '未检测到'}</Code>
                                            </Group>
                                        </Stack>
                                    </SectionCard.Section>
                                </SectionCard.Root>
                            </Stack>
                        )
                    )}
                </Stack>
            </Modal>

            <Modal
                onClose={() => setQuotaNode(null)}
                opened={Boolean(quotaNode)}
                size="md"
                title={quotaNode ? `VPS 流量配额 · ${quotaNode.name}` : 'VPS 流量配额'}
            >
                {quotaNode?.vpsQuota?.source === 'aliyun_cdt' ? (
                    <Stack gap="sm">
                        <Alert color="cyan" variant="light">
                            <Text size="xs">
                                {quotaNode.name} 自动每 5 分钟从 Netcup 的阿里云 CDT 守卫只读同步（不触发任何停机动作）。
                            </Text>
                        </Alert>
                        <SimpleGrid cols={3} spacing="xs">
                            <SectionCard.Root>
                                <SectionCard.Section>
                                    <Text c="dimmed" size="xs">
                                        当月已用
                                    </Text>
                                    <Text ff="monospace" fw={700} mt={4} size="sm">
                                        {quotaNode.vpsQuota.usedGib.toFixed(2)} GiB
                                    </Text>
                                </SectionCard.Section>
                            </SectionCard.Root>
                            <SectionCard.Root>
                                <SectionCard.Section>
                                    <Text c="dimmed" size="xs">
                                        停机阈值
                                    </Text>
                                    <Text ff="monospace" fw={700} mt={4} size="sm">
                                        {quotaNode.vpsQuota.limitGib.toFixed(0)} GiB
                                    </Text>
                                </SectionCard.Section>
                            </SectionCard.Root>
                            <SectionCard.Root>
                                <SectionCard.Section>
                                    <Text c="dimmed" size="xs">
                                        距停机剩余
                                    </Text>
                                    <Text c="teal" ff="monospace" fw={700} mt={4} size="sm">
                                        {(quotaNode.vpsQuota.remainingGib ?? 0).toFixed(2)} GiB
                                    </Text>
                                </SectionCard.Section>
                            </SectionCard.Root>
                        </SimpleGrid>
                        <Text c="dimmed" size="xs">
                            数据时间：{quotaNode.vpsQuota.rawTs || '-'}（注：剩余指距离自动停机保护线，非免费额度全部余量）
                        </Text>
                    </Stack>
                ) : (
                    <Stack gap="sm">
                        <Text c="dimmed" size="xs">
                            数据来源：{quotaNode?.vpsQuota?.sourceLabel ?? '-'} · 当前周期起点：
                            {quotaNode?.vpsQuota?.cycleStart ?? '-'} · 当前已计入：
                            {(quotaNode?.vpsQuota?.usedGib ?? 0).toFixed(2)} GiB
                        </Text>
                        <NumberInput
                            description="填 0 表示未设限额（仅显示已用）"
                            label="月流量总额（GiB）"
                            max={100000}
                            min={0}
                            onChange={(v) => setQuotaLimit(Number(v) || 0)}
                            value={quotaLimit}
                        />
                        <Stack gap={4}>
                            <Text fw={500} size="sm">
                                计费方向
                            </Text>
                            <SegmentedControl
                                data={[
                                    { label: '双向合计', value: 'both' },
                                    { label: '仅出站 (TX)', value: 'tx' },
                                    { label: '仅入站 (RX)', value: 'rx' }
                                ]}
                                onChange={(v) => {
                                    if (v === 'both' || v === 'tx' || v === 'rx') setQuotaDir(v)
                                }}
                                size="xs"
                                value={quotaDir}
                            />
                        </Stack>
                        <NumberInput
                            description="范围 1–28（跨月自动重置）"
                            label="每月账单重置日"
                            max={28}
                            min={1}
                            onChange={(v) => setQuotaResetDay(Number(v) || 1)}
                            value={quotaResetDay}
                        />
                        <NumberInput
                            description="若与商家后台差额固定，可填写本周期补差 GiB（下个周期自动归零）"
                            label="本周期校准偏移（GiB）"
                            max={100000}
                            min={-10000}
                            onChange={(v) => setQuotaOffset(Number(v) || 0)}
                            value={quotaOffset}
                        />
                        <Group justify="flex-end" mt="xs">
                            <Button
                                color="gray"
                                onClick={() => setQuotaNode(null)}
                                size="xs"
                                variant="subtle"
                            >
                                取消
                            </Button>
                            <Button
                                color="teal"
                                loading={quotaSaving}
                                onClick={handleSaveQuota}
                                size="xs"
                            >
                                保存并刷新
                            </Button>
                        </Group>
                    </Stack>
                )}
            </Modal>
        </Stack>
    )
}
