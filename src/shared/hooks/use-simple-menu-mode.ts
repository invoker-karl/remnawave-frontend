import { useCallback, useSyncExternalStore } from 'react'

const STORAGE_KEY = 'rw_custom_simple_menu'
const EVENT_NAME = 'rw-custom-simple-menu-change'

function readSimpleMenuMode(): boolean {
    try {
        return window.localStorage.getItem(STORAGE_KEY) !== '0'
    } catch {
        return true
    }
}

function subscribe(callback: () => void): () => void {
    const handler = () => callback()
    window.addEventListener('storage', handler)
    window.addEventListener(EVENT_NAME, handler)
    return () => {
        window.removeEventListener('storage', handler)
        window.removeEventListener(EVENT_NAME, handler)
    }
}

export function useSimpleMenuMode() {
    const simpleMode = useSyncExternalStore(subscribe, readSimpleMenuMode, () => true)

    const setSimpleMode = useCallback((value: boolean) => {
        try {
            window.localStorage.setItem(STORAGE_KEY, value ? '1' : '0')
        } catch {
            // ignore storage errors
        }
        window.dispatchEvent(new Event(EVENT_NAME))
    }, [])

    const toggleSimpleMode = useCallback(() => {
        setSimpleMode(!readSimpleMenuMode())
    }, [setSimpleMode])

    return [simpleMode, toggleSimpleMode, setSimpleMode] as const
}
