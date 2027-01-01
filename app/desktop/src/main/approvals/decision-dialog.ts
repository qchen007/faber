import { dialog } from 'electron'
import type { Challenge, Consent } from '@faber/actions'

// Only a private utility-process message can request this dialog.
export async function decideOperation(c: Challenge): Promise<Consent> {
  const chunks = c.detail.match(/[\s\S]{1,1800}/gu) ?? ['']
  let page = 0
  let response = 0
  while (Date.now() < c.expiresAt) {
    const buttons = ['拒绝', chunks.length > 1 ? '允许完整操作一次' : '仅允许一次']
    if (c.remember) buttons.push('本次运行内允许相同范围')
    const next = page + 1 < chunks.length ? buttons.push('下一段') - 1 : -1
    const prev = page > 0 ? buttons.push('上一段') - 1 : -1
    const result = await dialog.showMessageBox({
      type: 'question',
      title: 'Faber · 操作审批',
      message: c.title + (chunks.length > 1 ? ' · 预览 ' + (page + 1) + '/' + chunks.length : ''),
      detail: chunks[page]!,
      buttons,
      cancelId: 0,
      defaultId: 0,
      noLink: true,
    })
    if (next >= 0 && result.response === next) page++
    else if (prev >= 0 && result.response === prev) page--
    else {
      response = result.response
      break
    }
  }
  return {
    approvalId: c.approvalId,
    nonce: c.nonce,
    digest: c.digest,
    choice: Date.now() >= c.expiresAt ? 'deny' : response === 1 ? 'once' : response === 2 ? 'scope' : 'deny',
  }
}
