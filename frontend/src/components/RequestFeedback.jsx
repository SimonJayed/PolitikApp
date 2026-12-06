import ActionButton from './ActionButton'

export default function RequestFeedback({ message, onRetry, retryLabel = 'Retry', busy, className = '', messageRef }) {
  if (!message) return null
  return <div className={className}>
    <p role="alert" tabIndex={messageRef ? -1 : undefined} ref={messageRef}>{message}</p>
    {onRetry && <ActionButton type="button" onClick={onRetry} busy={busy} busyLabel="Retrying…">{retryLabel}</ActionButton>}
  </div>
}
