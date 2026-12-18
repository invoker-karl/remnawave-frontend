import type { AggregatedUser, AggregatedUserNode } from './use-sessions-explorer'

import { ActionIcon, Badge, Box, Button, Group, Stack, Text, Tooltip } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { USERS_STATUS } from '@remnawave/backend-contract'
import { forwardRef, memo, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PiUserCircle } from 'react-icons/pi'
import { TbBan, TbCheck, TbFingerprint, TbId, TbServer, TbSum } from 'react-icons/tb'
import { GroupedVirtuoso } from 'react-virtuoso'

import { showModal } from '@shared/_modals/show-modal'
import { instance } from '@shared/api/axios'
import { useDisableUser, useEnableUser } from '@shared/api/hooks'
import { BaseOverlayHeader } from '@shared/ui/overlays/base-overlay-header'
import { SectionCard } from '@shared/ui/section-card'

import { SessionsExplorerIpRow } from './sessions-explorer-ip-row'
import styles from './sessions-explorer.module.css'

interface FlatIp {
    ip: AggregatedUserNode['ips'][number]
    nodeUuid: string
}

interface IProps {
    highThreshold: number
    ipSearchQuery?: string
    midThreshold: number
    user: AggregatedUser
}

function formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B'
    if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(2)} GB`
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
    return `${(bytes / 1024).toFixed(0)} KB`
}

function getIpCountColor(count: number, mid: number, high: number): string {
    if (count >= high) return 'red'
    if (count >= mid) return 'yellow'
    return 'teal'
}

const StickyGroupWrapper = forwardRef<HTMLDivElement, React.HTMLProps<HTMLDivElement>>(
    ({ className, style, ...rest }, ref) => (
        <div
            ref={ref}
            {...rest}
            className={className}
            style={{
                ...style
            }}
        />
    )
)

const TopItemListWrapper = forwardRef<HTMLDivElement, React.HTMLProps<HTMLDivElement>>(
    ({ style, ...rest }, ref) => <div ref={ref} {...rest} style={{ ...style, zIndex: 20 }} />
)

const virtuosoComponents = {
    Group: StickyGroupWrapper,
    TopItemList: TopItemListWrapper
}

export const SessionsExplorerCard = memo(
    ({ user, midThreshold, highThreshold, ipSearchQuery }: IProps) => {
        const { t } = useTranslation()

        const { visibleNodes, groupCounts, flatIps } = useMemo(() => {
            const visible: AggregatedUserNode[] = []
            const counts: number[] = []
            const flat: FlatIp[] = []
            for (const node of user.nodes) {
                if (node.ips.length > 0) {
                    visible.push(node)
                    counts.push(node.ips.length)
                    for (const ip of node.ips) flat.push({ ip, nodeUuid: node.nodeUuid })
                }
            }
            return { visibleNodes: visible, groupCounts: counts, flatIps: flat }
        }, [user.nodes])

        const handleViewUser = async () => {
            showModal('users_viewUserModal', { userId: user.userId })
        }

        const [localStatus, setLocalStatus] = useState<string>(
            user.userInfo?.status ?? USERS_STATUS.ACTIVE
        )
        useEffect(() => {
            if (user.userInfo?.status) {
                setLocalStatus(user.userInfo.status)
            }
        }, [user.userInfo?.status])

        const { mutateAsync: disableUser, isPending: isDisabling } = useDisableUser()
        const { mutateAsync: enableUser, isPending: isEnabling } = useEnableUser()
        const isStatusPending = isDisabling || isEnabling

        const displayTitle = user.userInfo
            ? `${user.userInfo.username} (#${user.userId})`
            : `ID #${user.userId}`

        const handleToggleUserStatus = async () => {
            if (localStatus !== USERS_STATUS.DISABLED) {
                if (
                    !window.confirm(
                        `确认立即禁用用户 ${displayTitle} 吗？禁用后该用户将立即断网。`
                    )
                ) {
                    return
                }
                try {
                    await disableUser({ route: { userId: user.userId } })
                    setLocalStatus(USERS_STATUS.DISABLED)
                    notifications.show({
                        color: 'orange',
                        title: '已禁用用户',
                        message: `${displayTitle} 已暂停代理接入`
                    })
                    void instance
                        .post('/api/custom-logs/audit', {
                            action: 'disable_user',
                            target: displayTitle,
                            detail: '会话管理器一键禁用'
                        })
                        .catch(() => {})
                } catch (err: unknown) {
                    notifications.show({
                        color: 'red',
                        title: '禁用失败',
                        message: err instanceof Error ? err.message : '操作失败'
                    })
                }
            } else {
                try {
                    await enableUser({ route: { userId: user.userId } })
                    setLocalStatus(USERS_STATUS.ACTIVE)
                    notifications.show({
                        color: 'teal',
                        title: '已恢复用户',
                        message: `${displayTitle} 已恢复启用`
                    })
                    void instance
                        .post('/api/custom-logs/audit', {
                            action: 'enable_user',
                            target: displayTitle,
                            detail: '会话管理器一键启用'
                        })
                        .catch(() => {})
                } catch (err: unknown) {
                    notifications.show({
                        color: 'red',
                        title: '启用失败',
                        message: err instanceof Error ? err.message : '操作失败'
                    })
                }
            }
        }
        const usedStr = user.userInfo ? formatBytes(user.userInfo.usedTrafficBytes) : null
        const limitStr =
            user.userInfo && user.userInfo.trafficLimitBytes > 0
                ? formatBytes(user.userInfo.trafficLimitBytes)
                : '无限制'
        const onlineStr = user.userInfo?.onlineAt
            ? new Date(user.userInfo.onlineAt).toLocaleString('zh-CN', {
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: false
              })
            : null

        return (
            <SectionCard.Root dividerOpacity={0.2} gap={10}>
                <SectionCard.Section>
                    <Stack gap={6}>
                        <Group gap="xs" justify="space-between" wrap="nowrap">
                            <BaseOverlayHeader
                                hideIcon
                                icon={
                                    <Tooltip label={t('node-active-session.item.widget.view-user')}>
                                        <ActionIcon
                                            color="cyan"
                                            onClick={handleViewUser}
                                            size="lg"
                                            variant="soft"
                                        >
                                            <PiUserCircle size={20} />
                                        </ActionIcon>
                                    </Tooltip>
                                }
                                IconComponent={TbId}
                                iconVariant="soft"
                                title={displayTitle}
                                titleOrder={5}
                                truncateTitle
                            />

                            <Group gap="xs" style={{ flexShrink: 0 }} wrap="nowrap">
                                <Tooltip label={t('sessions-explorer.widget.unique-ips')}>
                                    <Badge
                                        color={getIpCountColor(
                                            user.uniqueIps,
                                            midThreshold,
                                            highThreshold
                                        )}
                                        leftSection={<TbFingerprint size={16} />}
                                        size="lg"
                                        variant="soft"
                                    >
                                        {user.uniqueIps}
                                    </Badge>
                                </Tooltip>

                                <Tooltip label={t('sessions-explorer.widget.total-ips')}>
                                    <Badge
                                        leftSection={<TbSum size={16} />}
                                        size="lg"
                                        variant="default"
                                    >
                                        {user.totalIps}
                                    </Badge>
                                </Tooltip>
                            </Group>
                        </Group>

                        {user.userInfo && (
                            <Group gap="xs" justify="space-between" wrap="wrap">
                                <Group gap="xs" wrap="wrap">
                                    <Badge color="blue" size="sm" variant="light">
                                        已用 {usedStr} / {limitStr}
                                    </Badge>
                                    {localStatus === USERS_STATUS.DISABLED && (
                                        <Badge color="red" size="sm" variant="filled">
                                            已禁用
                                        </Badge>
                                    )}
                                    {onlineStr && (
                                        <Text c="dimmed" size="xs">
                                            最近活跃：{onlineStr}
                                        </Text>
                                    )}
                                </Group>
                                <Button
                                    color={localStatus === USERS_STATUS.DISABLED ? 'teal' : 'orange'}
                                    leftSection={
                                        localStatus === USERS_STATUS.DISABLED ? (
                                            <TbCheck size={14} />
                                        ) : (
                                            <TbBan size={14} />
                                        )
                                    }
                                    loading={isStatusPending}
                                    onClick={handleToggleUserStatus}
                                    size="compact-xs"
                                    variant="light"
                                >
                                    {localStatus === USERS_STATUS.DISABLED ? '恢复启用' : '禁用用户'}
                                </Button>
                            </Group>
                        )}
                    </Stack>
                </SectionCard.Section>

                <SectionCard.Section mt={-10} style={{ height: '400px' }}>
                    <GroupedVirtuoso
                        components={virtuosoComponents}
                        computeItemKey={(index) => {
                            const item = flatIps[index]
                            return item
                                ? `${item.nodeUuid}-${item.ip.ip}-${index}`
                                : `__group-${index}`
                        }}
                        groupContent={(groupIndex) => {
                            const node = visibleNodes[groupIndex]
                            if (!node) return null
                            return (
                                <Box className={styles.stickyNodeHeader}>
                                    <Group justify="space-between" wrap="nowrap">
                                        <BaseOverlayHeader
                                            countryCode={node.countryCode}
                                            hideIcon
                                            iconColor="blue"
                                            IconComponent={TbServer}
                                            iconVariant="soft"
                                            title={node.nodeName}
                                            titleOrder={6}
                                        />

                                        <Badge color="teal" size="lg" variant="default">
                                            {node.ips.length}
                                        </Badge>
                                    </Group>
                                </Box>
                            )
                        }}
                        groupCounts={groupCounts}
                        itemContent={(index) => {
                            const item = flatIps[index]
                            if (!item) return null
                            return (
                                <SessionsExplorerIpRow
                                    ip={item.ip}
                                    isMatch={!!ipSearchQuery && item.ip.ip.includes(ipSearchQuery)}
                                />
                            )
                        }}
                        style={{ height: '100%' }}
                    />
                </SectionCard.Section>
            </SectionCard.Root>
        )
    }
)
