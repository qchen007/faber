import { dialog } from 'electron'
import type { Challenge, Consent } from '@faber/actions'

// Only a private utility-process message can request this dialog.
export async function decideOperation(c: Challenge): Promise<Consent> {
  const buttons = ['拒绝', '仅允许一次']
  if (c.remember) buttons.push('本次运行内允许相同范围')
  const { response } = await dialog.showMessageBox({
    type: 'question',
    title: 'Faber · 操作审批',
    message: c.title,
    detail: c.detail,
    buttons,
    cancelId: 0,
    defaultId: 0,
    noLink: true,
  })
  return {
    approvalId: c.approvalId,
    nonce: c.nonce,
    digest: c.digest,
    choice: Date.now() >= c.expiresAt ? 'deny' : response === 1 ? 'once' : response === 2 ? 'scope' : 'deny',
  }
}
