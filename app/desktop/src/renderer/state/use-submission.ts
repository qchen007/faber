import { App } from 'antd'
import { useRef, useState } from 'react'
import { client, explain } from './client'
import { dispatch, type Request, type Submission } from './submission'

type State = { status: 'idle' } | { status: 'submitting' | 'uncertain' | 'reconciling'; request: Request }

export function useSubmission(onAccepted: (request: Submission) => void, refresh: () => Promise<void>) {
  const { message } = App.useApp()
  const [state, setState] = useState<State>({ status: 'idle' })
  const inFlight = useRef(false)
  const uncertain = state.status === 'uncertain' || state.status === 'reconciling' ? state.request : undefined

  async function run(request: Request, reconciling: boolean) {
    if (inFlight.current) return false
    inFlight.current = true
    setState({ status: reconciling ? 'reconciling' : 'submitting', request })
    try {
      const result = await dispatch(client, request)
      if (result.status === 'uncertain') {
        setState(result)
        return false
      }
      if (result.status === 'failed') {
        setState(reconciling ? { status: 'uncertain', request } : { status: 'idle' })
        void message.error(explain(result.cause))
        return false
      }
      onAccepted(request)
      await refresh()
      setState({ status: 'idle' })
      return true
    } finally {
      inFlight.current = false
    }
  }

  return {
    uncertain,
    pending: state.status === 'submitting' || state.status === 'reconciling',
    submitting: state.status === 'submitting' ? state.request : undefined,
    submit: (data: Submission) =>
      state.status === 'idle'
        ? run({ ...data, requestId: crypto.randomUUID() }, false)
        : Promise.resolve(false),
    reconcile: () => state.status === 'uncertain' && run(state.request, true),
  }
}
