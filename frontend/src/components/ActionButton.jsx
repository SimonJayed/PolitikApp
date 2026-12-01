import './ActionButton.css'

export default function ActionButton({ busy, busyLabel = 'Loading…', children, disabled, ...props }) {
  return (
    <button {...props} disabled={disabled || busy} aria-busy={busy || undefined}
      aria-label={busy ? busyLabel : props['aria-label']}>
      <span className="actionButtonContent" data-busy={busy || undefined}>
        <span className="actionButtonLabel" aria-hidden={busy || undefined}>{children}</span>
        {busy && <span className="actionButtonProgress" aria-hidden="true">
          <span className="actionButtonSpinner" />
          <span className="actionButtonProgressLabel">{busyLabel}</span>
        </span>}
      </span>
    </button>
  )
}
