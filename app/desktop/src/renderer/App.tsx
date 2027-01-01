import { Button, type InputRef, Spin } from 'antd'
import { Activity, useEffect, useRef, useState } from 'react'
import styles from './App.module.css'
import { useReview } from './features/chat/coding/Review'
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
import { ChatContext, Directory, type Intent, Permission, useBinding } from './shell/ChatContext'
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
  const [choice, setIntent] = useState<Intent>()
  const [acceptance, setAcceptance] = useState('')
  const [resume, setResume] = useState<{ runId: string; enabled: boolean }>()
  const [selectedRoute, navigate] = useState<Route>()
  const [section, setSection] = useState<SettingsSection>()
  const models = useModels(section === 'models')
  const runtime = useRuntime(inputs.accept)
  const { active, workspace, commands, ready, offline, persistent, turns, loading, pending } = runtime
  const { projects, visible, archived, drafts, schedules } = workspace
  const { searching, openSearch, closeSearch } = useChatSearch()
  const [collapsed, setCollapsed] = useState(false)
  const [artifact, setArtifact] = useState<string>()
  const { enterToSend } = settings.value
  const route: Route = selectedRoute ?? { page: 'chat' }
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
    (p) => p.id === (route.page === 'project' ? route.projectId : chat ? chat.projectId : draftProject),
  )
  const repository = useBinding(project?.id)
  const binding = repository.binding
  const toolsReady =
    !!selected?.ready && selected.connection.protocol === 'chat' && selected.model.capabilities.tools
  const previous = turns.findLast((e) => e.run.agent?.spec.mode === 'coding')?.run.agent?.spec
  const intent =
    choice ??
    (previous?.mode === 'coding' && previous.bindingId === binding?.bindingId ? previous.intent : 'auto')
  const coding = !!binding?.authorized && intent !== 'chat' && (toolsReady || intent !== 'auto')
  const input = inputs.read(active)
  const review = useReview({
    turns,
    binding,
    persistent,
    refresh: () => {
      void runtime.refreshConversation()
      void runtime.refreshWorkspace()
    },
    onContinue: (target, reference) => {
      setIntent(target.intent)
      setResume({ runId: target.fromRunId, enabled: true })
      if (reference)
        inputs.change(active, [input.text, `${reference} `].filter(Boolean).join('\n').slice(0, 4000))
      editor.current?.focus({ cursor: 'end' })
    },
  })
  const checkpoint = review.checkpoint
  const followUp =
    coding &&
    checkpoint &&
    checkpoint.intent === intent &&
    (resume?.runId === checkpoint.fromRunId
      ? resume.enabled
      : review.suggest &&
        preferences.contextEnabled &&
        !single &&
        (chat?.contextStartRunId
          ? chat.contextStartRunId !== checkpoint.fromRunId
          : chat?.contextStartTaskId !== checkpoint.taskId))
      ? checkpoint
      : undefined
  const sending = runtime.submitting
  const target = workspace.chats.find((c) => c.id === runtime.uncertain?.sessionId)
  const empty = !turns.length

  function newProjectChat(id: string) {
    openChat()
    setDraftProject(id)
  }
  function openChat(id?: string) {
    setDraftProject(undefined)
    setIntent(undefined)
    setResume(undefined)
    setAcceptance('')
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
            onNewChat={newProjectChat}
            onOpenProject={openProject}
          />
        </Sidebar>
        {searching && <Search {...{ actions, visible, archived }} onClose={closeSearch} />}
        <main className={styles.main}>
          {section && <Settings {...{ persistent, settings, models, section }} />}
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
              <WorkArea
                scope={`${active}:${project?.id ?? ''}`}
                projectId={project?.id}
                binding={binding}
                turns={turns}
                slots={review.slots}
              >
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
                        review={review}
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
                        editor={editor}
                        key={`${active}-${project?.id ?? ''}`}
                        sessionId={active}
                        toolsReady={toolsReady}
                        modelPicker={modelPicker}
                        modelReady={available}
                        coding={coding}
                        automatic={intent === 'auto'}
                        acceptance={acceptance}
                        onAcceptance={setAcceptance}
                        followUp={
                          followUp && (
                            <div className={styles.followUp}>
                              <span title={followUp.title}>
                                继续{followUp.version ? `候选 v${followUp.version}` : '上次任务'} ·{' '}
                                {followUp.title}
                              </span>
                              <Button
                                size="small"
                                type="text"
                                onClick={() => setResume({ runId: followUp.fromRunId, enabled: false })}
                              >
                                另起任务
                              </Button>
                            </div>
                          )
                        }
                        contextBar={
                          <ChatContext
                            existing={!!chat}
                            key={active}
                            {...{ project, projects, binding }}
                            save={runtime.saveProject}
                            refresh={runtime.refreshWorkspace}
                            onBound={repository.refresh}
                            disabled={pending || !ready}
                            onSelect={(id) => {
                              if (chat) void runtime.updateChat(active, { projectId: id ?? null })
                              else setDraftProject(id)
                              setIntent(undefined)
                              setResume(undefined)
                              setAcceptance('')
                            }}
                          />
                        }
                        permission={
                          binding?.authorized ? (
                            <Permission
                              intent={intent === 'auto' && !toolsReady ? 'chat' : intent}
                              disabled={pending}
                              onChange={(value) => {
                                setIntent(value)
                                setResume(undefined)
                              }}
                              available={toolsReady}
                            />
                          ) : undefined
                        }
                        modelUnavailable={unavailable}
                        context={{
                          enabled: preferences.contextEnabled,
                          single,
                          last:
                            lastContext?.afterTaskId === chat?.contextStartTaskId &&
                            lastContext?.afterRunId === chat?.contextStartRunId
                              ? lastContext
                              : undefined,
                          onSingle: (value) => inputs.onlyOnce(active, value),
                          onEnabled: (value) => {
                            inputs.onlyOnce(active, false)
                            void session.update({ contextEnabled: value })
                          },
                          onReset: () => {
                            setResume(undefined)
                            return runtime.resetContext(active)
                          },
                        }}
                        {...{ commands, empty, enterToSend }}
                        canSend={
                          canSend &&
                          (!coding ||
                            (toolsReady && !review.loading) ||
                            input.text.trimStart().startsWith('/'))
                        }
                        input={input.text}
                        isSubmitting={sending?.sessionId === active && sending.source !== 'retry'}
                        onChange={(text) => inputs.change(active, text)}
                        onSubmit={(command) => {
                          const options = session.options(single && !command.input.startsWith('/'))
                          if (
                            coding &&
                            binding &&
                            selected &&
                            !command.agent &&
                            !command.input.startsWith('/')
                          ) {
                            const prepared = inputs.prepare(active, command)
                            if (followUp) {
                              const { taskId, fromRunId, changeId } = followUp
                              void runtime.submit({
                                ...prepared,
                                options,
                                followUp: { taskId, fromRunId, changeId, modelId: selected.model.id },
                              })
                            } else {
                              void runtime
                                .submit({
                                  ...prepared,
                                  options: {
                                    ...options,
                                    mode: 'coding',
                                    intent,
                                    acceptance,
                                    bindingId: binding.bindingId,
                                    generation: binding.generation,
                                    modelId: selected.model.id,
                                  },
                                })
                                .then((ok) => {
                                  if (ok) setAcceptance((old) => (old === acceptance ? '' : old))
                                })
                            }
                            return
                          }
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
