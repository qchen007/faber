import { Alert, Button, Tabs } from 'antd'
import { useEffect, useRef } from 'react'
import page from '../../shared/Page.module.css'
import type { ModelController } from '../../state/use-models'
import type { SettingsController } from '../../state/use-settings'
import { Appearance } from './appearance/Appearance'
import { General } from './General'
import { Models } from './models/Models'

type Section = 'general' | 'appearance' | 'models'
interface Props {
  persistent: boolean
  settings: SettingsController
  models: ModelController
  section: Section
  onNavigate(section: Section): void
}

export function Settings({ persistent, settings, models, section, onNavigate }: Props) {
  const { value, setEnterToSend, error, warning, retry, busy } = settings
  const sectionRef = useRef<HTMLElement>(null)
  useEffect(() => {
    if (error) sectionRef.current?.scrollTo({ top: 0 })
  }, [error])
  return (
    <section className={page.page} ref={sectionRef}>
      <h1>设置</h1>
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
      <Tabs
        activeKey={section}
        onChange={(key) => onNavigate(key === 'appearance' || key === 'models' ? key : 'general')}
        items={[
          {
            key: 'general',
            label: '通用',
            disabled: busy,
            children: (
              <General persistent={persistent} enterToSend={value.enterToSend} onChange={setEnterToSend} />
            ),
          },
          { key: 'appearance', label: '外观', children: <Appearance settings={settings} /> },
          { key: 'models', label: '模型', disabled: busy, children: <Models controller={models} /> },
        ]}
      />
    </section>
  )
}
