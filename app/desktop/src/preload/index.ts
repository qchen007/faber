import { contextBridge } from 'electron'
import { agent } from './bridge/agent'

contextBridge.exposeInMainWorld('agent', agent)
