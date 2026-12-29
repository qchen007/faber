import { UndoOutlined } from '@ant-design/icons'
import { App, Button, Select } from 'antd'
import type { SettingsController } from '../../../state/use-settings'
import styles from './Appearance.module.css'
import { Background } from './Background'
import { ThemePicker } from './ThemePicker'
import { Typography } from './Typography'

const zoomLevels = Array.from({ length: 15 }, (_, index) => {
  const value = 80 + index * 5
  return { label: `${value}%`, value }
})

export function Appearance({ settings }: { settings: SettingsController }) {
  const {
    value: { appearance },
    busy,
    changeAppearance,
  } = settings
  const { modal } = App.useApp()
  return (
    <div className={styles.appearance} inert={busy}>
      <ThemePicker appearance={appearance} onChange={changeAppearance} />
      <Background settings={settings} />
      <Typography value={appearance.typography} onChange={(typography) => changeAppearance({ typography })} />
      <section className={styles.row}>
        <div>
          <strong>界面缩放</strong>
          <small>按 Ctrl / ⌘ + 0 恢复至 100%</small>
        </div>
        <Select
          aria-label="界面缩放"
          virtual={false}
          value={appearance.zoom}
          options={zoomLevels}
          onChange={(zoom) => changeAppearance({ zoom })}
        />
      </section>
      <div className={styles.actions}>
        <Button
          icon={<UndoOutlined />}
          aria-label="恢复默认外观"
          onClick={() =>
            modal.confirm({
              title: '恢复默认外观？',
              content: '将重置主题、强调色、背景、字体与缩放，并移除背景图片副本。通用设置不受影响。',
              okText: '恢复默认',
              cancelText: '取消',
              onOk: settings.reset,
            })
          }
        >
          恢复默认外观
        </Button>
      </div>
    </div>
  )
}
