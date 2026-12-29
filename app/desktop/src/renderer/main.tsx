import type { AgentBridge } from '@faber/sdk'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { loadSettings, useSettings } from './state/use-settings'
import { AppearanceProvider } from './theme/AppearanceProvider'
import './style.css'

declare global {
  interface Window {
    agent: AgentBridge
  }
}

function Desktop({ initial }: { initial: Awaited<ReturnType<typeof loadSettings>> }) {
  const settings = useSettings(initial)
  return (
    <AppearanceProvider value={settings.value.appearance}>
      <App settings={settings} />
    </AppearanceProvider>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('缺少应用根元素')
void loadSettings().then((initial) => createRoot(root).render(<Desktop initial={initial} />))
