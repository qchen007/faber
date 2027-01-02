import { BulbOutlined, DatabaseOutlined, LaptopOutlined, SendOutlined } from '@ant-design/icons'
import { Switch } from 'antd'
import styles from './Settings.module.css'

interface Props {
  enterToSend: boolean
  showReasoning: boolean
  onChange(send: boolean): void
  onShowReasoning(show: boolean): void
}

export function General({ enterToSend, showReasoning, onChange, onShowReasoning }: Props) {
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
          <div className={styles.row}>
            <BulbOutlined aria-hidden />
            <div>
              <strong>显示深度思考内容</strong>
              <small>
                {showReasoning
                  ? '执行时间线可展开查看模型的完整推理正文。'
                  : '执行时间线不显示深度思考内容及标识，推理正文仍保存在本机执行记录中。'}
              </small>
            </div>
            <Switch aria-label="显示深度思考内容" checked={showReasoning} onChange={onShowReasoning} />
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
