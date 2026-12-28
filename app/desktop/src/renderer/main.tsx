import { createRoot } from 'react-dom/client'
import { ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import type { AgentBridge } from '@faber/protocol'
import { App } from './App'
import './style.css'

declare global {
  interface Window {
    agent: AgentBridge
  }
}

createRoot(document.getElementById('root')!).render(
  <ConfigProvider locale={zhCN} theme={{
    token: { colorPrimary: '#5b53d8', borderRadius: 10, fontFamily: 'inherit' },
  }}>
    <App />
  </ConfigProvider>,
)
