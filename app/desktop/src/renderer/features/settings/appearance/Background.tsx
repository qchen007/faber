import { DeleteOutlined, PictureOutlined } from '@ant-design/icons'
import type { Appearance } from '@faber/sdk'
import { Button, ColorPicker, Segmented, Slider } from 'antd'
import type { SettingsController } from '../../../state/use-settings'
import styles from './Appearance.module.css'

type BackgroundValue = Appearance['background']

export function Background({ settings }: { settings: SettingsController }) {
  const value = settings.value.appearance.background
  function change(patch: Partial<BackgroundValue>) {
    settings.changeAppearance({ background: { ...value, ...patch } })
  }
  const image = value.type === 'image'
  const color = value.type === 'color'

  return (
    <section>
      <div className={styles.row}>
        <h2>背景</h2>
        <Segmented<BackgroundValue['type']>
          className={styles.types}
          aria-label="背景类型"
          value={value.type}
          options={[
            { label: '跟随主题', value: 'theme' },
            { label: '纯色', value: 'color' },
            { label: '图片', value: 'image' },
          ]}
          onChange={(type) => change({ type })}
        />
      </div>
      {(image || color) && (
        <div className={styles.background}>
          <div className={styles.wallpaper} aria-label="背景预览" role="img" />
          <div className={styles.effects}>
            {color && (
              <div className={styles.row}>
                <strong>背景颜色</strong>
                <ColorPicker
                  value={value.color}
                  disabledAlpha
                  format="hex"
                  onChange={(c) => change({ color: c.toHexString() })}
                >
                  <Button aria-label="选择背景颜色">
                    <i className={styles.chip} style={{ background: value.color }} />
                    {value.color.toUpperCase()}
                  </Button>
                </ColorPicker>
              </div>
            )}
            {image && (
              <>
                <div className={styles.imageActions}>
                  <Button icon={<PictureOutlined />} onClick={settings.selectImage}>
                    {value.imageId ? '更换图片' : '选择图片'}
                  </Button>
                  {value.imageId && (
                    <Button
                      aria-label="移除背景图片"
                      icon={<DeleteOutlined />}
                      onClick={settings.removeImage}
                    />
                  )}
                </div>
                {!value.imageId && <small>支持 PNG 和 JPEG，最大 12 MB。应用会保存一份本地副本。</small>}
                {value.imageId && (
                  <>
                    <div className={styles.slider}>
                      模糊度{' '}
                      <Slider
                        ariaLabelForHandle="模糊度"
                        min={0}
                        max={40}
                        value={value.blur}
                        onChange={(blur) => change({ blur })}
                      />
                      <span>{value.blur} px</span>
                    </div>
                    <div className={styles.slider}>
                      遮罩强度{' '}
                      <Slider
                        ariaLabelForHandle="遮罩强度"
                        min={0}
                        max={100}
                        value={value.overlay}
                        onChange={(overlay) => change({ overlay })}
                      />
                      <span>{value.overlay}%</span>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
