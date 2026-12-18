import { AreaChart } from '@mantine/charts'
import {
    Alert,
    Anchor,
    Badge,
    Box,
    Button,
    Code,
    Group,
    Loader,
    Modal,
    Progress,
    ScrollArea,
    SegmentedControl,
    SimpleGrid,
    Stack,
    Table,
    Text,
    Tooltip
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { GetBandwidthStatsCommand, GetStatsCommand } from '@remnawave/backend-contract'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import {
    TbActivityHeartbeat,
    TbAlertTriangle,
    TbArrowRight,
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
import { SectionCard } from '@shared/ui/section-card'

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
}

interface BandwidthPoint {
    rxMbps: number
    ts: number
    txMbps: number
}

interface UserRow {
    id: number
    status: string
    trafficLimitBytes: number
    userTraffic?: {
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

function formatShortTime(ts: number): string {
    return new Date(ts * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    })
}

function formatRelativeOnline(onlineAt: null | string | undefined): {
    isNow: boolean
    label: string
} {
    if (!onlineAt) return { isNow: false, label: '从未在线' }
    const ms = new Date(onlineAt).getTime()
    if (!Number.isFinite(ms)) return { isNow: false, label: '-' }
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
    if (diffSec <= 300) return { isNow: true, label: '在线' }
    if (diffSec < 3600) return { isNow: false, label: `${Math.floor(diffSec / 60)} 分钟前` }
    if (diffSec < 86400) return { isNow: false, label: `${Math.floor(diffSec / 3600)} 小时前` }
    return {
        isNow: false,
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

    const [overview, setOverview] = useState<OverviewResponse | null>(null)
    const [bwPoints, setBwPoints] = useState<BandwidthPoint[]>([])
    const [users, setUsers] = useState<UserRow[]>([])
    const [loading, setLoading] = useState(true)
    const [closingLogs, setClosingLogs] = useState(false)
    const [userSort, setUserSort] = useState<string>('online')

    const [healthNode, setHealthNode] = useState<{ name: string; uuid: string } | null>(null)
    const [healthData, setHealthData] = useState<NodeHealthResponse | null>(null)
    const [healthError, setHealthError] = useState<string | null>(null)
    const [healthLoading, setHealthLoading] = useState(false)

    const fetchAll = useCallback(async (silent = false) => {
        if (!silent) setLoading(true)
        try {
            const [ovRes, histRes, usersRes] = await Promise.all([
                instance.get<OverviewResponse>('/api/custom-logs/monitor/overview'),
                instance.get<{ bandwidth24h: BandwidthPoint[] }>(
                    '/api/custom-logs/monitor/history',
                    { params: { nodeUuid: 'all' } }
                ),
                instance.get<{ response?: { users?: UserRow[] } }>('/api/users', {
                    params: { size: 100 }
                })
            ])
            setOverview(ovRes.data)
            setBwPoints(histRes.data.bandwidth24h ?? [])
            setUsers(usersRes.data.response?.users ?? [])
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
    }, [])

    useEffect(() => {
        void fetchAll(false)
    }, [fetchAll])

    useEffect(() => {
        const timer = window.setInterval(() => {
            if (!document.hidden && !closingLogs) {
                void fetchAll(true)
            }
        }, 30000)
        return () => window.clearInterval(timer)
    }, [closingLogs, fetchAll])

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

    const sortedUsers = useMemo(() => {
        const list = [...users]
        if (userSort === 'traffic') {
            list.sort(
                (a, b) =>
                    Number(b.userTraffic?.usedTrafficBytes ?? 0) -
                    Number(a.userTraffic?.usedTrafficBytes ?? 0)
            )
        } else {
            list.sort((a, b) => {
                const ta = a.userTraffic?.onlineAt ? new Date(a.userTraffic.onlineAt).getTime() : 0
                const tb = b.userTraffic?.onlineAt ? new Date(b.userTraffic.onlineAt).getTime() : 0
                return tb - ta
            })
        }
        return list
    }, [users, userSort])

    const chartData = useMemo(
        () =>
            bwPoints.map((p) => ({
                time: formatShortTime(p.ts),
                rxMbps: p.rxMbps,
                txMbps: p.txMbps
            })),
        [bwPoints]
    )

    const peakRx = useMemo(
        () => (bwPoints.length ? Math.max(...bwPoints.map((p) => p.rxMbps)) : 0),
        [bwPoints]
    )
    const peakTx = useMemo(
        () => (bwPoints.length ? Math.max(...bwPoints.map((p) => p.txMbps)) : 0),
        [bwPoints]
    )

    const lastCollectStr = overview?.lastCollectAt
        ? formatShortTime(overview.lastCollectAt)
        : '-'

    return (
        <Stack gap="md">
            <Group justify="space-between" wrap="wrap">
                <Stack gap={2}>
                    <Group gap="xs">
                        <Text fw={700} size="lg">
                            个人总控台
                        </Text>
                        <Badge color="teal" size="xs" variant="dot">
                            每 30 秒自动刷新 · 最近采集 {lastCollectStr}
                        </Badge>
                    </Group>
                    <Text c="dimmed" size="xs">
                        一屏总览节点健康、实时带宽、成员用量与排障日志状态
                    </Text>
                </Stack>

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

            {(offlineNodes.length > 0 || diskAlertNodes.length > 0 || logEnabledCount > 0) && (
                <Stack gap="xs">
                    {offlineNodes.length > 0 && (
                        <Alert
                            color="red"
                            icon={<TbAlertTriangle size={18} />}
                            title={`检测到 ${offlineNodes.length} 台节点离线（${offlineNodes.map((n) => n.name).join('、')}）`}
                            variant="light"
                        >
                            <Group justify="space-between" wrap="wrap">
                                <Text size="xs">
                                    请前往「服务器监控」检查容器运行状态或重启节点。
                                </Text>
                                <Button
                                    color="red"
                                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                                    size="compact-xs"
                                    variant="light"
                                >
                                    前往排查
                                </Button>
                            </Group>
                        </Alert>
                    )}

                    {diskAlertNodes.length > 0 && (
                        <Alert
                            color="orange"
                            icon={<TbAlertTriangle size={18} />}
                            title={`磁盘空间预警：${diskAlertNodes.map((n) => `${n.name}（剩 ${n.diskAvailMb ?? '?'} MB / ${n.diskPct ?? '?'}）`).join('、')}`}
                            variant="light"
                        >
                            <Text size="xs">
                                小容量节点建议排查完毕后及时关闭访问日志，以免日志占满系统盘。
                            </Text>
                        </Alert>
                    )}

                    {logEnabledCount > 0 && (
                        <Alert
                            color="yellow"
                            icon={<TbFileAnalytics size={18} />}
                            title={`当前有 ${logEnabledCount} 台节点正在记录 Xray 访问日志`}
                            variant="light"
                        >
                            <Group justify="space-between" wrap="wrap">
                                <Text size="xs">
                                    如已完成分流或故障排查，可直接点击右侧按钮关闭并清空所有节点日志文件。
                                </Text>
                                <Group gap="xs">
                                    <Button
                                        color="gray"
                                        onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.ACCESS_LOGS)}
                                        size="compact-xs"
                                        variant="subtle"
                                    >
                                        查看排障日志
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
                                </Group>
                            </Group>
                        </Alert>
                    )}
                </Stack>
            )}

            <SimpleGrid cols={{ base: 2, lg: 4 }} spacing="sm">
                <Box
                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                    style={{ cursor: 'pointer' }}
                >
                    <SectionCard.Root>
                        <SectionCard.Section>
                            <Group justify="space-between">
                                <Text c="dimmed" size="xs">
                                    在线节点
                                </Text>
                                <TbServer size={16} style={{ opacity: 0.65 }} />
                            </Group>
                            <Text
                                c={
                                    summary && summary.onlineNodes < summary.totalNodes
                                        ? 'orange'
                                        : 'teal'
                                }
                                fw={700}
                                mt={4}
                                size="xl"
                            >
                                {summary ? `${summary.onlineNodes} / ${summary.totalNodes}` : '-'}
                            </Text>
                            <Text c="dimmed" mt={2} size="xs">
                                今日采集流量：
                                {summary
                                    ? formatBytes(summary.todayRxBytes + summary.todayTxBytes)
                                    : '-'}
                            </Text>
                        </SectionCard.Section>
                    </SectionCard.Root>
                </Box>

                <Box
                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SESSIONS_EXPLORER)}
                    style={{ cursor: 'pointer' }}
                >
                    <SectionCard.Root>
                        <SectionCard.Section>
                            <Group justify="space-between">
                                <Text c="dimmed" size="xs">
                                    当前在线用户
                                </Text>
                                <TbUsers size={16} style={{ opacity: 0.65 }} />
                            </Group>
                            <Text c="blue" fw={700} mt={4} size="xl">
                                {systemInfo.onlineStats.onlineNow}
                            </Text>
                            <Text c="dimmed" mt={2} size="xs">
                                今日活跃 {systemInfo.onlineStats.lastDay} 人 · 共{' '}
                                {systemInfo.users.totalUsers} 人
                            </Text>
                        </SectionCard.Section>
                    </SectionCard.Root>
                </Box>

                <Box
                    onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                    style={{ cursor: 'pointer' }}
                >
                    <SectionCard.Root>
                        <SectionCard.Section>
                            <Group justify="space-between">
                                <Text c="dimmed" size="xs">
                                    集群实时带宽
                                </Text>
                                <TbActivityHeartbeat size={16} style={{ opacity: 0.65 }} />
                            </Group>
                            <Text c="cyan" fw={700} mt={4} size="xl">
                                ↓ {summary ? summary.totalRxMbps.toFixed(2) : '0.00'} Mbps
                            </Text>
                            <Text c="violet" mt={2} size="xs">
                                ↑ 上行 {summary ? summary.totalTxMbps.toFixed(2) : '0.00'} Mbps
                            </Text>
                        </SectionCard.Section>
                    </SectionCard.Root>
                </Box>

                <Box
                    onClick={() => navigate(ROUTES.DASHBOARD.MANAGEMENT.NODES_STATS)}
                    style={{ cursor: 'pointer' }}
                >
                    <SectionCard.Root>
                        <SectionCard.Section>
                            <Group justify="space-between">
                                <Text c="dimmed" size="xs">
                                    今日代理流量
                                </Text>
                                <TbArrowRight size={16} style={{ opacity: 0.65 }} />
                            </Group>
                            <Text fw={700} mt={4} size="xl">
                                {bandwidthStats.bandwidthLastTwoDays.current}
                            </Text>
                            <Text c="dimmed" mt={2} size="xs">
                                本月累计 {bandwidthStats.bandwidthCalendarMonth.current}
                            </Text>
                        </SectionCard.Section>
                    </SectionCard.Root>
                </Box>
            </SimpleGrid>

            <SimpleGrid cols={{ base: 1, xl: 2 }} spacing="md">
                <SectionCard.Root>
                    <SectionCard.Section>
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
                                        <Table.Th>实时网速</Table.Th>
                                        <Table.Th ta="right">操作</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {nodes.map((node) => (
                                        <Table.Tr key={node.uuid}>
                                            <Table.Td>
                                                <Group gap={6} wrap="nowrap">
                                                    <Badge color="gray" size="xs" variant="light">
                                                        {node.countryCode}
                                                    </Badge>
                                                    <Text fw={600} size="xs">
                                                        {node.name}
                                                    </Text>
                                                    <Badge
                                                        color={node.isConnected ? 'teal' : 'red'}
                                                        size="xs"
                                                        variant="dot"
                                                    >
                                                        {node.isConnected ? '在线' : '离线'}
                                                    </Badge>
                                                </Group>
                                            </Table.Td>
                                            <Table.Td>
                                                {node.ok ? (
                                                    <Text size="xs">
                                                        {node.cpuPct.toFixed(0)}% ·{' '}
                                                        {node.memPct.toFixed(0)}%
                                                    </Text>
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
                                                        {node.diskAvailMb} MB
                                                    </Badge>
                                                ) : (
                                                    <Text c="dimmed" size="xs">
                                                        -
                                                    </Text>
                                                )}
                                            </Table.Td>
                                            <Table.Td>
                                                <Text c="cyan" ff="monospace" size="xs">
                                                    ↓{node.rxMbps.toFixed(2)} ↑
                                                    {node.txMbps.toFixed(2)}
                                                </Text>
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

                <SectionCard.Root>
                    <SectionCard.Section>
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
                                        { label: '按用量', value: 'traffic' }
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

                        <ScrollArea h={270}>
                            <Table highlightOnHover verticalSpacing="xs">
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>用户</Table.Th>
                                        <Table.Th>已用 / 限额</Table.Th>
                                        <Table.Th>最近活跃</Table.Th>
                                        <Table.Th ta="right">排障</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {sortedUsers.map((u) => {
                                        const used = Number(u.userTraffic?.usedTrafficBytes ?? 0)
                                        const limit = Number(u.trafficLimitBytes ?? 0)
                                        const pct =
                                            limit > 0
                                                ? Math.min(100, Math.round((used / limit) * 100))
                                                : 0
                                        const rel = formatRelativeOnline(u.userTraffic?.onlineAt)
                                        const isDisabled = u.status === 'DISABLED'
                                        return (
                                            <Table.Tr key={u.id}>
                                                <Table.Td>
                                                    <Group gap={6} wrap="nowrap">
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
                                                <Table.Td style={{ minWidth: 130 }}>
                                                    <Text size="xs">
                                                        {formatBytes(used)} /{' '}
                                                        {limit > 0 ? formatBytes(limit) : '无限制'}
                                                    </Text>
                                                    {limit > 0 && (
                                                        <Progress
                                                            color={pct > 85 ? 'red' : 'blue'}
                                                            mt={3}
                                                            size={4}
                                                            value={pct}
                                                        />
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
                        </ScrollArea>
                    </SectionCard.Section>
                </SectionCard.Root>
            </SimpleGrid>

            <SectionCard.Root>
                <SectionCard.Section>
                    <Group justify="space-between" mb="xs" wrap="wrap">
                        <Group gap="xs" wrap="wrap">
                            <Text fw={600} size="sm">
                                24 小时集群带宽趋势（Mbps）
                            </Text>
                            <Badge color="cyan" size="xs" variant="light">
                                下行峰值 {peakRx.toFixed(2)} Mbps
                            </Badge>
                            <Badge color="violet" size="xs" variant="light">
                                上行峰值 {peakTx.toFixed(2)} Mbps
                            </Badge>
                        </Group>
                        <Anchor
                            onClick={() => navigate(ROUTES.DASHBOARD.TOOLS.SERVER_MONITOR)}
                            size="xs"
                        >
                            查看 14 天统计 →
                        </Anchor>
                    </Group>

                    {chartData.length === 0 ? (
                        <Stack align="center" h={180} justify="center">
                            <Text c="dimmed" size="xs">
                                暂无 24 小时带宽采样数据
                            </Text>
                        </Stack>
                    ) : (
                        <AreaChart
                            curveType="monotone"
                            data={chartData}
                            dataKey="time"
                            fillOpacity={0.25}
                            gridAxis="x"
                            h={180}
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
                            xAxisProps={{ minTickGap: 28, tick: { fontSize: 11 } }}
                            yAxisProps={{ tick: { fontSize: 11 }, width: 56 }}
                        />
                    )}
                </SectionCard.Section>
            </SectionCard.Root>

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
        </Stack>
    )
}
