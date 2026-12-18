import { Box, Button, Divider, NavLink, Stack, Title } from '@mantine/core'
import { PiArrowRight } from 'react-icons/pi'
import { TbLayoutSidebarLeftCollapse, TbLayoutSidebarLeftExpand } from 'react-icons/tb'
import { NavLink as RouterLink, useLocation } from 'react-router'

import { useSimpleMenuMode } from '@shared/hooks'

import { useMobileMenuSections } from '../menu-sections/mobile-menu-sections'
import classes from './mobile-navigation.module.css'

interface IProps {
    onClose?: () => void
}

export const MobileNavigation = (props: IProps) => {
    const { onClose } = props
    const { pathname } = useLocation()
    const [simpleMode, toggleSimpleMode] = useSimpleMenuMode()

    const menu = useMobileMenuSections()

    return (
        <Stack gap="md" pb="md" pt="md">
            {menu.map((item, index) => (
                <Box key={item.id}>
                    {index > 0 && <Divider color="cyan.4" mb="lg" opacity={0.3} variant="dashed" />}
                    <Title className={classes.sectionTitle} order={6}>
                        {item.header}
                    </Title>

                    <Stack gap={1}>
                        {item.section.map((subItem) =>
                            subItem.dropdownItems ? (
                                <NavLink
                                    active={false}
                                    childrenOffset={0}
                                    className={classes.sectionLink}
                                    key={subItem.id}
                                    label={subItem.name}
                                    leftSection={subItem.icon && <subItem.icon />}
                                    variant="light"
                                >
                                    {subItem.dropdownItems?.map((dropdownItem) => (
                                        <NavLink
                                            active={pathname.includes(dropdownItem.href)}
                                            className={classes.sectionDropdownItemLink}
                                            component={RouterLink}
                                            key={dropdownItem.id}
                                            label={dropdownItem.name}
                                            leftSection={
                                                dropdownItem.icon ? (
                                                    <dropdownItem.icon />
                                                ) : (
                                                    <PiArrowRight />
                                                )
                                            }
                                            onClick={onClose}
                                            to={dropdownItem.href}
                                            variant="subtle"
                                        />
                                    ))}
                                </NavLink>
                            ) : (
                                <NavLink
                                    active={pathname === subItem.href}
                                    className={classes.sectionLink}
                                    component={RouterLink}
                                    key={subItem.id}
                                    label={subItem.name}
                                    leftSection={subItem.icon && <subItem.icon />}
                                    onClick={onClose}
                                    to={subItem.href}
                                    variant="subtle"
                                    {...(subItem.newTab
                                        ? { target: '_blank', rel: 'noopener noreferrer' }
                                        : {})}
                                />
                            )
                        )}
                    </Stack>
                </Box>
            ))}

            <Divider color="gray" opacity={0.25} variant="dashed" />
            <Button
                color={simpleMode ? 'teal' : 'gray'}
                fullWidth
                leftSection={
                    simpleMode ? (
                        <TbLayoutSidebarLeftExpand size={16} />
                    ) : (
                        <TbLayoutSidebarLeftCollapse size={16} />
                    )
                }
                onClick={toggleSimpleMode}
                size="xs"
                variant="light"
            >
                {simpleMode ? '当前：精简菜单（展开全部）' : '当前：完整菜单（切回精简）'}
            </Button>
        </Stack>
    )
}
