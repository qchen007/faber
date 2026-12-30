import { Button, Spin } from 'antd'
import { Activity, useState } from 'react'
import styles from './App.module.css'
import { Composer } from './features/chat/composer/Composer'
import { Messages } from './features/chat/messages/Messages'
import { useChatInputs } from './features/chat/use-chat-inputs'
import { Extensions } from './features/extensions/Extensions'
import type { ChatActions } from './features/projects/ChatRow'
import { ProjectTree } from './features/projects/ProjectTree'
import { ProjectView } from './features/projects/ProjectView'
import { Search } from './features/projects/Search'
import { Schedules } from './features/schedules/Schedules'
import { Settings, SettingsMenu, type SettingsSection } from './features/settings/Settings'
import { RevisionDialog } from './shared/artifacts/RevisionDialog'
import { Mark } from './shared/Brand'
import { Header } from './shell/Header'
import { type Route, Sidebar } from './shell/Sidebar'
import { useChatSearch } from './shell/use-chat-search'
import { useChatPreferences } from './state/use-chat-preferences'
import { useModels } from './state/use-models'
import { useRuntime } from './state/use-runtime'
import type { SettingsController } from './state/use-settings'
import { projectContents } from './state/workspace'

export function App({ settings }: { settings: SettingsController }) {
  const inputs = useChatInputs()
  const [route, navigate] = useState<Route>({ page: 'chat' })
  const [section, setSection] = useState<SettingsSection>()
  const models = useModels(section === 'models')
  const runtime = useRuntime(inputs.accept)
  const { active, workspace, commands, ready, offline, persistent, turns, loading, pending } = runtime
  const { projects, visible, archived, drafts, schedules } = workspace
  const { searching, openSearch, closeSearch } = useChatSearch()
  const [collapsed, setCollapsed] = useState(false)
  const [artifact, setArtifact] = useState<string>()
  const { enterToSend } = settings.value
  const { page } = route
  const chat = workspace.chats.find((c) => c.id === active)
  const session = useChatPreferences(active, chat, models.catalog, runtime.configureChat)
  const { preferences, selected, unavailable } = session
  const available = !!selected?.ready
  const canSend = runtime.canSend && !session.saving && (commands.length > 0 || available)
  const single = !!inputs.single[active] && preferences.contextEnabled
  const lastContext = turns.findLast((entry) => entry.run.context)?.run.context
  const schedule = workspace.scheduleById.get(active)
  const project = projects.find(
    (p) => p.id === (route.page === 'project' ? route.projectId : chat?.projectId),
  )
  const input = inputs.read(active)
  const sending = runtime.submitting
  const target = workspace.chats.find((c) => c.id === runtime.uncertain?.sessionId)
  const empty = !turns.length

  function openChat(id?: string) {
    closeSearch()
    setSection(undefined)
    runtime.select(id)
    navigate({ page: 'chat' })
  }

  function openProject(projectId: string) {
    navigate({ page: 'project', projectId })
  }

  function choose(command: string) {
    const id = crypto.randomUUID()
    inputs.change(id, `${command} `)
    openChat(id)
  }

  function onRemoved(id: string) {
    if (id === active && page === 'chat') runtime.select()
  }

  const actions: ChatActions = {
    projects,
    onOpen: openChat,
    async onUpdate(id, patch) {
      const saved = await runtime.updateChat(id, patch)
      if (saved && patch.archived) onRemoved(id)
      return saved
    },
    async onDelete(id) {
      const deleted = await runtime.deleteChat(id)
      if (deleted) onRemoved(id)
      return deleted
    },
  }

  return (
    <div className={styles.shell}>
      <Sidebar
        {...{ page, ready, persistent }}
        hidden={collapsed && !section}
        settingsMenu={
          section && (
            <SettingsMenu
              section={section}
              busy={settings.busy}
              onNavigate={setSection}
              onBack={() => setSection(undefined)}
            />
          )
        }
        onSettings={() => setSection('general')}
        onNavigate={navigate}
        onNewChat={() => openChat()}
        onSearch={openSearch}
        onCollapse={() => setCollapsed(true)}
      >
        <ProjectTree
          actions={actions}
          available={visible}
          ready={ready}
          projectId={project?.id}
          selectedChat={page === 'chat' ? active : undefined}
          selectedProject={route.page === 'project' ? route.projectId : undefined}
          onSave={runtime.saveProject}
          onOpenProject={openProject}
        />
      </Sidebar>
      {searching && <Search {...{ actions, visible, archived }} onClose={closeSearch} />}
      <main className={styles.main}>
        {section && <Settings {...{ persistent, settings, models, section }} />}
        <Activity mode={section ? 'hidden' : 'visible'}>
          <Header
            {...{ collapsed, project, offline, ready }}
            schedule={!!schedule}
            hasCommands={!!commands.length}
            modelName={selected?.model.displayName ?? (unavailable ? '模型不可用' : undefined)}
            catalog={models.catalog}
            choice={preferences.model}
            changing={session.saving || !runtime.canSubmit || loading}
            onModel={(model) => void session.update({ model })}
            modelReady={available}
            onModels={() => setSection('models')}
            title={page === 'chat' ? (chat?.title ?? '新聊天') : undefined}
            onExpand={() => setCollapsed(false)}
            onReconnect={runtime.reconnect}
            onOpenProject={openProject}
            onSchedules={() => navigate({ page: 'schedules' })}
          />
          {runtime.uncertain && (
            <div role="alert" className={styles.notice}>
              <span>“{target?.title ?? '新聊天'}”请求响应超时，执行结果待确认。</span>
              <Button size="small" disabled={pending} onClick={runtime.reconcile}>
                核对原请求
              </Button>
            </div>
          )}
          {page === 'project' && project && (
            <ProjectView
              project={project}
              actions={actions}
              {...projectContents(workspace, project.id)}
              onOpenDraft={setArtifact}
              onCreateChat={runtime.createChat}
              onSave={runtime.saveProject}
              onRemove={async (id) => {
                const removed = await runtime.removeProject(id)
                if (removed) openChat()
                return removed
              }}
            />
          )}
          {page === 'schedules' && (
            <Schedules
              {...{ schedules, projects, commands, persistent, ready }}
              canRun={runtime.canSubmit}
              onOpenChat={openChat}
              onSave={runtime.saveSchedule}
              onRemove={runtime.removeSchedule}
              onRun={(item) =>
                runtime.submit({ source: 'schedule', input: item.command, sessionId: item.id })
              }
            />
          )}
          {page === 'extensions' && (
            <Extensions commands={commands} drafts={drafts} onOpenDraft={setArtifact} onChoose={choose} />
          )}
          {page === 'chat' &&
            (loading ? (
              <Spin className={styles.loading} />
            ) : (
              <>
                {empty ? (
                  <div className={styles.intro}>
                    <Mark />
                    <h1>{schedule ? '暂无运行记录' : '今天想做什么？'}</h1>
                    <p>
                      {schedule
                        ? '任务执行后，记录会显示在这里。'
                        : available
                          ? preferences.contextEnabled
                            ? '可在授权后使用本会话历史。输入 / 浏览本地命令。'
                            : '仅发送当前消息。输入 / 浏览本地命令。'
                          : '创建技能、起草插件，或输入 / 浏览本地命令。'}
                    </p>
                  </div>
                ) : (
                  <Messages
                    key={`messages-${active}`}
                    turns={turns}
                    contextStartTaskId={chat?.contextStartTaskId}
                    progress={runtime.progress}
                    canRetry={canSend}
                    onResend={
                      available
                        ? (input) =>
                            void runtime.submit({
                              source: 'shortcut',
                              input,
                              sessionId: active,
                              options: session.options(single),
                            })
                        : undefined
                    }
                    onRetry={runtime.retry}
                    onCancel={runtime.cancel}
                    onOpenDraft={setArtifact}
                  />
                )}
                {!schedule && (
                  <Composer
                    key={active}
                    sessionId={active}
                    toolsReady={
                      !!selected?.ready &&
                      selected.connection.protocol === 'chat' &&
                      selected.model.capabilities.tools
                    }
                    modelReady={available}
                    modelUnavailable={unavailable}
                    context={{
                      enabled: preferences.contextEnabled,
                      single,
                      last: lastContext?.afterTaskId === chat?.contextStartTaskId ? lastContext : undefined,
                      onSingle: (value) => inputs.onlyOnce(active, value),
                      onEnabled: (value) => {
                        inputs.onlyOnce(active, false)
                        void session.update({ contextEnabled: value })
                      },
                      onReset: () => runtime.resetContext(active),
                    }}
                    {...{ commands, empty, enterToSend, canSend }}
                    input={input.text}
                    isSubmitting={sending?.sessionId === active && sending.source !== 'retry'}
                    onChange={(text) => inputs.change(active, text)}
                    onSubmit={(command) =>
                      runtime.submit({
                        ...inputs.prepare(active, command),
                        options: command.agent
                          ? { ...session.options(single), ...command.agent }
                          : session.options(single && !command.input.startsWith('/')),
                      })
                    }
                  />
                )}
              </>
            ))}
          {artifact && (
            <RevisionDialog
              key={artifact}
              artifactId={artifact}
              onSaved={() => void runtime.refreshWorkspace()}
              onClose={() => setArtifact(undefined)}
            />
          )}
        </Activity>
      </main>
    </div>
  )
}
