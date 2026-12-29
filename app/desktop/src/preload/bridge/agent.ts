import { ipcRenderer } from 'electron'
import { agentChannel, eventChannel, runEvent, protocolCommand, response, type AgentBridge } from '@faber/protocol'

export const agent: AgentBridge = {
  subscribe(listener) {
    const deliver = (_event: Electron.IpcRendererEvent, data: unknown) => listener(runEvent.parse(data))
    ipcRenderer.on(eventChannel, deliver)
    return () => { ipcRenderer.off(eventChannel, deliver) }
  },
  async request(command) {
    const result = await ipcRenderer.invoke(agentChannel, protocolCommand.parse(command))
    return response.parse(result)
  },
}
