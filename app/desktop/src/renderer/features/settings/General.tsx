import { DatabaseOutlined, LaptopOutlined, SendOutlined } from '@ant-design/icons'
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
      <section>
        <h2>消息发送</h2>
        <div className={styles.group}>
          <div className={styles.row}>
            <SendOutlined aria-hidden />
            <div>
              <strong>按 Enter 发送</strong>
              <small>
                {enterToSend ? (
                  <>
                    按 <kbd>Shift</kbd> + <kbd>Enter</kbd> 换行。
                  </>
                ) : (
                  <>
                    按 <kbd>Enter</kbd> 换行，点击发送按钮发送消息。
                  </>
                )}
              </small>
            </div>
            <Switch aria-label="按 Enter 发送" checked={enterToSend} onChange={onChange} />
          </div>
        </div>
      </section>
      <section>
        <h2>数据与存储</h2>
        <div className={styles.group}>
          <div className={styles.row}>
            <DatabaseOutlined aria-hidden />
            <div>
              <strong>聊天记录与草稿</strong>
              <span className={styles.status}>{persistent ? '本机持久化' : '临时会话'}</span>
              <small>
                {persistent
                  ? '输入、输出、事件和草稿各版本以明文保存在 history.sqlite，当前不会自动清理。'
                  : '退出应用后会清空本次会话与草稿，已有的本地数据库会保留。'}
              </small>
              <details>
                <summary>如何更改保存方式？</summary>
                <small>
                  启动应用前，将环境变量 <code>FABER_PERSIST_HISTORY</code> 设为 1 可在本机保存记录，设为 0
                  则使用临时会话。
                </small>
              </details>
            </div>
          </div>
          <div className={styles.row}>
            <LaptopOutlined aria-hidden />
            <div>
              <strong>本机偏好</strong>
              <small>发送偏好、外观及背景图片副本保存在本机，退出临时会话后仍会保留。</small>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
