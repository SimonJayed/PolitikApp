import ActionButton from './ActionButton'
import BaseModal from './BaseModal'

function ConfirmActionModal({
  cancelLabel = 'Cancel',
  confirmLabel = 'Confirm',
  description,
  isOpen,
  isSubmitting = false,
  onCancel,
  onConfirm,
  severity = 'warning',
  title,
  detailsLabel = '',
  detailsPlaceholder = '',
  detailsValue = '',
  onDetailsChange,
}) {
  const isDanger = severity === 'danger'
  return (
    <BaseModal isDismissDisabled={isSubmitting} isOpen={isOpen} modalClassName="appealModalCompact" onClose={onCancel} title={title}>
      <div className="comparisonModalBody">
        <div className="confirmModalBody">
          <p className="ty-body">{description}</p>
          {onDetailsChange ? (
            <label className="confirmModalDetailField">
              <span className="ty-label">{detailsLabel || 'Details'}</span>
              <textarea
                disabled={isSubmitting}
                placeholder={detailsPlaceholder || 'Add details'}
                rows={3}
                value={detailsValue}
                onChange={(event) => onDetailsChange(event.target.value)}
              />
            </label>
          ) : null}
          <div className="confirmModalActions">
            <button disabled={isSubmitting} onClick={onCancel} type="button">
              {cancelLabel}
            </button>
            <ActionButton busy={isSubmitting} busyLabel="Processing"
              className={isDanger ? 'dangerButton' : ''}
              disabled={isSubmitting}
              onClick={onConfirm}
              type="submit"
            >
              {confirmLabel}
            </ActionButton>
          </div>
        </div>
      </div>
    </BaseModal>
  )
}

export default ConfirmActionModal
