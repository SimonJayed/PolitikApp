export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.DEV ? 'http://localhost:8080' : '')).replace(/\/$/, '')

const messages = {
  network: 'Unable to connect to the server. Please check your connection and try again.',
  timeout: 'The server took too long to respond. Please try again.',
  unavailable: 'PolitikApp is temporarily unavailable. Please try again in a moment.',
  server: 'PolitikApp could not complete the request. Please try again.',
  response: 'PolitikApp could not verify the response. Please try again.',
  invalid: 'Check the information you entered and try again.',
  session: 'Your session has expired. Sign in again in another tab, then retry here.',
  permission: 'Your account does not have permission to complete this action.',
  missing: 'This record is no longer available. Refresh the list and try again.',
  conflict: 'This action conflicts with an existing record. Review the record before trying again.',
  limited: 'Too many requests. Wait a moment and try again.',
}

class RequestError extends Error {
  constructor(kind, { status, body } = {}) {
    super(messages[kind])
    this.name = 'RequestError'
    this.kind = kind
    this.status = status
    if (kind === 'conflict' && body?.code === 'POLITICIAN_DUPLICATE_REVIEW_REQUIRED'
        && Array.isArray(body.matches) && typeof body.confirmation === 'string') {
      this.duplicate = { matches: body.matches, confirmation: body.confirmation }
    }
    if (kind === 'invalid' && typeof body?.message === 'string') {
      this.fields = Object.fromEntries(body.message.split('; ').flatMap(entry => {
        const field = /^([A-Za-z][\w]*): (.+)$/.exec(entry)
        if (!field) return []
        const [, name, hint] = field
        return [[name, hint === 'must not be blank' ? 'required'
          : /^size must be between \d+ and \d+$/.test(hint) ? 'size' : 'invalid']]
      }))
    }
  }
}

const kindsByStatus = {
  400: 'invalid', 401: 'session', 403: 'permission', 404: 'missing', 408: 'timeout',
  409: 'conflict', 422: 'invalid', 429: 'limited', 502: 'unavailable', 503: 'unavailable', 504: 'timeout',
}

export function requestErrorMessage(error, fallback = messages.server) {
  if (error instanceof RequestError) return error.message
  if (error?.name === 'TimeoutError') return messages.timeout
  if (error instanceof TypeError) return messages.network
  return fallback
}

export function isUnconfirmed(error) {
  return ['network', 'timeout', 'unavailable', 'server', 'response'].includes(error?.kind)
}

export async function readApiResponse(response) {
  if (response.ok && response.status === 204) return {}
  const contentType = response.headers?.get?.('content-type') || ''
  if (response.ok && contentType && !contentType.toLowerCase().includes('json')) {
    throw new RequestError('response', { status: response.status })
  }
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    throw new RequestError(kindsByStatus[response.status] ?? 'server', { status: response.status, body })
  }
  if (body === null) throw new RequestError('response', { status: response.status })
  return body
}

export async function requestApi(url, { signal, timeout = 15_000, ...options } = {}) {
  const controller = new AbortController()
  const cancel = () => controller.abort(signal.reason)
  if (signal?.aborted) cancel()
  else signal?.addEventListener('abort', cancel, { once: true })
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeout)
  try {
    const response = await fetch(url, { ...options, signal: controller.signal })
    return await readApiResponse(response)
  } catch (error) {
    if (signal?.aborted) throw signal.reason
    const failure = timedOut ? new RequestError('timeout')
      : error instanceof RequestError ? error
        : new RequestError(error instanceof TypeError ? 'network' : 'response')
    if (isUnconfirmed(failure)) {
      // URLs, headers, response bodies, and request payloads can carry private values.
      console.warn('PolitikApp API request did not complete', {
        method: options.method || 'GET', kind: failure.kind, status: failure.status,
      })
    }
    throw failure
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', cancel)
  }
}
