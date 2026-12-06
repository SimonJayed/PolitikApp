import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

const openDialogs = []
let restoreBackground

function BaseModal({
  children,
  isDismissDisabled = false,
  isOpen,
  modalClassName = '',
  onClose,
  title,
  wide = false,
}) {
  const modalRef = useRef(null)
  const closeRef = useRef(onClose)
  const dismissDisabledRef = useRef(isDismissDisabled)

  useEffect(() => { closeRef.current = onClose }, [onClose])
  useEffect(() => { dismissDisabledRef.current = isDismissDisabled }, [isDismissDisabled])

  useEffect(() => {
    if (!isOpen) return undefined
    const panel = modalRef.current
    const backdrop = panel.parentElement
    const opener = document.activeElement
    const underlay = openDialogs.at(-1)
    if (underlay) underlay.inert = true
    else {
      const root = document.getElementById('root')
      const previousInert = root?.inert
      const previousOverflow = document.body.style.overflow
      if (root && !root.contains(panel)) root.inert = true
      document.body.style.overflow = 'hidden'
      restoreBackground = () => {
        if (root) root.inert = previousInert
        document.body.style.overflow = previousOverflow
      }
    }
    openDialogs.push(backdrop)

    function handleKey(event) {
      if (openDialogs.at(-1) !== backdrop) return
      if (event.key === 'Escape' && !dismissDisabledRef.current) {
        event.preventDefault()
        closeRef.current?.()
      }
      if (event.key !== 'Tab') return
      const controls = [...panel.querySelectorAll(
        'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]',
      )].filter(node => node.getClientRects().length > 0)
      const first = controls[0]
      const last = controls.at(-1)
      if (!first || !panel.contains(document.activeElement)
          || (event.shiftKey && (document.activeElement === first || document.activeElement === panel))
          || (!event.shiftKey && document.activeElement === last)) {
        event.preventDefault()
        if (!first) panel.focus()
        else if (event.shiftKey) last.focus()
        else first.focus()
      }
    }

    window.addEventListener('keydown', handleKey)
    const focusTimer = setTimeout(() => { if (openDialogs.at(-1) === backdrop) panel.focus() }, 0)

    return () => {
      window.removeEventListener('keydown', handleKey)
      clearTimeout(focusTimer)
      const wasTop = openDialogs.at(-1) === backdrop
      openDialogs.splice(openDialogs.indexOf(backdrop), 1)
      const remaining = openDialogs.at(-1)
      if (!remaining) {
        restoreBackground?.()
        restoreBackground = undefined
      } else if (wasTop) {
        remaining.inert = false
      }
      if (wasTop) {
        const focusTarget = opener?.isConnected && !opener.closest('[inert]')
          ? opener : remaining?.querySelector('[role="dialog"]')
        focusTarget?.focus({ preventScroll: true })
      }
    }
  }, [isOpen])

  if (!isOpen) return null

  const dialog = (
    <div
      className="comparisonModalBackdrop sharedModalBackdrop"
      onClick={() => {
        if (!isDismissDisabled) onClose?.()
      }}
    >
      <section
        aria-label={title || 'Modal'}
        aria-modal="true"
        data-wide={wide || undefined}
        className={`comparisonModal sharedModal ${modalClassName}`.trim()}
        onClick={(event) => event.stopPropagation()}
        ref={modalRef}
        role="dialog"
        tabIndex={-1}
      >
        <header className="sharedModalHeader">
          <h2>{title}</h2>
          <button type="button" onClick={onClose} disabled={isDismissDisabled}>Close</button>
        </header>
        <div className="sharedModalBody">{children}</div>
      </section>
    </div>
  )
  return typeof document === 'undefined' ? dialog : createPortal(dialog, document.body)
}

export default BaseModal
