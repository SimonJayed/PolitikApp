import { useEffect, useState } from 'react'
import { API_BASE_URL, requestApi, requestErrorMessage } from '../api/client'

export function useBudgetBreakdown(politicianId, cardTotal) {
  const [request, setRequest] = useState(null)
  const [result, setResult] = useState(null)
  const isOpen = Boolean(request && request.politicianId === politicianId)
  const open = () => setRequest({ politicianId, cardTotal })
  const retry = () => setRequest({ politicianId, cardTotal, retry: true })

  useEffect(() => {
    if (!isOpen) return undefined
    const controller = new AbortController()
    requestApi(`${API_BASE_URL}/api/politicians/${encodeURIComponent(politicianId)}/budget-breakdown`, { signal: controller.signal })
      .then(data => {
        if (!Array.isArray(data.allocations) || data.recordCount !== data.allocations.length
          || typeof data.exactTotal !== 'string') {
          throw new Error('Budget breakdown is currently unavailable.')
        }
        if (!controller.signal.aborted) setResult({ request, data })
      })
      .catch(error => {
        if (!controller.signal.aborted) setResult({ request, error: requestErrorMessage(error, 'Budget breakdown is currently unavailable. Please try again.') })
      })
    return () => controller.abort()
  }, [politicianId, isOpen, request])

  const current = isOpen && result?.request === request ? result : null
  const freshTotal = result && result.request.politicianId === politicianId && result.request.cardTotal === cardTotal
    ? result.data?.exactTotal : undefined
  return {
    isOpen, open, close: () => setRequest(null), retry, loading: isOpen && !current,
    exactTotal: current?.data?.exactTotal ?? freshTotal ?? cardTotal, data: current?.data,
    error: current?.error ?? (!current && request?.retry && result?.request.politicianId === politicianId ? result.error : null),
  }
}
