import { ipcRenderer } from 'electron'
import { externalLink, linkChannel } from '@faber/protocol'
import { modelCommand, modelProgress, modelResponse, modelsChannel, progressChannel } from '@faber/protocol'
import { settingsChannel, settingsCommand, settingsResponse } from '@faber/protocol'
import { agentChannel, eventChannel, runEvent, protocolCommand, response, type AgentBridge } from '@faber/protocol'

export const agent: AgentBridge = {
  async openLink(url) {
    await ipcRenderer.invoke(linkChannel, externalLink.parse(url))
  },
  async models(command) {
    return modelResponse.parse(await ipcRenderer.invoke(modelsChannel, modelCommand.parse(command)))
  },
  onProgress(listener) {
    const deliver = (_event: Electron.IpcRendererEvent, data: unknown) => listener(modelProgress.parse(data))
    ipcRenderer.on(progressChannel, deliver)
    return () => { ipcRenderer.off(progressChannel, deliver) }
  },
  async settings(command) {
    return settingsResponse.parse(await ipcRenderer.invoke(settingsChannel, settingsCommand.parse(command)))
  },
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
