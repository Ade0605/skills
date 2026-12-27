import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { initialState, type Activity, type DemoState } from './data'

type DemoContextValue = {
  state: DemoState
  score: number
  update: (patch: Partial<DemoState>, activity?: Omit<Activity, 'id' | 'time'>) => void
  reset: () => void
}

const DemoContext = createContext<DemoContextValue | null>(null)
const STORAGE_KEY = 'starrdam-q-platform-demo-v1'

function loadState(): DemoState {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved ? { ...initialState, ...JSON.parse(saved) } : initialState
  } catch {
    return initialState
  }
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(loadState)

  useEffect(() => {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)) } catch { /* storage may be unavailable; the demo still works */ }
  }, [state])

  const update = useCallback((patch: Partial<DemoState>, activity?: Omit<Activity, 'id' | 'time'>) => {
    setState((current) => {
      const nextActivity = activity ? [{
        ...activity,
        id: `${Date.now()}-${Math.random()}`,
        time: new Date().toLocaleTimeString('en-GB', { hour12: false }),
      }, ...current.activity].slice(0, 40) : current.activity
      return { ...current, ...patch, activity: nextActivity }
    })
  }, [])

  const reset = useCallback(() => {
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* see above */ }
    setState(initialState)
  }, [])

  const score = useMemo(() => {
    let value = 310
    if (state.scanComplete) value += 65
    if (state.prApproved) value += 65
    if (state.labValidated) value += 85
    if (state.rollbackTested) value += 30
    if (state.supplierRequests.length >= 3) value += 45
    if (state.deviceVerified) value += 20
    if (state.academyCompleted.length >= 2) value += 20
    return Math.min(value, 1000)
  }, [state])

  const value = useMemo(() => ({ state, score, update, reset }), [state, score, update, reset])
  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>
}

// Context provider and its companion hook intentionally share one module.
// eslint-disable-next-line react-refresh/only-export-components
export function useDemo() {
  const value = useContext(DemoContext)
  if (!value) throw new Error('useDemo must be used within DemoProvider')
  return value
}
