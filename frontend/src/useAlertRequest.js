import { useCallback, useEffect, useState } from 'react'
import { requestAlertApi } from './alertApi.js'

export function useAlertRequest(path, requestKey = path) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)

  useEffect(() => {
    if (requestKey == null) return

    const controller = new AbortController()
    requestAlertApi(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ attempt, path, requestKey, data }) },
      (error) => { if (!controller.signal.aborted) setResult({ attempt, path, requestKey, error }) },
    )
    return () => controller.abort()
  }, [attempt, path, requestKey])

  const current = result?.path === path && result.attempt === attempt && result.requestKey === requestKey ? result : null
  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  return { ...current, pending: !current, retry }
}
