import { CheckCircleFilled, CheckOutlined, DownOutlined } from '@ant-design/icons'
import type { Appearance } from '@faber/sdk'
import { Button, ColorPicker } from 'antd'
import { presets, themeIds } from '../../../shared/presets'
import styles from './Appearance.module.css'

const modes = [
  { id: 'system', name: '跟随系统' },
  { id: 'light', name: '浅色' },
  { id: 'dark', name: '深色' },
] as const

const accents = [
  ['紫色', '#6557d7'],
  ['蓝色', '#2573da'],
  ['青色', '#008897'],
  ['绿色', '#15805d'],
  ['橙色', '#ca661a'],
  ['红色', '#d3404c'],
  ['粉色', '#c53683'],
] as const

interface Props {
  appearance: Appearance
  onChange(patch: Partial<Appearance>): void
}

export function ThemePicker({ appearance, onChange }: Props) {
  const { colorMode, theme, accentColor } = appearance
  const preset = presets[theme]
  return (
    <section>
      <h2>颜色模式</h2>
      <div className={styles.modes}>
        {modes.map((mode) => (
          <button
            type="button"
            className={`plain ${styles.mode}`}
            key={mode.id}
            aria-label={mode.name}
            aria-pressed={colorMode === mode.id}
            onClick={() => onChange({ colorMode: mode.id })}
          >
            <span className={styles.screen} data-preview={mode.id} aria-hidden="true">
              <span className={styles.miniSide}>
                <i />
                <i />
                <i />
              </span>
              <span className={styles.miniChat}>
                <i />
                <i />
                <i />
              </span>
            </span>
            <span>
              {mode.name}
              {colorMode === mode.id && <CheckCircleFilled />}
            </span>
          </button>
        ))}
      </div>

      <h2>主题</h2>
      <div className={styles.themes}>
        {themeIds.map((id) => (
          <button
            type="button"
            key={id}
            className={`plain ${styles.theme}`}
            aria-pressed={theme === id}
            onClick={() => onChange({ theme: id })}
          >
            <span
              aria-hidden="true"
              className={styles.swatch}
              style={{ color: `light-dark(${presets[id].light}, ${presets[id].dark})` }}
            />
            {presets[id].name}
          </button>
        ))}
      </div>
      <div className={styles.row}>
        <strong>强调色</strong>
        <div className={styles.accents}>
          {accents.map(([label, color]) => (
            <button
              key={color}
              type="button"
              aria-label={label}
              aria-pressed={color === accentColor}
              className={`plain ${styles.dot}`}
              style={{ backgroundColor: color }}
              onClick={() => onChange({ accentColor: color })}
            >
              {color === accentColor && <CheckOutlined />}
            </button>
          ))}
          <ColorPicker
            value={accentColor ?? preset.light}
            disabledAlpha
            format="hex"
            onChange={(color) => onChange({ accentColor: color.toHexString() })}
          >
            <Button size="small" aria-label="自定义强调色">
              {accentColor && <i className={styles.chip} style={{ background: accentColor }} />}
              自定义 <DownOutlined />
            </Button>
          </ColorPicker>
          <Button
            size="small"
            type="text"
            disabled={!accentColor}
            onClick={() => onChange({ accentColor: null })}
          >
            跟随主题
          </Button>
        </div>
      </div>
    </section>
  )
}
