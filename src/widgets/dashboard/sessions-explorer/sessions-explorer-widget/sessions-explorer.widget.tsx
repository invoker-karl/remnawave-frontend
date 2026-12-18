import {
    ActionIcon,
    Affix,
    Badge,
    Button,
    Center,
    Group,
    Loader,
    Select,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    ThemeIcon,
    Tooltip,
    Transition
} from '@mantine/core'
import { useDebouncedValue, useWindowScroll } from '@mantine/hooks'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PiEmptyDuotone } from 'react-icons/pi'
import {
    TbAlertTriangle,
    TbArrowUp,
    TbFingerprint,
    TbNetwork,
    TbRadar,
    TbRadar2,
    TbRefresh,
    TbSearch,
    TbServer,
    TbTrash,
    TbUser,
    TbX
} from 'react-icons/tb'
import { VirtuosoGrid, VirtuosoGridHandle } from 'react-virtuoso'

import { useGetNodes } from '@shared/api/hooks'
import { EmptyPageLayout } from '@shared/ui/layouts/empty-page'
import { MetricCardShared } from '@shared/ui/metrics/metric-card'
import { PageHeaderShared } from '@shared/ui/page-header'
import { SectionCard } from '@shared/ui/section-card'

import { SessionsExplorerVirtualizedGridComponents } from './grid-components'
import { SessionsExplorerCard } from './sessions-explorer-card'
import { SessionsExplorerIdle } from './sessions-explorer-idle'
import { SessionsExplorerProgress } from './sessions-explorer-progress'
import { useSessionsExplorer } from './use-sessions-explorer'

const INTERVAL_STORAGE_KEY = 'rw_custom_sessions_interval'

function readSavedInterval(): string {
    try {
        const val = window.localStorage.getItem(INTERVAL_STORAGE_KEY)
        if (val && ['0', '15', '30', '60'].includes(val)) return val
    } catch {
        // ignore storage errors
    }
    return '30'
}

export function SessionsExplorerWidget() {
    const { t } = useTranslation()

    const { data: nodes } = useGetNodes()
    const {
        phase,
        progress,
        aggregatedUsers,
        stats,
        onlineNodes,
        isRefreshing,
        lastUpdatedAt,
        start,
        reset
    } = useSessionsExplorer(nodes)

    const [scroll] = useWindowScroll()
    const virtuosoRef = useRef<VirtuosoGridHandle>(null)
    const autoStartedRef = useRef(false)

    const [refreshSec, setRefreshSec] = useState<string>(readSavedInterval)
    const [selectedNodeUuid, setSelectedNodeUuid] = useState<string>('all')
    const [ipSearch, setIpSearch] = useState('')
    const [debouncedSearch] = useDebouncedValue(ipSearch, 200)

    useEffect(() => {
        if (!autoStartedRef.current && onlineNodes.length > 0 && phase === 'idle') {
            autoStartedRef.current = true
            void start()
        }
    }, [onlineNodes.length, phase, start])

    useEffect(() => {
        const sec = Number(refreshSec)
        if (!sec || sec <= 0 || phase !== 'completed') return
        const timer = window.setInterval(() => {
            if (!document.hidden && !isRefreshing) {
                void start({ silent: true })
            }
        }, sec * 1000)
        return () => window.clearInterval(timer)
    }, [refreshSec, phase, isRefreshing, start])

    const handleIntervalChange = (val: string | null) => {
        const next = val || '0'
        setRefreshSec(next)
        try {
            window.localStorage.setItem(INTERVAL_STORAGE_KEY, next)
        } catch {
            // ignore
        }
    }

    const nodeFilterOptions = useMemo(
        () => [
            { value: 'all', label: '全部节点' },
            ...onlineNodes.map((n) => ({ value: n.uuid, label: `${n.name} (${n.countryCode})` }))
        ],
        [onlineNodes]
    )

    const filteredUsers = useMemo(() => {
        let baseUsers = aggregatedUsers
        if (selectedNodeUuid !== 'all') {
            baseUsers = aggregatedUsers
                .map((u) => {
                    const matchedNodes = u.nodes.filter(
                        (n) => n.nodeUuid === selectedNodeUuid && n.ips.length > 0
                    )
                    if (matchedNodes.length === 0) return null
                    const uniqueSet = new Set<string>()
                    let totalIps = 0
                    for (const mn of matchedNodes) {
                        totalIps += mn.ips.length
                        for (const ip of mn.ips) uniqueSet.add(ip.ip)
                    }
                    return {
                        ...u,
                        nodes: matchedNodes,
                        totalIps,
                        uniqueIps: uniqueSet.size
                    }
                })
                .filter((u): u is NonNullable<typeof u> => u !== null)
        }
        const q = debouncedSearch.trim().toLowerCase()
        if (!q) return baseUsers
        return baseUsers.filter(
            (u) =>
                u.userId.toString().includes(q) ||
                (u.userInfo?.username ?? '').toLowerCase().includes(q) ||
                u.nodes.some((n) => n.ips.some((ip) => ip.ip.toLowerCase().includes(q)))
        )
    }, [aggregatedUsers, selectedNodeUuid, debouncedSearch])

    const isSearchActive = debouncedSearch.trim().length > 0 || selectedNodeUuid !== 'all'

    const ipThresholds = useMemo(() => {
        if (aggregatedUsers.length === 0) return { high: 0, mid: 0 }
        const max = aggregatedUsers[0].uniqueIps
        const min = aggregatedUsers[aggregatedUsers.length - 1].uniqueIps
        const range = max - min
        if (range === 0) return { high: max + 1, mid: max + 1 }
        return {
            high: min + range * 0.66,
            mid: min + range * 0.33
        }
    }, [aggregatedUsers])

    const itemContent = (index: number) => {
        const item = filteredUsers[index]
        if (!item) return null

        return (
            <div style={{ width: '100%' }}>
                <SessionsExplorerCard
                    highThreshold={ipThresholds.high}
                    ipSearchQuery={debouncedSearch.trim() || undefined}
                    midThreshold={ipThresholds.mid}
                    user={item}
                />
            </div>
        )
    }

    const handleStart = () => {
        setIpSearch('')
        start()
    }

    const handleReset = () => {
        setIpSearch('')
        setSelectedNodeUuid('all')
        reset()
    }

    const renderFailedState = () => (
        <SectionCard.Root gap="sm">
            <SectionCard.Section>
                <Center h="230">
                    <Stack align="center" gap="xs">
                        <ThemeIcon color="red" radius="md" size="xl" variant="soft">
                            <TbAlertTriangle size={24} />
                        </ThemeIcon>
                        <Text c="dimmed" size="md">
                            {t('sessions-explorer.widget.all-nodes-failed-to-return-session-data')}
                        </Text>
                        <Button
                            color="teal"
                            leftSection={<TbRefresh size={20} />}
                            onClick={handleReset}
                            size="sm"
                            variant="soft"
                        >
                            {t('common.action.try-again')}
                        </Button>
                    </Stack>
                </Center>
            </SectionCard.Section>
        </SectionCard.Root>
    )

    const renderCompletedState = () => (
        <Stack gap="md">
            {stats && (
                <SimpleGrid cols={{ xs: 2, sm: 2, md: 4 }} spacing="xs">
                    <MetricCardShared
                        iconColor="blue"
                        IconComponent={TbNetwork}
                        iconVariant="soft"
                        title={t('sessions-explorer.widget.total-ips')}
                        value={stats.totalIps}
                    />
                    <MetricCardShared
                        iconColor="teal"
                        IconComponent={TbFingerprint}
                        iconVariant="soft"
                        title={t('sessions-explorer.widget.unique-ips')}
                        value={stats.uniqueIps}
                    />
                    <MetricCardShared
                        iconColor="indigo"
                        IconComponent={TbServer}
                        iconVariant="soft"
                        title={t('sessions-explorer.widget.nodes-explored')}
                        value={stats.nodesScanned}
                    />
                    <MetricCardShared
                        iconColor="violet"
                        IconComponent={TbUser}
                        iconVariant="soft"
                        title={t('sessions-explorer.widget.total-users')}
                        value={stats.totalUsers}
                    />
                </SimpleGrid>
            )}

            {aggregatedUsers.length > 0 && (
                <Group gap="xs" wrap="wrap">
                    <Select
                        allowDeselect={false}
                        aria-label="按节点筛选"
                        data={nodeFilterOptions}
                        onChange={(v) => setSelectedNodeUuid(v || 'all')}
                        value={selectedNodeUuid}
                        w={190}
                    />
                    <TextInput
                        leftSection={<TbSearch size={16} />}
                        onChange={(e) => setIpSearch(e.currentTarget.value)}
                        placeholder="按用户名、用户 ID 或 IP 搜索..."
                        rightSection={
                            ipSearch ? (
                                <ActionIcon
                                    color="gray"
                                    onClick={() => setIpSearch('')}
                                    size="sm"
                                    variant="subtle"
                                >
                                    <TbX size={14} />
                                </ActionIcon>
                            ) : null
                        }
                        style={{ flex: 1 }}
                        value={ipSearch}
                    />
                    {isSearchActive && (
                        <Badge color="teal" size="xl" variant="soft">
                            {filteredUsers.length}
                        </Badge>
                    )}
                </Group>
            )}

            {aggregatedUsers.length === 0 && <EmptyPageLayout icon={<TbRadar size="3rem" />} />}

            {isSearchActive && filteredUsers.length === 0 && (
                <SectionCard.Root gap="sm">
                    <SectionCard.Section>
                        <Center h="160">
                            <Stack align="center" gap="xs">
                                <PiEmptyDuotone color="var(--mantine-color-gray-5)" size="2rem" />
                                <Text c="dimmed" size="sm">
                                    {t('sessions-explorer.widget.no-results-for-ip', {
                                        ip: debouncedSearch.trim()
                                    })}
                                </Text>
                            </Stack>
                        </Center>
                    </SectionCard.Section>
                </SectionCard.Root>
            )}

            {filteredUsers.length > 0 && (
                <VirtuosoGrid
                    components={SessionsExplorerVirtualizedGridComponents}
                    itemContent={itemContent}
                    overscan={{
                        main: 4,
                        reverse: 4
                    }}
                    ref={virtuosoRef}
                    totalCount={filteredUsers.length}
                    useWindowScroll={true}
                />
            )}
        </Stack>
    )

    return (
        <>
            <PageHeaderShared
                actions={
                    <Group gap="xs" wrap="wrap">
                        {lastUpdatedAt && (
                            <Badge
                                color={isRefreshing ? 'cyan' : 'teal'}
                                leftSection={isRefreshing ? <Loader size={12} /> : undefined}
                                size="lg"
                                variant="light"
                            >
                                {isRefreshing
                                    ? '后台刷新中...'
                                    : `更新于 ${new Date(lastUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })}`}
                            </Badge>
                        )}
                        <Select
                            allowDeselect={false}
                            aria-label="自动刷新间隔"
                            data={[
                                { value: '0', label: '自动刷新：关' },
                                { value: '15', label: '每 15 秒刷新' },
                                { value: '30', label: '每 30 秒刷新' },
                                { value: '60', label: '每 60 秒刷新' }
                            ]}
                            onChange={handleIntervalChange}
                            size="xs"
                            value={refreshSec}
                            w={135}
                        />
                        {phase === 'completed' && (
                            <>
                                <Tooltip label={t('sessions-explorer.widget.restart-scan')}>
                                    <ActionIcon
                                        color="teal"
                                        disabled={isRefreshing}
                                        onClick={() => start({ silent: true })}
                                        size="input-md"
                                        variant="soft"
                                    >
                                        <TbRefresh size={20} />
                                    </ActionIcon>
                                </Tooltip>
                                <Tooltip label={t('sessions-explorer.widget.clear-results')}>
                                    <ActionIcon
                                        color="red"
                                        onClick={handleReset}
                                        size="input-md"
                                        variant="soft"
                                    >
                                        <TbTrash size={20} />
                                    </ActionIcon>
                                </Tooltip>
                            </>
                        )}
                    </Group>
                }
                icon={<TbRadar2 size={24} />}
                title={t('constants.sessions-explorer')}
            />

            {phase === 'idle' && (
                <SessionsExplorerIdle onlineNodesCount={onlineNodes.length} onStart={handleStart} />
            )}
            {phase === 'running' && <SessionsExplorerProgress progress={progress} />}
            {phase === 'failed' && renderFailedState()}
            {phase === 'completed' && renderCompletedState()}

            <Affix position={{ bottom: 20, right: 20 }}>
                <Transition mounted={scroll.y > 300} transition="slide-up">
                    {(transitionStyles) => (
                        <ActionIcon
                            color="teal"
                            onClick={() => {
                                if (virtuosoRef.current) {
                                    virtuosoRef.current.scrollToIndex({
                                        index: 0,
                                        align: 'start',
                                        behavior: 'auto'
                                    })
                                }
                            }}
                            radius="xl"
                            size="xl"
                            style={transitionStyles}
                            variant="filled"
                        >
                            <TbArrowUp size={20} />
                        </ActionIcon>
                    )}
                </Transition>
            </Affix>
        </>
    )
}
