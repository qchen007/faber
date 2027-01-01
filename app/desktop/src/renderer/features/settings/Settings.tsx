import { ArrowLeftOutlined, ControlOutlined, RobotOutlined, SkinOutlined } from '@ant-design/icons'
import { Alert, Button } from 'antd'
import { type KeyboardEvent, useEffect, useRef } from 'react'
import type { ModelController } from '../../state/use-models'
import type { SettingsController } from '../../state/use-settings'
import { Appearance } from './appearance/Appearance'
import { General } from './General'
import { Models } from './models/Models'
import styles from './Settings.module.css'

const sections = [
  { id: 'general', name: '通用', icon: ControlOutlined },
  { id: 'appearance', name: '外观', icon: SkinOutlined },
  { id: 'models', name: '模型', icon: RobotOutlined },
] as const
export type SettingsSection = (typeof sections)[number]['id']

interface MenuProps {
  section: SettingsSection
  busy: boolean
  onNavigate(section: SettingsSection): void
  onBack(): void
}

export function SettingsMenu({ section, busy, onNavigate, onBack }: MenuProps) {
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (busy) return
    const count = sections.length
    const next = {
      ArrowUp: (index + count - 1) % count,
      ArrowDown: (index + 1) % count,
      Home: 0,
      End: count - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const item = sections[next]
    if (item) {
      onNavigate(item.id)
      document.getElementById(`settings-${item.id}`)?.focus()
    }
  }

  return (
    <div className={styles.menu}>
      <button type="button" className={`plain ${styles.back}`} onClick={onBack}>
        <ArrowLeftOutlined aria-hidden />
        返回
      </button>
      <h2>设置</h2>
      <div role="tablist" aria-label="设置" aria-orientation="vertical">
        {sections.map(({ id, name, icon: Icon }, index) => (
          <button
            key={id}
            id={`settings-${id}`}
            type="button"
            className="plain"
            role="tab"
            aria-selected={section === id}
            aria-controls="settings-panel"
            tabIndex={section === id ? 0 : -1}
            disabled={busy && section !== id}
            onClick={() => onNavigate(id)}
            onKeyDown={(event) => move(event, index)}
          >
            <Icon aria-hidden />
            {name}
          </button>
        ))}
      </div>
    </div>
  )
}

interface Props {
  persistent: boolean
  settings: SettingsController
  models: ModelController
  section: SettingsSection
}

export function Settings({ persistent, settings, models, section }: Props) {
  const { value, setEnterToSend, error, warning, retry } = settings
  const sectionRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (error) sectionRef.current?.scrollTo({ top: 0 })
  }, [error])
  return (
    <section
      key={section}
      className={styles.scroll}
      ref={sectionRef}
      role="tabpanel"
      id="settings-panel"
      aria-labelledby={`settings-${section}`}
    >
      <div className={styles.content}>
        <h1>{sections.find((item) => item.id === section)?.name}</h1>
        {(error || warning) && (
          <Alert
            role="alert"
            type={error ? 'error' : 'warning'}
            showIcon
            title={error || warning}
            action={
              error && (
                <Button size="small" onClick={retry}>
                  重试
                </Button>
              )
            }
          />
        )}
        {section === 'general' && (
          <General
            persistent={persistent}
            enterToSend={value.enterToSend}
            onChange={setEnterToSend}
            retain={!!value.persistHistory}
            onRetain={settings.setPersistHistory}
          />
        )}
        {section === 'appearance' && <Appearance settings={settings} />}
        {section === 'models' && <Models controller={models} />}
      </div>
    </section>
  )
}
