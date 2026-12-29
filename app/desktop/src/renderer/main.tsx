import { createRoot } from 'react-dom/client'
import { App as AntApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import type { AgentBridge } from '@faber/sdk'
import { App } from './App'
import './style.css'

declare global {
  interface Window {
    agent: AgentBridge
  }
}

createRoot(document.getElementById('root')!).render(
  <ConfigProvider locale={zhCN} button={{ autoInsertSpace: false }} theme={{
    token: { colorPrimary: '#5854cb', borderRadius: 9, fontFamily: 'inherit', controlHeight: 36 },
  }}>
    <AntApp><App /></AntApp>
  </ConfigProvider>,
)
