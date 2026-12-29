import { Button } from 'antd'
import type { Suggestion } from '@faber/sdk'

export function Extensions({ commands, choose }: { commands: Suggestion[]; choose(name: string): void }) {
  return <section className="feature-page">
    <h1>扩展</h1>
    <p>使用内置创建工具生成可编辑的草稿。当前版本仅支持预览与修订。</p>
    {commands.filter(item => item.name === '/plugin create' || item.name === '/skill create').map(item =>
      <div key={item.name} className="feature-row">
        <div><strong>{item.description}</strong><small>{item.name}</small></div>
        <Button onClick={() => choose(item.name)}>开始创建</Button>
      </div>)}
  </section>
}
