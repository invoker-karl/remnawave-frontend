import {
    Alert,
    Badge,
    Button,
    Code,
    CopyButton,
    Group,
    Loader,
    Modal,
    Progress,
    ScrollArea,
    Select,
    SimpleGrid,
    Stack,
    Table,
    Tabs,
    Text
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useCallback, useEffect, useState } from 'react'
import {
    TbActivityHeartbeat,
    TbAlertTriangle,
    TbChartBar,
    TbCheck,
    TbCopy,
    TbFileText,
    TbHistory,
    TbRadar2,
    TbRefresh,
    TbRotate,
    TbServer,
    TbShieldCheck,
    TbTerminal2
} from 'react-icons/tb'

import { instance } from '@shared/api/axios'
import { PageHeaderShared } from '@shared/ui/page-header'
import { SectionCard } from '@shared/ui/section-card'

interface MonitorNode {
    address: string
    containerRestarts: number
    containerStartedAt: string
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
    isDisabled: boolean
    lastCollectedAt: number | null
    load1: number
    load5: number
    load15: number
    memPct: number
    memTotalMb: number
    memUsedMb: number
    name: string
    netRxBytes: number
    netTxBytes: number
    ok: boolean
    rxMbps: number
    todayRxBytes: number
    todayTxBytes: number
    txMbps: number
    uptimeSec: number
    uuid: string
}

interface OverviewResponse {
    collectIntervalSec: number
    generatedAt: number
    lastCollectAt: number | null
    nodes: MonitorNode[]
    setupCommand: string
    summary: {
        diskAlertCount: number
        onlineNodes: number
        todayRxBytes: number
        todayTxBytes: number
        totalNodes: number
        totalRxMbps: number
        totalTxMbps: number
    }
}

interface BandwidthPoint {
    cpuPct: number
    memPct: number
    rxMbps: number
    ts: number
    txMbps: number
}

interface DailyTrafficPoint {
    day: string
    rxBytes: number
    totalBytes: number
    txBytes: number
}

interface HistoryResponse {
    bandwidth24h: BandwidthPoint[]
    daily14d: DailyTrafficPoint[]
    nodeUuid: string
}

interface AuditItem {
    action: string
    actor: string
    detail: string
    id: number
    ok: boolean
    target: string
    ts: number
}

interface NodeHealthResponse {
    chatgptCode: string
    chatgptMs: number
    checkedAt: number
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

interface NodeDiagResponse {
    checkedAt: number
    nodeName: string
    nodeUuid: string
    output: string
}

function formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B'
    if (bytes >= 1099511627776) return `${(bytes / 1099511627776).toFixed(2)} TB`
    if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
    return `${(bytes / 1024).toFixed(0)} KB`
}

function formatUptime(sec: number): string {
    if (!sec || sec <= 0) return '-'
    const d = Math.floor(sec / 86400)
    const h = Math.floor((sec % 86400) / 3600)
    const m = Math.floor((sec % 3600) / 60)
    if (d > 0) return `${d}天 ${h}小时`
    if (h > 0) return `${h}小时 ${m}分`
    return `${m}分钟`
}

function formatTime(ts: number | null): string {
    if (!ts) return '-'
    return new Date(ts * 1000).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    })
}

function formatShortTime(ts: number): string {
    return new Date(ts * 1000).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    })
}

const AUDIT_LABELS: Record<string, { color: string; label: string }> = {
    toggle_access_log: { label: '开关访问日志', color: 'blue' },
    clear_access_log: { label: '清空访问日志', color: 'yellow' },
    collect_now: { label: '手动采集监控', color: 'cyan' },
    restart_node_container: { label: '重启节点容器', color: 'orange' },
    disable_user: { label: '禁用用户', color: 'red' },
    enable_user: { label: '恢复用户', color: 'teal' }
}

function BandwidthSvgChart({ points }: { points: BandwidthPoint[] }) {
    if (!points.length) {
        return (
            <Text c="dimmed" py="xl" size="sm" ta="center">
                暂无 24 小时带宽采样数据，请等待后台采集或点击上方「立即采集」
            </Text>
        )
    }

    const width = 760
    const height = 220
    const padL = 48
    const padR = 16
    const padT = 16
    const padB = 28
    const innerW = width - padL - padR
    const innerH = height - padT - padB

    const maxVal = Math.max(
        1,
        ...points.map((p) => Math.max(p.rxMbps, p.txMbps))
    )
    const yMax = Math.ceil(maxVal * 1.15 * 10) / 10

    const getX = (idx: number) => {
        if (points.length <= 1) return padL + innerW / 2
        return padL + (idx / (points.length - 1)) * innerW
    }
    const getY = (val: number) => padT + innerH - (val / yMax) * innerH

    const rxPath = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.rxMbps).toFixed(1)}`)
        .join(' ')
    const txPath = points
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${getX(i).toFixed(1)} ${getY(p.txMbps).toFixed(1)}`)
        .join(' ')

    const latest = points[points.length - 1]
    const peakRx = Math.max(...points.map((p) => p.rxMbps))
    const peakTx = Math.max(...points.map((p) => p.txMbps))

    const yTicks = [0, 0.5, 1].map((r) => ({
        val: (yMax * r).toFixed(1),
        y: getY(yMax * r)
    }))

    return (
        <Stack gap="xs">
            <Group justify="space-between" wrap="wrap">
                <Group gap="md">
                    <Badge color="cyan" variant="light">
                        下行实时 {latest.rxMbps.toFixed(2)} Mbps（峰值 {peakRx.toFixed(2)}）
                    </Badge>
                    <Badge color="violet" variant="light">
                        上行实时 {latest.txMbps.toFixed(2)} Mbps（峰值 {peakTx.toFixed(2)}）
                    </Badge>
                </Group>
                <Text c="dimmed" size="xs">
                    共 {points.length} 个采样点
                </Text>
            </Group>

            <svg
                style={{ width: '100%', height: 'auto', display: 'block' }}
                viewBox={`0 0 ${width} ${height}`}
            >
                {yTicks.map((t, idx) => (
                    <g key={idx}>
                        <line
                            stroke="rgba(255,255,255,0.08)"
                            strokeDasharray="3 3"
                            x1={padL}
                            x2={width - padR}
                            y1={t.y}
                            y2={t.y}
                        />
                        <text
                            fill="#8c9bb5"
                            fontSize="11"
                            textAnchor="end"
                            x={padL - 6}
                            y={t.y + 4}
                        >
                            {t.val}
                        </text>
                    </g>
                ))}

                {points.length > 1 ? (
                    <>
                        <path d={rxPath} fill="none" stroke="#22b8cf" strokeWidth="2.2" />
                        <path d={txPath} fill="none" stroke="#9775fa" strokeWidth="2.2" />
                    </>
                ) : (
                    <>
                        <circle cx={getX(0)} cy={getY(points[0].rxMbps)} fill="#22b8cf" r="4" />
                        <circle cx={getX(0)} cy={getY(points[0].txMbps)} fill="#9775fa" r="4" />
                    </>
                )}

                <text fill="#8c9bb5" fontSize="11" textAnchor="start" x={padL} y={height - 6}>
                    {formatShortTime(points[0].ts)}
                </text>
                <text
                    fill="#8c9bb5"
                    fontSize="11"
                    textAnchor="end"
                    x={width - padR}
                    y={height - 6}
                >
                    {formatShortTime(latest.ts)}
                </text>
            </svg>
        </Stack>
    )
}

function DailyTrafficSvgChart({ days }: { days: DailyTrafficPoint[] }) {
    if (!days.length) {
        return (
            <Text c="dimmed" py="xl" size="sm" ta="center">
                暂无 14 天每日流量记录
            </Text>
        )
    }

    const width = 760
    const height = 220
    const padL = 52
    const padR = 16
    const padT = 22
    const padB = 28
    const innerW = width - padL - padR
    const innerH = height - padT - padB

    const maxBytes = Math.max(1024 * 1024, ...days.map((d) => d.totalBytes))
    const colW = innerW / days.length
    const barW = Math.max(12, Math.min(28, colW * 0.58))

    const formatShortBytes = (b: number) => {
        if (b <= 0) return '0'
        if (b >= 1073741824) return `${(b / 1073741824).toFixed(1)}G`
        return `${(b / 1048576).toFixed(0)}M`
    }

    return (
        <Stack gap="xs">
            <Group gap="md">
                <Badge color="cyan" variant="light">
                    下行 Rx
                </Badge>
                <Badge color="violet" variant="light">
                    上行 Tx
                </Badge>
            </Group>
            <svg
                style={{ width: '100%', height: 'auto', display: 'block' }}
                viewBox={`0 0 ${width} ${height}`}
            >
                <line
                    stroke="rgba(255,255,255,0.12)"
                    x1={padL}
                    x2={width - padR}
                    y1={padT + innerH}
                    y2={padT + innerH}
                />
                <text fill="#8c9bb5" fontSize="11" textAnchor="end" x={padL - 6} y={padT + 10}>
                    {formatShortBytes(maxBytes)}
                </text>
                <text
                    fill="#8c9bb5"
                    fontSize="11"
                    textAnchor="end"
                    x={padL - 6}
                    y={padT + innerH}
                >
                    0
                </text>

                {days.map((d, idx) => {
                    const cx = padL + idx * colW + colW / 2
                    const x = cx - barW / 2
                    const totalH = (d.totalBytes / maxBytes) * innerH
                    const rxH = d.totalBytes > 0 ? (d.rxBytes / d.totalBytes) * totalH : 0
                    const txH = totalH - rxH
                    const rxY = padT + innerH - rxH
                    const txY = rxY - txH
                    return (
                        <g key={d.day}>
                            {txH > 0 && (
                                <rect
                                    fill="#9775fa"
                                    height={Math.max(1, txH)}
                                    rx="2"
                                    width={barW}
                                    x={x}
                                    y={txY}
                                />
                            )}
                            {rxH > 0 && (
                                <rect
                                    fill="#22b8cf"
                                    height={Math.max(1, rxH)}
                                    rx="2"
                                    width={barW}
                                    x={x}
                                    y={rxY}
                                />
                            )}
                            {d.totalBytes > 0 && (
                                <text
                                    fill="#cfd8e3"
                                    fontSize="10"
                                    textAnchor="middle"
                                    x={cx}
                                    y={Math.max(12, txY - 4)}
                                >
                                    {formatShortBytes(d.totalBytes)}
                                </text>
                            )}
                            <text
                                fill="#8c9bb5"
                                fontSize="10"
                                textAnchor="middle"
                                x={cx}
                                y={height - 8}
                            >
                                {d.day.slice(5)}
                            </text>
                        </g>
                    )
                })}
            </svg>
        </Stack>
    )
}

export function ServerMonitorPage() {
    const [activeTab, setActiveTab] = useState<string>('cluster')
    const [overview, setOverview] = useState<OverviewResponse | null>(null)
    const [history, setHistory] = useState<HistoryResponse | null>(null)
    const [auditItems, setAuditItems] = useState<AuditItem[]>([])
    const [selectedNodeUuid, setSelectedNodeUuid] = useState<string>('all')
    const [autoRefreshSec, setAutoRefreshSec] = useState<string>('30')
    const [loading, setLoading] = useState(true)
    const [collecting, setCollecting] = useState(false)
    const [showSetup, setShowSetup] = useState(false)

    // Container logs modal
    const [logsNode, setLogsNode] = useState<{ name: string; uuid: string } | null>(null)
    const [logsLines, setLogsLines] = useState<string>('150')
    const [logsContent, setLogsContent] = useState<string>('')
    const [logsLoading, setLogsLoading] = useState(false)

    // Restart confirmation modal
    const [restartNode, setRestartNode] = useState<{ name: string; uuid: string } | null>(null)
    const [restarting, setRestarting] = useState(false)

    // Node health check modal
    const [healthNode, setHealthNode] = useState<{ name: string; uuid: string } | null>(null)
    const [healthData, setHealthData] = useState<NodeHealthResponse | null>(null)
    const [healthError, setHealthError] = useState<string | null>(null)
    const [healthLoading, setHealthLoading] = useState(false)

    // Node network diagnostic modal
    const [diagNode, setDiagNode] = useState<{ name: string; uuid: string } | null>(null)
    const [diagOutput, setDiagOutput] = useState<string>('')
    const [diagLoading, setDiagLoading] = useState(false)

    const fetchOverview = useCallback(async (silent = false) => {
        if (!silent) setLoading(true)
        try {
            const resp = await instance.get<OverviewResponse>(
                '/api/custom-logs/monitor/overview'
            )
            setOverview(resp.data)
        } catch (err: unknown) {
            if (!silent) {
                notifications.show({
                    color: 'red',
                    title: '加载服务器监控失败',
                    message: err instanceof Error ? err.message : '请求异常'
                })
            }
        } finally {
            if (!silent) setLoading(false)
        }
    }, [])

    const fetchHistory = useCallback(async (nodeUuid: string) => {
        try {
            const resp = await instance.get<HistoryResponse>('/api/custom-logs/monitor/history', {
                params: { nodeUuid }
            })
            setHistory(resp.data)
        } catch {
            // keep previous chart data
        }
    }, [])

    const fetchAudit = useCallback(async () => {
        try {
            const resp = await instance.get<{ items: AuditItem[] }>('/api/custom-logs/audit', {
                params: { limit: 120 }
            })
            setAuditItems(resp.data.items ?? [])
        } catch {
            // ignore background errors
        }
    }, [])

    const fetchAll = useCallback(
        async (silent = false) => {
            await Promise.all([
                fetchOverview(silent),
                fetchHistory(selectedNodeUuid),
                fetchAudit()
            ])
        },
        [fetchOverview, fetchHistory, fetchAudit, selectedNodeUuid]
    )

    useEffect(() => {
        void fetchAll(false)
    }, [fetchAll])

    useEffect(() => {
        const sec = Number(autoRefreshSec)
        if (!sec || sec <= 0) return
        const timer = window.setInterval(() => {
            if (!document.hidden && !collecting && !restarting) {
                void fetchAll(true)
            }
        }, sec * 1000)
        return () => window.clearInterval(timer)
    }, [autoRefreshSec, collecting, restarting, fetchAll])

    const handleCollectNow = async () => {
        setCollecting(true)
        try {
            const resp = await instance.post<OverviewResponse>(
                '/api/custom-logs/monitor/collect'
            )
            setOverview(resp.data)
            void fetchHistory(selectedNodeUuid)
            void fetchAudit()
            notifications.show({
                color: 'teal',
                title: '采集完成',
                message: `已完成全部在线节点主机指标采集`
            })
        } catch (err: unknown) {
            notifications.show({
                color: 'red',
                title: '采集失败',
                message: err instanceof Error ? err.message : '请求失败'
            })
        } finally {
            setCollecting(false)
        }
    }

    const loadNodeLogs = async (nodeUuid: string, lines: string) => {
        setLogsLoading(true)
        try {
            const resp = await instance.get<{ logs: string }>(
                '/api/custom-logs/monitor/node-logs',
                {
                    params: { nodeUuid, lines }
                }
            )
            setLogsContent(resp.data.logs || '(暂无日志输出)')
        } catch (err: unknown) {
            setLogsContent(
                `读取失败: ${err instanceof Error ? err.message : '未知错误'}`
            )
        } finally {
            setLogsLoading(false)
        }
    }

    const handleOpenLogs = (node: MonitorNode) => {
        setLogsNode({ uuid: node.uuid, name: node.name })
        setLogsContent('')
        void loadNodeLogs(node.uuid, logsLines)
    }

    const loadNodeHealth = async (nodeUuid: string) => {
        setHealthLoading(true)
        setHealthError(null)
        try {
            const resp = await instance.get<NodeHealthResponse>(
                '/api/custom-logs/monitor/node-health',
                { params: { nodeUuid } }
            )
            setHealthData(resp.data)
        } catch (err: unknown) {
            setHealthError(err instanceof Error ? err.message : '体检请求失败')
        } finally {
            setHealthLoading(false)
        }
    }

    const handleOpenHealth = (node: MonitorNode) => {
        setHealthNode({ uuid: node.uuid, name: node.name })
        setHealthData(null)
        setHealthError(null)
        void loadNodeHealth(node.uuid)
    }

    const loadNodeDiag = async (nodeUuid: string) => {
        setDiagLoading(true)
        try {
            const resp = await instance.get<NodeDiagResponse>(
                '/api/custom-logs/monitor/node-diag',
                { params: { nodeUuid } }
            )
            setDiagOutput(resp.data.output || '(无输出)')
        } catch (err: unknown) {
            setDiagOutput(`诊断失败: ${err instanceof Error ? err.message : '未知错误'}`)
        } finally {
            setDiagLoading(false)
        }
    }

    const handleOpenDiag = (node: MonitorNode) => {
        setDiagNode({ uuid: node.uuid, name: node.name })
        setDiagOutput('')
        void loadNodeDiag(node.uuid)
    }

    const handleConfirmRestart = async () => {
        if (!restartNode) return
        setRestarting(true)
        try {
            const resp = await instance.post<{
                containerStatus: string
                nodeName: string
                restartCount: number
            }>('/api/custom-logs/monitor/node-restart', {
                nodeUuid: restartNode.uuid
            })
            notifications.show({
                color: resp.data.containerStatus === 'running' ? 'teal' : 'yellow',
                title: '容器重启完成',
                message: `${resp.data.nodeName} 状态: ${resp.data.containerStatus}（累计重启 ${resp.data.restartCount} 次）`
            })
            setRestartNode(null)
            window.setTimeout(() => {
                void handleCollectNow()
            }, 2500)
        } catch (err: unknown) {
            notifications.show({
                color: 'red',
                title: '重启失败',
                message: err instanceof Error ? err.message : '容器重启失败'
            })
        } finally {
            setRestarting(false)
        }
    }

    const nodes = overview?.nodes ?? []
    const summary = overview?.summary
    const todayTotalBytes = (summary?.todayRxBytes ?? 0) + (summary?.todayTxBytes ?? 0)

    const nodeOptions = [
        { value: 'all', label: '全部节点汇总' },
        ...nodes.map((n) => ({ value: n.uuid, label: `${n.name} (${n.countryCode})` }))
    ]

    return (
        <Stack gap="md">
            <PageHeaderShared
                actions={
                    <Group gap="xs" wrap="wrap">
                        <Select
                            aria-label="自动刷新周期"
                            data={[
                                { value: '30', label: '自动刷新: 30秒' },
                                { value: '60', label: '自动刷新: 60秒' },
                                { value: '0', label: '自动刷新: 关闭' }
                            ]}
                            onChange={(v) => setAutoRefreshSec(v || '30')}
                            size="xs"
                            style={{ width: 148 }}
                            value={autoRefreshSec}
                        />
                        <Button
                            color="cyan"
                            leftSection={<TbActivityHeartbeat size={16} />}
                            loading={collecting}
                            onClick={handleCollectNow}
                            size="xs"
                            variant="light"
                        >
                            立即采集
                        </Button>
                        <Button
                            color="gray"
                            leftSection={loading ? <Loader size={14} /> : <TbRefresh size={16} />}
                            onClick={() => fetchAll(false)}
                            size="xs"
                            variant="subtle"
                        >
                            刷新页面
                        </Button>
                    </Group>
                }
                description="后台每 60 秒自动采集全部在线 VPS 主机资源、实时网速与 remnanode-trial 容器状态，并保留 24 小时带宽趋势与 14 天流量历史。"
                icon={<TbActivityHeartbeat size={24} />}
                title="服务器监控"
            />

            <SimpleGrid cols={{ base: 2, md: 4 }} spacing="sm">
                <SectionCard.Root>
                    <SectionCard.Section>
                        <Text c="dimmed" size="xs">
                            在线节点
                        </Text>
                        <Text fw={700} size="xl">
                            {summary ? `${summary.onlineNodes} / ${summary.totalNodes}` : '-'}
                        </Text>
                        <Text c="dimmed" size="xs">
                            最近采集：{formatTime(overview?.lastCollectAt ?? null)}
                        </Text>
                    </SectionCard.Section>
                </SectionCard.Root>

                <SectionCard.Root>
                    <SectionCard.Section>
                        <Text c="dimmed" size="xs">
                            集群实时带宽
                        </Text>
                        <Text c="cyan" fw={700} size="xl">
                            ↓ {summary ? summary.totalRxMbps.toFixed(2) : '0.00'} Mbps
                        </Text>
                        <Text c="violet" size="xs">
                            ↑ 上行 {summary ? summary.totalTxMbps.toFixed(2) : '0.00'} Mbps
                        </Text>
                    </SectionCard.Section>
                </SectionCard.Root>

                <SectionCard.Root>
                    <SectionCard.Section>
                        <Text c="dimmed" size="xs">
                            今日累计统计流量
                        </Text>
                        <Text fw={700} size="xl">
                            {formatBytes(todayTotalBytes)}
                        </Text>
                        <Text c="dimmed" size="xs">
                            ↓ {formatBytes(summary?.todayRxBytes ?? 0)} / ↑{' '}
                            {formatBytes(summary?.todayTxBytes ?? 0)}
                        </Text>
                    </SectionCard.Section>
                </SectionCard.Root>

                <SectionCard.Root>
                    <SectionCard.Section>
                        <Text c="dimmed" size="xs">
                            磁盘空间告警（&lt;500MB 或 &gt;85%）
                        </Text>
                        <Text
                            c={(summary?.diskAlertCount ?? 0) > 0 ? 'red' : 'teal'}
                            fw={700}
                            size="xl"
                        >
                            {summary?.diskAlertCount ?? 0} 台
                        </Text>
                        <Text c="dimmed" size="xs">
                            {(summary?.diskAlertCount ?? 0) > 0
                                ? '请留意系统盘余量或及时清理日志'
                                : '全部节点磁盘空间充足'}
                        </Text>
                    </SectionCard.Section>
                </SectionCard.Root>
            </SimpleGrid>

            {(summary?.diskAlertCount ?? 0) > 0 && (
                <Alert
                    color="red"
                    icon={<TbAlertTriangle size={18} />}
                    title="检测到小容量磁盘预警节点"
                    variant="light"
                >
                    <Text size="sm">
                        当前{' '}
                        {nodes
                            .filter((n) => n.diskAlert)
                            .map((n) => `${n.name}（剩余 ${n.diskAvailMb ?? '?'} MB，已用 ${n.diskPct ?? '?'}）`)
                            .join('、')}{' '}
                        剩余空间低于 500 MB 或使用率超过 85%，请避免长期开启访问日志。
                    </Text>
                </Alert>
            )}

            <Tabs onChange={(v) => setActiveTab(v || 'cluster')} value={activeTab}>
                <Tabs.List>
                    <Tabs.Tab leftSection={<TbServer size={16} />} value="cluster">
                        集群监控（{nodes.length}）
                    </Tabs.Tab>
                    <Tabs.Tab leftSection={<TbChartBar size={16} />} value="charts">
                        趋势图表
                    </Tabs.Tab>
                    <Tabs.Tab leftSection={<TbHistory size={16} />} value="audit">
                        操作审计（{auditItems.length}）
                    </Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel pt="md" value="cluster">
                    <Stack gap="md">
                        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                            {nodes.map((node) => {
                                const diskPctNum = node.diskPct
                                    ? Number(String(node.diskPct).replace('%', '')) || 0
                                    : 0
                                return (
                                    <SectionCard.Root key={node.uuid}>
                                        <SectionCard.Section>
                                            <Stack gap="sm">
                                                <Group justify="space-between" wrap="nowrap">
                                                    <Group gap="xs">
                                                        <Badge color="gray" variant="light">
                                                            {node.countryCode}
                                                        </Badge>
                                                        <Text fw={700} size="md">
                                                            {node.name}
                                                        </Text>
                                                        <Text c="dimmed" ff="monospace" size="xs">
                                                            {node.address}
                                                        </Text>
                                                    </Group>
                                                    <Group gap={6}>
                                                        <Badge
                                                            color={
                                                                node.containerStatus === 'running'
                                                                    ? 'teal'
                                                                    : 'red'
                                                            }
                                                            size="sm"
                                                            variant="light"
                                                        >
                                                            容器 {node.containerStatus}
                                                        </Badge>
                                                        {node.diskAlert && (
                                                            <Badge color="red" size="sm" variant="filled">
                                                                磁盘告警
                                                            </Badge>
                                                        )}
                                                    </Group>
                                                </Group>

                                                {!node.ok ? (
                                                    <Alert color="yellow" variant="light">
                                                        <Text size="xs">
                                                            采集异常：{node.error || '等待首次采集'}
                                                        </Text>
                                                    </Alert>
                                                ) : (
                                                    <Stack gap={6}>
                                                        <div>
                                                            <Group justify="space-between" mb={2}>
                                                                <Text size="xs">
                                                                    CPU ({node.cores} 核 · 负载{' '}
                                                                    {node.load1.toFixed(2)} /{' '}
                                                                    {node.load5.toFixed(2)})
                                                                </Text>
                                                                <Text fw={600} size="xs">
                                                                    {node.cpuPct.toFixed(1)}%
                                                                </Text>
                                                            </Group>
                                                            <Progress
                                                                color={
                                                                    node.cpuPct > 85
                                                                        ? 'red'
                                                                        : node.cpuPct > 60
                                                                          ? 'yellow'
                                                                          : 'cyan'
                                                                }
                                                                size="sm"
                                                                value={node.cpuPct}
                                                            />
                                                        </div>

                                                        <div>
                                                            <Group justify="space-between" mb={2}>
                                                                <Text size="xs">
                                                                    内存 ({node.memUsedMb} /{' '}
                                                                    {node.memTotalMb} MB)
                                                                </Text>
                                                                <Text fw={600} size="xs">
                                                                    {node.memPct.toFixed(1)}%
                                                                </Text>
                                                            </Group>
                                                            <Progress
                                                                color={
                                                                    node.memPct > 85
                                                                        ? 'red'
                                                                        : 'blue'
                                                                }
                                                                size="sm"
                                                                value={node.memPct}
                                                            />
                                                        </div>

                                                        <div>
                                                            <Group justify="space-between" mb={2}>
                                                                <Text
                                                                    c={
                                                                        node.diskAlert
                                                                            ? 'red'
                                                                            : undefined
                                                                    }
                                                                    size="xs"
                                                                >
                                                                    磁盘 (已用 {node.diskUsedMb} MB ·
                                                                    剩余 {node.diskAvailMb ?? 0} MB)
                                                                </Text>
                                                                <Text
                                                                    c={
                                                                        node.diskAlert
                                                                            ? 'red'
                                                                            : undefined
                                                                    }
                                                                    fw={600}
                                                                    size="xs"
                                                                >
                                                                    {node.diskPct ?? '-'}
                                                                </Text>
                                                            </Group>
                                                            <Progress
                                                                color={
                                                                    node.diskAlert ? 'red' : 'teal'
                                                                }
                                                                size="sm"
                                                                value={diskPctNum}
                                                            />
                                                        </div>

                                                        <Group justify="space-between" pt={4} wrap="wrap">
                                                            <Text c="cyan" size="xs">
                                                                实时网速：↓ {node.rxMbps.toFixed(2)} /
                                                                ↑ {node.txMbps.toFixed(2)} Mbps
                                                            </Text>
                                                            <Text c="dimmed" size="xs">
                                                                今日：
                                                                {formatBytes(
                                                                    node.todayRxBytes +
                                                                        node.todayTxBytes
                                                                )}
                                                            </Text>
                                                        </Group>

                                                        <Group justify="space-between" wrap="wrap">
                                                            <Text c="dimmed" size="xs">
                                                                系统运行：{formatUptime(node.uptimeSec)}{' '}
                                                                · 容器重启：{node.containerRestarts} 次
                                                            </Text>
                                                            <Text c="dimmed" size="xs">
                                                                网卡累计：↓{' '}
                                                                {formatBytes(node.netRxBytes)} / ↑{' '}
                                                                {formatBytes(node.netTxBytes)}
                                                            </Text>
                                                        </Group>
                                                    </Stack>
                                                )}

                                                <Group justify="flex-end" gap="xs" pt={4} wrap="wrap">
                                                    <Button
                                                        color="teal"
                                                        disabled={!node.isConnected}
                                                        leftSection={<TbRadar2 size={14} />}
                                                        onClick={() => handleOpenHealth(node)}
                                                        size="xs"
                                                        variant="light"
                                                    >
                                                        一键体检
                                                    </Button>
                                                    <Button
                                                        color="indigo"
                                                        disabled={!node.isConnected}
                                                        leftSection={<TbShieldCheck size={14} />}
                                                        onClick={() => handleOpenDiag(node)}
                                                        size="xs"
                                                        variant="light"
                                                    >
                                                        网络诊断
                                                    </Button>
                                                    <Button
                                                        color="blue"
                                                        disabled={!node.isConnected}
                                                        leftSection={<TbFileText size={14} />}
                                                        onClick={() => handleOpenLogs(node)}
                                                        size="xs"
                                                        variant="light"
                                                    >
                                                        容器日志
                                                    </Button>
                                                    <Button
                                                        color="cyan"
                                                        leftSection={<TbChartBar size={14} />}
                                                        onClick={() => {
                                                            setSelectedNodeUuid(node.uuid)
                                                            setActiveTab('charts')
                                                        }}
                                                        size="xs"
                                                        variant="subtle"
                                                    >
                                                        看趋势
                                                    </Button>
                                                    <Button
                                                        color="orange"
                                                        disabled={!node.isConnected}
                                                        leftSection={<TbRotate size={14} />}
                                                        onClick={() =>
                                                            setRestartNode({
                                                                uuid: node.uuid,
                                                                name: node.name
                                                            })
                                                        }
                                                        size="xs"
                                                        variant="light"
                                                    >
                                                        重启容器
                                                    </Button>
                                                </Group>
                                            </Stack>
                                        </SectionCard.Section>
                                    </SectionCard.Root>
                                )
                            })}
                        </SimpleGrid>

                        <SectionCard.Root>
                            <SectionCard.Section>
                                <Group justify="space-between">
                                    <Group gap="xs">
                                        <TbTerminal2 size={18} />
                                        <Text fw={600} size="sm">
                                            新 VPS 接入一键安装命令（日志读取 + 主机监控 + 容器运维）
                                        </Text>
                                    </Group>
                                    <Group gap="xs">
                                        {overview?.setupCommand && (
                                            <CopyButton value={overview.setupCommand}>
                                                {({ copied, copy }) => (
                                                    <Button
                                                        color={copied ? 'teal' : 'blue'}
                                                        leftSection={
                                                            copied ? (
                                                                <TbCheck size={14} />
                                                            ) : (
                                                                <TbCopy size={14} />
                                                            )
                                                        }
                                                        onClick={copy}
                                                        size="xs"
                                                        variant="light"
                                                    >
                                                        {copied ? '已复制' : '复制命令'}
                                                    </Button>
                                                )}
                                            </CopyButton>
                                        )}
                                        <Button
                                            onClick={() => setShowSetup((v) => !v)}
                                            size="xs"
                                            variant="subtle"
                                        >
                                            {showSetup ? '收起' : '展开'}
                                        </Button>
                                    </Group>
                                </Group>
                                {showSetup && (
                                    <Code block mt="xs" style={{ wordBreak: 'break-all' }}>
                                        {overview?.setupCommand || '正在加载...'}
                                    </Code>
                                )}
                            </SectionCard.Section>
                        </SectionCard.Root>
                    </Stack>
                </Tabs.Panel>

                <Tabs.Panel pt="md" value="charts">
                    <Stack gap="md">
                        <Group justify="space-between">
                            <Select
                                aria-label="选择统计节点"
                                data={nodeOptions}
                                onChange={(v) => setSelectedNodeUuid(v || 'all')}
                                style={{ width: 260 }}
                                value={selectedNodeUuid}
                            />
                            <Button
                                leftSection={<TbRefresh size={15} />}
                                onClick={() => fetchHistory(selectedNodeUuid)}
                                size="xs"
                                variant="subtle"
                            >
                                刷新图表
                            </Button>
                        </Group>

                        <SectionCard.Root>
                            <SectionCard.Section>
                                <Text fw={600} mb="sm" size="sm">
                                    24 小时带宽趋势（Mbps）
                                </Text>
                                <BandwidthSvgChart points={history?.bandwidth24h ?? []} />
                            </SectionCard.Section>
                        </SectionCard.Root>

                        <SectionCard.Root>
                            <SectionCard.Section>
                                <Text fw={600} mb="sm" size="sm">
                                    14 天每日流量统计
                                </Text>
                                <DailyTrafficSvgChart days={history?.daily14d ?? []} />
                            </SectionCard.Section>
                        </SectionCard.Root>
                    </Stack>
                </Tabs.Panel>

                <Tabs.Panel pt="md" value="audit">
                    <SectionCard.Root>
                        <SectionCard.Section>
                            <Group justify="space-between" mb="sm">
                                <Text fw={600} size="sm">
                                    管理员操作审计日志（保留最近 500 条）
                                </Text>
                                <Button
                                    leftSection={<TbRefresh size={15} />}
                                    onClick={fetchAudit}
                                    size="xs"
                                    variant="subtle"
                                >
                                    刷新日志
                                </Button>
                            </Group>
                            <ScrollArea>
                                <Table highlightOnHover striped withTableBorder>
                                    <Table.Thead>
                                        <Table.Tr>
                                            <Table.Th>时间</Table.Th>
                                            <Table.Th>操作者</Table.Th>
                                            <Table.Th>动作</Table.Th>
                                            <Table.Th>目标对象</Table.Th>
                                            <Table.Th>详情说明</Table.Th>
                                            <Table.Th>状态</Table.Th>
                                        </Table.Tr>
                                    </Table.Thead>
                                    <Table.Tbody>
                                        {auditItems.length === 0 ? (
                                            <Table.Tr>
                                                <Table.Td colSpan={6}>
                                                    <Text c="dimmed" py="md" size="sm" ta="center">
                                                        暂无操作记录
                                                    </Text>
                                                </Table.Td>
                                            </Table.Tr>
                                        ) : (
                                            auditItems.map((item) => {
                                                const meta = AUDIT_LABELS[item.action] ?? {
                                                    label: item.action,
                                                    color: 'gray'
                                                }
                                                return (
                                                    <Table.Tr key={item.id}>
                                                        <Table.Td>
                                                            <Text ff="monospace" size="xs">
                                                                {formatTime(item.ts)}
                                                            </Text>
                                                        </Table.Td>
                                                        <Table.Td>
                                                            <Text size="xs">{item.actor}</Text>
                                                        </Table.Td>
                                                        <Table.Td>
                                                            <Badge
                                                                color={meta.color}
                                                                size="sm"
                                                                variant="light"
                                                            >
                                                                {meta.label}
                                                            </Badge>
                                                        </Table.Td>
                                                        <Table.Td>
                                                            <Text fw={600} size="xs">
                                                                {item.target}
                                                            </Text>
                                                        </Table.Td>
                                                        <Table.Td>
                                                            <Text size="xs">{item.detail}</Text>
                                                        </Table.Td>
                                                        <Table.Td>
                                                            <Badge
                                                                color={item.ok ? 'teal' : 'red'}
                                                                size="xs"
                                                                variant="filled"
                                                            >
                                                                {item.ok ? '成功' : '失败'}
                                                            </Badge>
                                                        </Table.Td>
                                                    </Table.Tr>
                                                )
                                            })
                                        )}
                                    </Table.Tbody>
                                </Table>
                            </ScrollArea>
                        </SectionCard.Section>
                    </SectionCard.Root>
                </Tabs.Panel>
            </Tabs>

            <Modal
                onClose={() => setLogsNode(null)}
                opened={Boolean(logsNode)}
                size="xl"
                title={logsNode ? `容器日志 · ${logsNode.name} (remnanode-trial)` : '容器日志'}
            >
                <Stack gap="sm">
                    <Group justify="space-between">
                        <Select
                            aria-label="日志行数"
                            data={[
                                { value: '100', label: '最近 100 行' },
                                { value: '150', label: '最近 150 行' },
                                { value: '200', label: '最近 200 行' },
                                { value: '500', label: '最近 500 行' }
                            ]}
                            onChange={(v) => {
                                const val = v || '150'
                                setLogsLines(val)
                                if (logsNode) void loadNodeLogs(logsNode.uuid, val)
                            }}
                            size="xs"
                            style={{ width: 150 }}
                            value={logsLines}
                        />
                        <Group gap="xs">
                            <CopyButton value={logsContent}>
                                {({ copied, copy }) => (
                                    <Button
                                        color={copied ? 'teal' : 'blue'}
                                        leftSection={
                                            copied ? <TbCheck size={14} /> : <TbCopy size={14} />
                                        }
                                        onClick={copy}
                                        size="xs"
                                        variant="light"
                                    >
                                        {copied ? '已复制' : '复制日志'}
                                    </Button>
                                )}
                            </CopyButton>
                            <Button
                                leftSection={<TbRefresh size={14} />}
                                loading={logsLoading}
                                onClick={() => logsNode && loadNodeLogs(logsNode.uuid, logsLines)}
                                size="xs"
                                variant="light"
                            >
                                刷新
                            </Button>
                        </Group>
                    </Group>
                    <ScrollArea h={420}>
                        <Code
                            block
                            style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 12 }}
                        >
                            {logsLoading && !logsContent ? '正在从节点读取容器日志...' : logsContent}
                        </Code>
                    </ScrollArea>
                </Stack>
            </Modal>

            <Modal
                onClose={() => !restarting && setRestartNode(null)}
                opened={Boolean(restartNode)}
                title="确认重启节点容器"
            >
                <Stack gap="md">
                    <Text size="sm">
                        确认重启节点{' '}
                        <Text component="span" fw={700}>
                            {restartNode?.name}
                        </Text>{' '}
                        上的 <Code>remnanode-trial</Code> 容器吗？重启期间该节点在线连接会短暂中断
                        5~10 秒。
                    </Text>
                    <Group justify="flex-end" gap="xs">
                        <Button
                            disabled={restarting}
                            onClick={() => setRestartNode(null)}
                            variant="subtle"
                        >
                            取消
                        </Button>
                        <Button
                            color="orange"
                            loading={restarting}
                            onClick={handleConfirmRestart}
                        >
                            确认重启
                        </Button>
                    </Group>
                </Stack>
            </Modal>

            <Modal
                onClose={() => setHealthNode(null)}
                opened={Boolean(healthNode)}
                size="lg"
                title={healthNode ? `一键体检 · ${healthNode.name}` : '节点出口体检'}
            >
                <Stack gap="md">
                    <Group justify="space-between">
                        <Text c="dimmed" size="xs">
                            直接从目标 VPS 出口实测 Google 204、OpenAI API、ChatGPT 与入站监听端口
                        </Text>
                        <Button
                            leftSection={<TbRefresh size={14} />}
                            loading={healthLoading}
                            onClick={() => healthNode && loadNodeHealth(healthNode.uuid)}
                            size="xs"
                            variant="light"
                        >
                            重新体检
                        </Button>
                    </Group>

                    {healthLoading && !healthData ? (
                        <Group justify="center" py="lg">
                            <Loader size="sm" />
                            <Text size="sm">正在从 {healthNode?.name} 发起实测...</Text>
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
                onClose={() => setDiagNode(null)}
                opened={Boolean(diagNode)}
                size="xl"
                title={diagNode ? `只读网络与安全诊断 · ${diagNode.name}` : '网络诊断'}
            >
                <Stack gap="sm">
                    <Group justify="space-between">
                        <Text c="dimmed" size="xs">
                            白名单只读采集：BBR 拥塞控制、默认路由、监听端口、UFW 防火墙规则及
                            Fail2ban 状态
                        </Text>
                        <Group gap="xs">
                            <CopyButton value={diagOutput}>
                                {({ copied, copy }) => (
                                    <Button
                                        color={copied ? 'teal' : 'blue'}
                                        leftSection={
                                            copied ? <TbCheck size={14} /> : <TbCopy size={14} />
                                        }
                                        onClick={copy}
                                        size="xs"
                                        variant="light"
                                    >
                                        {copied ? '已复制' : '复制'}
                                    </Button>
                                )}
                            </CopyButton>
                            <Button
                                leftSection={<TbRefresh size={14} />}
                                loading={diagLoading}
                                onClick={() => diagNode && loadNodeDiag(diagNode.uuid)}
                                size="xs"
                                variant="light"
                            >
                                刷新
                            </Button>
                        </Group>
                    </Group>
                    <ScrollArea h={420}>
                        <Code
                            block
                            style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 12 }}
                        >
                            {diagLoading && !diagOutput ? '正在采集节点网络与安全状态...' : diagOutput}
                        </Code>
                    </ScrollArea>
                </Stack>
            </Modal>
        </Stack>
    )
}
