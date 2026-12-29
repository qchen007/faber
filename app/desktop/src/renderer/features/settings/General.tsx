import { Switch } from 'antd'
import styles from './Settings.module.css'

interface Props {
  persistent: boolean
  enterToSend: boolean
  onChange(send: boolean): void
}

export function General({ persistent, enterToSend, onChange }: Props) {
  return (
    <>
      <div className={styles.row}>
        <div>
          <strong>按 Enter 发送</strong>
          <small>开启时按 Shift + Enter 换行。关闭后可点击发送按钮。</small>
        </div>
        <Switch aria-label="按 Enter 发送" checked={enterToSend} onChange={onChange} />
      </div>
      <div className={styles.row}>
        <div>
          <strong>数据保留 · {persistent ? '本机持久化' : '临时会话'}</strong>
          <small>
            {persistent
              ? '输入、输出、事件和草稿各版本以明文保存在 history.sqlite，当前不会自动清理。'
              : '关闭应用后，本次运行的会话与草稿将清空。已有本地数据库不会被删除。'}
          </small>
          <small>启动时由环境变量 FABER_PERSIST_HISTORY 决定。1 为持久化，0 为临时会话。</small>
        </div>
      </div>
      <p className={styles.note}>发送偏好、外观及背景图片副本保存在本机，不随临时会话清空。</p>
    </>
  )
}
