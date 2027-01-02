import { DatabaseOutlined, LaptopOutlined, SendOutlined } from '@ant-design/icons'
import { Switch } from 'antd'
import styles from './Settings.module.css'

interface Props {
  enterToSend: boolean
  onChange(send: boolean): void
}

export function General({ enterToSend, onChange }: Props) {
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
              <strong>会话与草稿</strong>
              <small>
                对话、草稿和执行记录保存在本机。输入、最终回复和草稿以明文保存，文件片段和检查日志使用系统密钥加密。
              </small>
            </div>
          </div>
          <div className={styles.row}>
            <LaptopOutlined aria-hidden />
            <div>
              <strong>本机偏好</strong>
              <small>项目名称、绑定目录路径和身份、发送偏好、外观及背景图片副本保存在本机。</small>
            </div>
          </div>
        </div>
      </section>
    </>
  )
}
