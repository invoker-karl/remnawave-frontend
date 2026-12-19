import {
    ActionIcon,
    Alert,
    Badge,
    Button,
    Code,
    CopyButton,
    Group,
    Loader,
    ScrollArea,
    Select,
    SimpleGrid,
    Stack,
    Switch,
    Table,
    Tabs,
    Text,
    TextInput,
    Tooltip
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
    TbAlertTriangle,
    TbCheck,
    TbCopy,
    TbFileAnalytics,
    TbPlayerPlay,
    TbPlayerStop,
    TbRefresh,
    TbSearch,
    TbTerminal2,
    TbTrash,
    TbX
} from 'react-icons/tb'

import { instance } from '@shared/api/axios'
import { PageHeaderShared } from '@shared/ui/page-header'
import { SectionCard } from '@shared/ui/section-card'

interface NodeLogStatus {
    address: string
    countryCode: string
    diskAvailMb: number | null
    diskPct: string | null
    diskTotalMb: number | null
    diskUsedMb: number | null
    isConnected: boolean
    isDisabled: boolean
    logAccessEnabled: boolean
    logAccessPath: string
    logBytes: number
    logCapMb?: number
    logLines: number
    name: string
    profileName: string | null
    profileUuid: string | null
    sshError: string | null
    sshErrorType?: 'auth' | 'network' | null
    sshReady: boolean
    uuid: string
}

interface StatusResponse {
    generatedAt: number
    nodes: NodeLogStatus[]
    setupCommand: string
}

interface UserDomainStat {
    count: number
    host: string
    isDomestic: boolean
}

interface PerUserSummary {
    domesticDomains: Array<{ count: number; host: string }>
    domesticRequests: number
    nodes: Array<{ count: number; nodeName: string }>
    status: string
    topDomains: UserDomainStat[]
    totalRequests: number
    trafficLimitBytes: number
    usedTrafficBytes: number
    userId: number | string
    username: string
}

interface RecentRecord {
    host: string
    isDomestic: boolean
    nodeName: string
    port: string
    proto: string
    src: string
    timeUtc: string
    userId: string
    username: string
}

interface SummaryUserOption {
    userId: number
    username: string
}

interface SummaryResponse {
    generatedAt: number
    nodeErrors: Record<string, string>
    nodesScanned: number
    perUser: PerUserSummary[]
    recentRecords: RecentRecord[]
    totalMatchedLines: number
    users: SummaryUserOption[]
}

function formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B'
    if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
    return `${bytes} B`
}

function formatUtcToBeijing(timeUtc: string): string {
    const m = /^(\d{4})[/-](\d{2})[/-](\d{2})\s+(\d{2}):(\d{2}):(\d{2})/.exec(timeUtc.trim())
    if (!m) return timeUtc
    const ms = Date.UTC(
        Number(m[1]),
        Number(m[2]) - 1,
        Number(m[3]),
        Number(m[4]),
        Number(m[5]),
        Number(m[6])
    )
    if (!Number.isFinite(ms)) return timeUtc
    return new Date(ms).toLocaleString('zh-CN', {
        timeZone: 'Asia/Shanghai',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    })
}

export function AccessLogsPage() {
    const [searchParams] = useSearchParams()
    const [statusData, setStatusData] = useState<StatusResponse | null>(null)
    const [summaryData, setSummaryData] = useState<SummaryResponse | null>(null)
    const [loading, setLoading] = useState(true)
    const [busyAction, setBusyAction] = useState<string | null>(null)

    const [nodeFilter, setNodeFilter] = useState<string>(
        () => searchParams.get('nodeUuid') || 'all'
    )
    const [userFilter, setUserFilter] = useState<string>(
        () => searchParams.get('userId') || 'all'
    )

    useEffect(() => {
        const qNode = searchParams.get('nodeUuid')
        const qUser = searchParams.get('userId')
        if (qNode) setNodeFilter(qNode)
        if (qUser) setUserFilter(qUser)
    }, [searchParams])
    const [limitFilter, setLimitFilter] = useState<string>('2000')
    const [keywordInput, setKeywordInput] = useState<string>('')
    const [keywordFilter, setKeywordFilter] = useState<string>('')
    const [domesticOnly, setDomesticOnly] = useState(false)
    const [autoRefreshSec, setAutoRefreshSec] = useState<string>('15')
    const [showSetup, setShowSetup] = useState(false)

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setKeywordFilter(keywordInput.trim())
        }, 300)
        return () => window.clearTimeout(timer)
    }, [keywordInput])

    const fetchAll = useCallback(
        async (silent = false) => {
            if (!silent) setLoading(true)
            try {
                const [stRes, sumRes] = await Promise.allSettled([
                    instance.get<StatusResponse>('/api/custom-logs/status'),
                    instance.get<SummaryResponse>('/api/custom-logs/summary', {
                        params: {
                            nodeUuid: nodeFilter,
                            userId: userFilter,
                            limit: limitFilter,
                            domesticOnly: domesticOnly ? '1' : '0',
                            ...(keywordFilter ? { q: keywordFilter } : {})
                        }
                    })
                ])
                if (stRes.status === 'fulfilled') {
                    setStatusData(stRes.value.data)
                }
                if (sumRes.status === 'fulfilled') {
                    setSummaryData(sumRes.value.data)
                }
                if (!silent) {
                    const errs: string[] = []
                    if (stRes.status === 'rejected') {
                        errs.push(
                            stRes.reason instanceof Error ? stRes.reason.message : '节点状态接口异常'
                        )
                    }
                    if (sumRes.status === 'rejected') {
                        errs.push(
                            sumRes.reason instanceof Error ? sumRes.reason.message : '日志汇总接口异常'
                        )
                    }
                    if (errs.length > 0) {
                        notifications.show({
                            color: 'orange',
                            title: '部分数据加载失败',
                            message: errs.join('；')
                        })
                    }
                }
            } finally {
                if (!silent) setLoading(false)
            }
        },
        [nodeFilter, userFilter, limitFilter, domesticOnly, keywordFilter]
    )

    useEffect(() => {
        void fetchAll(false)
    }, [fetchAll])

    useEffect(() => {
        const sec = Number(autoRefreshSec)
        if (!sec || sec <= 0) return
        const timer = window.setInterval(() => {
            if (!document.hidden && !busyAction) {
                void fetchAll(true)
            }
        }, sec * 1000)
        return () => window.clearInterval(timer)
    }, [autoRefreshSec, busyAction, fetchAll])

    const handleToggle = async (
        nodeUuid: string,
        enabled: boolean,
        clearOnDisable = false,
        label = ''
    ) => {
        setBusyAction(`toggle:${nodeUuid}`)
        try {
            await instance.post('/api/custom-logs/toggle', {
                nodeUuid,
                enabled,
                clearOnDisable
            })
            notifications.show({
                color: 'teal',
                title: enabled ? '已开启访问日志' : '已关闭访问日志',
                message: label || (nodeUuid === 'all' ? '全部在线节点已更新，等待 Xray 重载 (~5s)' : '节点配置已更新')
            })
            window.setTimeout(() => {
                void fetchAll(true)
            }, 3500)
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : '切换日志开关失败'
            notifications.show({ color: 'red', title: '操作失败', message: msg })
        } finally {
            setBusyAction(null)
        }
    }

    const handleClear = async (nodeUuid: string, label = '') => {
        setBusyAction(`clear:${nodeUuid}`)
        try {
            await instance.post('/api/custom-logs/clear', { nodeUuid })
            notifications.show({
                color: 'teal',
                title: '已清空日志',
                message: label || '目标节点访问日志已清空'
            })
            await fetchAll(true)
        } catch (err: unknown) {
            const msg = err instanceof Error ? err.message : '清空日志失败'
            notifications.show({ color: 'red', title: '操作失败', message: msg })
        } finally {
            setBusyAction(null)
        }
    }

    const nodes = statusData?.nodes ?? []
    const unreadyNodes = nodes.filter(
        (n) => n.isConnected && !n.sshReady && n.sshErrorType === 'auth'
    )
    const networkIssueNodes = nodes.filter(
        (n) => n.isConnected && !n.sshReady && n.sshErrorType !== 'auth'
    )

    const nodeSelectData = [
        { value: 'all', label: '全部在线节点' },
        ...nodes.map((n) => ({ value: n.uuid, label: n.name }))
    ]

    const userSelectData = [
        { value: 'all', label: '全部用户' },
        ...(summaryData?.users ?? []).map((u) => ({
            value: String(u.userId),
            label: `${u.username} (#${u.userId})`
        }))
    ]

    return (
        <Stack gap="md">
            <PageHeaderShared
                actions={
                    <Group gap="xs" wrap="wrap">
                        <Button
                            color="teal"
                            leftSection={<TbPlayerPlay size={16} />}
                            loading={busyAction === 'toggle:all'}
                            onClick={() => handleToggle('all', true, false, '已向全部在线节点下发开启日志')}
                            size="xs"
                            variant="light"
                        >
                            全部开启
                        </Button>
                        <Button
                            color="red"
                            leftSection={<TbPlayerStop size={16} />}
                            loading={busyAction === 'toggle:all'}
                            onClick={() =>
                                handleToggle('all', false, true, '已关闭全部节点日志并清空日志文件')
                            }
                            size="xs"
                            variant="light"
                        >
                            全部关闭并清空
                        </Button>
                        <Button
                            color="gray"
                            leftSection={loading ? <Loader size={14} /> : <TbRefresh size={16} />}
                            onClick={() => fetchAll(false)}
                            size="xs"
                            variant="subtle"
                        >
                            立即刷新
                        </Button>
                    </Group>
                }
                description="支持常开记录，后台每 10 分钟自动原位裁剪（大盘节点上限 100 MB保留最近 60 MB；HK2 等小盘节点上限 30 MB 保留最近 18 MB），防止撑爆系统盘。"
                icon={<TbFileAnalytics size={24} />}
                title="排障日志"
            />

            {networkIssueNodes.length > 0 && (
                <Alert
                    color="blue"
                    icon={<TbAlertTriangle size={18} />}
                    title={`部分节点 SSH 连接波动（${networkIssueNodes.map((n) => n.name).join('、')}）`}
                    variant="light"
                >
                    <Text size="sm">
                        当前为跨境网络抖动或临时连接限速，请点击右上角「立即刷新」重试（详情：
                        {networkIssueNodes
                            .map((n) => `${n.name}: ${n.sshError || '连接超时'}`)
                            .join('；')}
                        ）。
                    </Text>
                </Alert>
            )}

            {unreadyNodes.length > 0 && (
                <Alert
                    color="yellow"
                    icon={<TbAlertTriangle size={18} />}
                    title={`发现 ${unreadyNodes.length} 台新节点尚未安装受限日志读取公钥（${unreadyNodes.map((n) => n.name).join('、')}）`}
                    variant="light"
                >
                    <Stack gap="xs">
                        <Text size="sm">
                            若需要在这台新 VPS 上读取日志，请展开并复制下方命令，到该 VPS 终端执行一次即可：
                        </Text>
                        <Group gap="xs">
                            <Button
                                leftSection={<TbTerminal2 size={14} />}
                                onClick={() => setShowSetup((v) => !v)}
                                size="xs"
                                variant="subtle"
                            >
                                {showSetup ? '收起初始化命令' : '展开一行初始化命令'}
                            </Button>
                            {statusData?.setupCommand && (
                                <CopyButton value={statusData.setupCommand}>
                                    {({ copied, copy }) => (
                                        <Button
                                            color={copied ? 'teal' : 'yellow'}
                                            leftSection={
                                                copied ? <TbCheck size={14} /> : <TbCopy size={14} />
                                            }
                                            onClick={copy}
                                            size="xs"
                                            variant="light"
                                        >
                                            {copied ? '已复制命令' : '一键复制初始化命令'}
                                        </Button>
                                    )}
                                </CopyButton>
                            )}
                        </Group>
                        {showSetup && (
                            <Code block style={{ wordBreak: 'break-all', whiteSpace: 'pre-wrap' }}>
                                {statusData?.setupCommand}
                            </Code>
                        )}
                    </Stack>
                </Alert>
            )}

            <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing="sm">
                {nodes.map((node) => {
                    const lowDisk =
                        node.diskAvailMb !== null &&
                        node.diskAvailMb <
                            (node.diskTotalMb !== null && node.diskTotalMb < 2500 ? 200 : 500)
                    return (
                        <SectionCard.Root dividerOpacity={0.18} gap="xs" key={node.uuid}>
                            <SectionCard.Section>
                                <Group justify="space-between" wrap="nowrap">
                                    <Group gap="xs" wrap="nowrap">
                                        <Text fw={600} size="sm">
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

                                    <Switch
                                        checked={node.logAccessEnabled}
                                        color="teal"
                                        disabled={busyAction !== null}
                                        label={node.logAccessEnabled ? '记录中' : '已关闭'}
                                        onChange={(e) =>
                                            handleToggle(
                                                node.uuid,
                                                e.currentTarget.checked,
                                                !e.currentTarget.checked,
                                                `${node.name} 日志已${e.currentTarget.checked ? '开启' : '关闭并清空'}`
                                            )
                                        }
                                        size="sm"
                                    />
                                </Group>

                                <Group gap="xs" justify="space-between" mt={8} wrap="wrap">
                                    <Group gap={6}>
                                        <Badge color="blue" size="xs" variant="light">
                                            日志 {formatBytes(node.logBytes)} / 上限{' '}
                                            {node.logCapMb ?? 100} MB · {node.logLines} 行
                                        </Badge>
                                        {node.diskAvailMb !== null ? (
                                            <Badge
                                                color={lowDisk ? 'orange' : 'gray'}
                                                size="xs"
                                                variant="light"
                                            >
                                                磁盘剩 {node.diskAvailMb} MB ({node.diskPct})
                                            </Badge>
                                        ) : (
                                            <Tooltip label={node.sshError || '连接异常'}>
                                                <Badge
                                                    color={
                                                        node.sshErrorType === 'auth'
                                                            ? 'yellow'
                                                            : 'orange'
                                                    }
                                                    size="xs"
                                                    variant="light"
                                                >
                                                    {node.sshReady
                                                        ? '未知'
                                                        : node.sshErrorType === 'auth'
                                                          ? 'SSH未授权'
                                                          : '连接波动'}
                                                </Badge>
                                            </Tooltip>
                                        )}
                                    </Group>

                                    {node.sshReady && (
                                        <Button
                                            color="gray"
                                            disabled={busyAction !== null || node.logBytes === 0}
                                            leftSection={<TbTrash size={13} />}
                                            onClick={() =>
                                                handleClear(node.uuid, `${node.name} 日志已清空`)
                                            }
                                            size="compact-xs"
                                            variant="subtle"
                                        >
                                            清空
                                        </Button>
                                    )}
                                </Group>
                            </SectionCard.Section>
                        </SectionCard.Root>
                    )
                })}
            </SimpleGrid>

            <SectionCard.Root>
                <SectionCard.Section>
                    <Group gap="sm" wrap="wrap">
                        <Select
                            allowDeselect={false}
                            data={nodeSelectData}
                            label="节点筛选"
                            onChange={(v) => setNodeFilter(v || 'all')}
                            size="xs"
                            value={nodeFilter}
                            w={170}
                        />
                        <Select
                            allowDeselect={false}
                            data={userSelectData}
                            label="用户筛选"
                            onChange={(v) => setUserFilter(v || 'all')}
                            size="xs"
                            value={userFilter}
                            w={190}
                        />
                        <Select
                            allowDeselect={false}
                            data={[
                                { value: '500', label: '每节点最近 500 行' },
                                { value: '2000', label: '每节点最近 2000 行' },
                                { value: '5000', label: '每节点最近 5000 行' }
                            ]}
                            label="采样深度"
                            onChange={(v) => setLimitFilter(v || '2000')}
                            size="xs"
                            value={limitFilter}
                            w={170}
                        />
                        <Select
                            allowDeselect={false}
                            data={[
                                { value: '0', label: '自动刷新：关' },
                                { value: '15', label: '每 15 秒刷新' },
                                { value: '30', label: '每 30 秒刷新' }
                            ]}
                            label="自动更新"
                            onChange={(v) => setAutoRefreshSec(v || '0')}
                            size="xs"
                            value={autoRefreshSec}
                            w={140}
                        />
                        <TextInput
                            label="域名 / IP 搜索"
                            leftSection={<TbSearch size={14} />}
                            onChange={(e) => setKeywordInput(e.currentTarget.value)}
                            placeholder="如 bilibili、openai、icloud"
                            rightSection={
                                keywordInput ? (
                                    <ActionIcon
                                        aria-label="清空搜索"
                                        color="gray"
                                        onClick={() => setKeywordInput('')}
                                        size="xs"
                                        variant="subtle"
                                    >
                                        <TbX size={13} />
                                    </ActionIcon>
                                ) : null
                            }
                            size="xs"
                            value={keywordInput}
                            w={220}
                        />
                        <Switch
                            checked={domesticOnly}
                            color="orange"
                            label="仅看疑似国内域名"
                            mt={18}
                            onChange={(e) => setDomesticOnly(e.currentTarget.checked)}
                        />
                    </Group>
                </SectionCard.Section>
            </SectionCard.Root>

            <Tabs defaultValue="summary">
                <Tabs.List mb="sm">
                    <Tabs.Tab value="summary">
                        按用户汇总 ({summaryData?.perUser.length ?? 0})
                    </Tabs.Tab>
                    <Tabs.Tab value="records">
                        最新连接明细 ({summaryData?.recentRecords.length ?? 0})
                    </Tabs.Tab>
                </Tabs.List>

                <Tabs.Panel value="summary">
                    {!summaryData || summaryData.perUser.length === 0 ? (
                        <SectionCard.Root>
                            <SectionCard.Section>
                                <Text c="dimmed" py="xl" ta="center">
                                    当前筛选条件下暂无访问记录（若节点日志开关刚打开，请稍候数秒并让客户端产生新连接后刷新）。
                                </Text>
                            </SectionCard.Section>
                        </SectionCard.Root>
                    ) : (
                        <SimpleGrid cols={{ base: 1, md: 2 }} spacing="md">
                            {summaryData.perUser.map((u) => (
                                <SectionCard.Root dividerOpacity={0.2} gap="xs" key={String(u.userId)}>
                                    <SectionCard.Section>
                                        <Group justify="space-between" wrap="wrap">
                                            <Group gap="xs">
                                                <Text fw={700} size="md">
                                                    {u.username}
                                                </Text>
                                                <Badge color="gray" size="sm" variant="light">
                                                    #{u.userId}
                                                </Badge>
                                                <Badge color="blue" size="sm" variant="light">
                                                    已用 {formatBytes(u.usedTrafficBytes)}
                                                </Badge>
                                            </Group>

                                            <Group gap="xs">
                                                <Badge color="teal" size="sm" variant="soft">
                                                    {u.totalRequests} 次连接
                                                </Badge>
                                                {u.domesticRequests > 0 && (
                                                    <Badge color="orange" size="sm" variant="filled">
                                                        疑似国内 {u.domesticRequests} 次
                                                    </Badge>
                                                )}
                                            </Group>
                                        </Group>

                                        <Group gap={6} mt={6} wrap="wrap">
                                            {u.nodes.map((nd) => (
                                                <Badge
                                                    color="indigo"
                                                    key={nd.nodeName}
                                                    size="xs"
                                                    variant="outline"
                                                >
                                                    {nd.nodeName}: {nd.count}
                                                </Badge>
                                            ))}
                                        </Group>
                                    </SectionCard.Section>

                                    <SectionCard.Section>
                                        <ScrollArea h={260}>
                                            <Table highlightOnHover striped verticalSpacing={4}>
                                                <Table.Thead>
                                                    <Table.Tr>
                                                        <Table.Th>目标域名 / IP</Table.Th>
                                                        <Table.Th w={80}>次数</Table.Th>
                                                        <Table.Th w={90}>判定</Table.Th>
                                                    </Table.Tr>
                                                </Table.Thead>
                                                <Table.Tbody>
                                                    {u.topDomains.map((d) => (
                                                        <Table.Tr key={d.host}>
                                                            <Table.Td>
                                                                <Text ff="monospace" size="xs">
                                                                    {d.host}
                                                                </Text>
                                                            </Table.Td>
                                                            <Table.Td>
                                                                <Text size="xs">{d.count}</Text>
                                                            </Table.Td>
                                                            <Table.Td>
                                                                {d.isDomestic ? (
                                                                    <Badge
                                                                        color="orange"
                                                                        size="xs"
                                                                        variant="light"
                                                                    >
                                                                        疑似国内
                                                                    </Badge>
                                                                ) : (
                                                                    <Badge
                                                                        color="gray"
                                                                        size="xs"
                                                                        variant="default"
                                                                    >
                                                                        正常
                                                                    </Badge>
                                                                )}
                                                            </Table.Td>
                                                        </Table.Tr>
                                                    ))}
                                                </Table.Tbody>
                                            </Table>
                                        </ScrollArea>
                                    </SectionCard.Section>
                                </SectionCard.Root>
                            ))}
                        </SimpleGrid>
                    )}
                </Tabs.Panel>

                <Tabs.Panel value="records">
                    <SectionCard.Root>
                        <SectionCard.Section>
                            <ScrollArea h={480}>
                                <Table highlightOnHover striped verticalSpacing={6}>
                                    <Table.Thead>
                                        <Table.Tr>
                                            <Table.Th>时间 (北京时间)</Table.Th>
                                            <Table.Th>节点</Table.Th>
                                            <Table.Th>用户</Table.Th>
                                            <Table.Th>目标域名 : 端口</Table.Th>
                                            <Table.Th>来源 IP</Table.Th>
                                            <Table.Th>标记</Table.Th>
                                        </Table.Tr>
                                    </Table.Thead>
                                    <Table.Tbody>
                                        {(summaryData?.recentRecords ?? []).map((r, idx) => (
                                            <Table.Tr key={`${r.timeUtc}-${r.host}-${idx}`}>
                                                <Table.Td>
                                                    <Tooltip label={`UTC: ${r.timeUtc}`}>
                                                        <Text
                                                            ff="monospace"
                                                            size="xs"
                                                            style={{ whiteSpace: 'nowrap' }}
                                                        >
                                                            {formatUtcToBeijing(r.timeUtc)}
                                                        </Text>
                                                    </Tooltip>
                                                </Table.Td>
                                                <Table.Td>
                                                    <Badge color="indigo" size="xs" variant="light">
                                                        {r.nodeName}
                                                    </Badge>
                                                </Table.Td>
                                                <Table.Td>
                                                    <Text fw={600} size="xs">
                                                        {r.username}
                                                    </Text>
                                                </Table.Td>
                                                <Table.Td>
                                                    <Text ff="monospace" size="xs">
                                                        {r.host}
                                                        {r.port ? `:${r.port}` : ''}
                                                    </Text>
                                                </Table.Td>
                                                <Table.Td>
                                                    <Text c="dimmed" ff="monospace" size="xs">
                                                        {r.src}
                                                    </Text>
                                                </Table.Td>
                                                <Table.Td>
                                                    {r.isDomestic ? (
                                                        <Badge
                                                            color="orange"
                                                            size="xs"
                                                            variant="light"
                                                        >
                                                            疑似国内
                                                        </Badge>
                                                    ) : (
                                                        <Badge
                                                            color="gray"
                                                            size="xs"
                                                            variant="default"
                                                        >
                                                            {r.proto}
                                                        </Badge>
                                                    )}
                                                </Table.Td>
                                            </Table.Tr>
                                        ))}
                                    </Table.Tbody>
                                </Table>
                            </ScrollArea>
                        </SectionCard.Section>
                    </SectionCard.Root>
                </Tabs.Panel>
            </Tabs>
        </Stack>
    )
}
