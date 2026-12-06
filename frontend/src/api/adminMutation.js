import { isUnconfirmed, requestApi, requestErrorMessage } from './client'

const inMemoryKeys = new Map()

export function mutationErrorMessage(error, fallback) {
  const message = requestErrorMessage(error, fallback)
  return isUnconfirmed(error) ? `${message} Retry this submission to confirm whether it was saved.` : message
}

// Keep only the hash of the operation and its key after an interrupted response.
// Clear the key after confirmation so a later deliberate submission is a new operation.
export async function requestAdminMutation(url, options) {
  const bytes = new TextEncoder().encode(JSON.stringify([options.method, url, options.body]))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  const fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
  const storageKey = `politikapp-admin-request:${fingerprint}`
  let key
  try {
    key = sessionStorage.getItem(storageKey) || crypto.randomUUID()
    sessionStorage.setItem(storageKey, key)
  } catch {
    key = inMemoryKeys.get(storageKey) || key || crypto.randomUUID()
    inMemoryKeys.set(storageKey, key)
  }
  const result = await requestApi(url, {
    timeout: 30_000, ...options, headers: { ...options.headers, 'Idempotency-Key': key },
  })
  inMemoryKeys.delete(storageKey)
  try {
    sessionStorage.removeItem(storageKey)
  } catch {
    // The in-memory key is sufficient when this browser blocks storage.
  }
  return result
}
