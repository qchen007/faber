import { defaultPermission } from '@faber/sdk'
import { Button, type InputRef, Spin } from 'antd'
import { Activity, useEffect, useRef, useState } from 'react'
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
import { PanelCache, PanelToggle, WorkArea } from './shared/panel/WorkArea'
import { ChatContext, Directory, Permission, useBinding } from './shell/ChatContext'
import { Header, ModelPicker } from './shell/Header'
import { type Route, Sidebar } from './shell/Sidebar'
import { useChatSearch } from './shell/use-chat-search'
import { useChatPreferences } from './state/use-chat-preferences'
import { useModels } from './state/use-models'
import { useRuntime } from './state/use-runtime'
import type { SettingsController } from './state/use-settings'
import { projectContents } from './state/workspace'

export function App({ settings }: { settings: SettingsController }) {
  const inputs = useChatInputs()
  const editor = useRef<InputRef>(null)
  const [draftProject, setDraftProject] = useState<string>()
  const [selectedRoute, navigate] = useState<Route>()
  const [section, setSection] = useState<SettingsSection>()
  const models = useModels(section === 'models')
  const runtime = useRuntime(inputs.accept)
  const { active, workspace, commands, ready, offline, turns, loading, pending } = runtime
  const { projects, visible, archived, drafts, schedules } = workspace
  const { searching, openSearch, closeSearch } = useChatSearch()
  const [collapsed, setCollapsed] = useState(false)
  const [artifact, setArtifact] = useState<string>()
  const { enterToSend, showReasoning } = settings.value
  const route: Route = selectedRoute ?? { page: 'chat' }
  const { page } = route
  const chat = workspace.chats.find((c) => c.id === active)
  const session = useChatPreferences(active, chat, models.catalog, runtime.configureChat)
  const { preferences, selected, unavailable } = session
  const available = !!selected?.ready
  const canSend = runtime.canSend && !session.saving && (commands.length > 0 || available)
  const schedule = workspace.scheduleById.get(active)
  const project = projects.find(
    (p) => p.id === (route.page === 'project' ? route.projectId : chat ? chat.projectId : draftProject),
  )
  const repository = useBinding(project?.id)
  const binding = repository.binding
  const toolsReady =
    !!selected?.ready && selected.connection.protocol === 'chat' && selected.model.capabilities.tools
  const permission = preferences.permission ?? defaultPermission(project?.id)
  const input = inputs.read(active)
  const sending = runtime.submitting
  const target = workspace.chats.find((c) => c.id === runtime.uncertain?.sessionId)
  const empty = !turns.length

  function newProjectChat(id: string) {
    openChat()
    setDraftProject(id)
  }
  function openChat(id?: string) {
    setDraftProject(undefined)
    closeSearch()
    setSection(undefined)
    runtime.select(id)
    navigate({ page: 'chat' })
  }

  async function createProject(select: (id: string) => void) {
    const id = await runtime.createProject()
    if (id) select(id)
  }
  function selectProject(id?: string) {
    if (chat) void runtime.updateChat(active, { projectId: id ?? null })
    else setDraftProject(id)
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

  const modelPicker = (
    <ModelPicker
      ready={ready}
      hasCommands={!!commands.length}
      modelName={selected?.model.displayName ?? (unavailable ? '模型不可用' : undefined)}
      catalog={models.catalog}
      choice={preferences.model}
      changing={session.saving || !runtime.canSubmit || loading}
      onModel={(model) => void session.update({ model })}
      modelReady={available}
      onModels={() => setSection('models')}
    />
  )
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        !ready ||
        !(e.ctrlKey || e.metaKey) ||
        e.key.toLowerCase() !== 'n' ||
        document.querySelector('[role="dialog"],[role="alertdialog"]')
      )
        return
      e.preventDefault()
      openChat()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  const header = (
    <Header
      {...{ collapsed, offline }}
      schedule={!!schedule}
      onExpand={() => setCollapsed(false)}
      onReconnect={runtime.reconnect}
      onSchedules={() => navigate({ page: 'schedules' })}
      title={page === 'chat' ? (chat?.title ?? '新聊天') : undefined}
    >
      {page === 'chat' && !schedule ? <PanelToggle /> : modelPicker}
    </Header>
  )
  return (
    <PanelCache>
      <div className={styles.shell}>
        <Sidebar
          {...{ page, ready }}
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
            onCreate={() => void createProject(openProject)}
            onNewChat={newProjectChat}
            onOpenProject={openProject}
          />
        </Sidebar>
        {searching && <Search {...{ actions, visible, archived }} onClose={closeSearch} />}
        <main className={styles.main}>
          {section && <Settings {...{ settings, models, section }} />}
          <Activity mode={section ? 'hidden' : 'visible'}>
            {runtime.uncertain && (
              <div role="alert" className={styles.notice}>
                <span>“{target?.title ?? '新聊天'}”请求响应超时，执行结果待确认。</span>
                <Button size="small" disabled={pending} onClick={runtime.reconcile}>
                  核对原请求
                </Button>
              </div>
            )}
            {page === 'chat' ? (
              <WorkArea scope={`${active}:${project?.id ?? ''}`} projectId={project?.id} binding={binding}>
                {header}
                {loading ? (
                  <Spin className={styles.loading} />
                ) : (
                  <>
                    {empty ? (
                      <div className={styles.intro}>
                        <Mark />
                        <h1>{schedule ? '暂无运行记录' : '今天想做什么？'}</h1>
                      </div>
                    ) : (
                      <Messages
                        key={`messages-${active}`}
                        turns={turns}
                        showReasoning={showReasoning}
                        contextStartTaskId={chat?.contextStartTaskId}
                        contextStartRunId={chat?.contextStartRunId}
                        progress={runtime.progress}
                        canRetry={canSend}
                        onResend={
                          available
                            ? (input) =>
                                void runtime.submit({
                                  source: 'shortcut',
                                  input,
                                  sessionId: active,
                                  options: session.options(),
                                })
                            : undefined
                        }
                        onRetry={runtime.retry}
                        onOpenDraft={setArtifact}
                      />
                    )}
                    {!schedule && (
                      <Composer
                        editor={editor}
                        key={`${active}-${project?.id ?? ''}`}
                        sessionId={active}
                        toolsReady={toolsReady}
                        modelPicker={modelPicker}
                        modelReady={available}
                        contextBar={
                          empty && (
                            <ChatContext
                              {...{ project, projects, binding }}
                              onBound={repository.refresh}
                              disabled={pending || !ready}
                              onCreate={() => void createProject(selectProject)}
                              onSelect={selectProject}
                            />
                          )
                        }
                        permission={
                          <Permission
                            value={permission}
                            disabled={!ready || loading || !!pending || session.saving}
                            onChange={(permission) => void session.update({ permission })}
                          />
                        }
                        modelUnavailable={unavailable}
                        {...{ commands, empty, enterToSend }}
                        canSend={canSend}
                        input={input.text}
                        isSubmitting={sending?.sessionId === active && sending.source !== 'retry'}
                        activeRun={runtime.activeRun}
                        paused={runtime.paused}
                        onToggleRun={runtime.toggleRun}
                        onChange={(text) => inputs.change(active, text)}
                        onSubmit={(command) => {
                          const options = session.options()
                          const initialProjectId = !chat ? project?.id : undefined
                          const initial = initialProjectId ? { ...options, initialProjectId } : options
                          void runtime.submit({
                            ...inputs.prepare(active, command),
                            options: command.agent ? { ...initial, ...command.agent } : initial,
                          })
                        }}
                      />
                    )}
                  </>
                )}
              </WorkArea>
            ) : (
              header
            )}
            {page === 'project' && project && (
              <ProjectView
                project={project}
                directory={
                  <Directory
                    project={project}
                    binding={binding}
                    disabled={pending || !ready}
                    onBound={repository.refresh}
                  />
                }
                actions={actions}
                {...projectContents(workspace, project.id)}
                onOpenDraft={setArtifact}
                onCreateChat={newProjectChat}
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
                {...{ schedules, projects, commands, ready }}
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
    </PanelCache>
  )
}
