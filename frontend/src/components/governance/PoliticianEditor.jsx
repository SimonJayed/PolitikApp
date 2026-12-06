import { useEffect, useId, useRef, useState } from 'react'
import ActionButton from '../ActionButton'
import BaseModal from '../BaseModal'
import { API_BASE_URL, isUnconfirmed, requestApi, requestErrorMessage } from '../../api/client'
import { requestAdminMutation } from '../../api/adminMutation'
import RequestFeedback from '../RequestFeedback'
import { profilePath } from '../../config/appRoutes'
import { AFFILIATION_CLASSIFICATIONS } from '../../features/politicianAffiliation'
import PoliticianDuplicateMatches, { PoliticianMatchDetails } from './PoliticianDuplicateMatches'
import './PoliticianEditor.css'

const PROFILE_FIELDS = [
  { name: 'fullName', label: 'Full name', maxLength: 150, wide: true, help: 'Use the name shown in official records.' },
  { name: 'position', label: 'Government position', maxLength: 100, placeholder: 'e.g. Senator' },
  { name: 'jurisdiction', label: 'Jurisdiction', maxLength: 100, placeholder: 'e.g. National or Cebu City' },
  { name: 'partyAffiliation', label: 'Party affiliation', maxLength: 100, wide: true,
    help: 'Use a party name, Independent, Non-affiliated, or Non-partisan. Leave blank if unconfirmed.' },
  { name: 'profileImageUrl', label: 'Profile image URL', type: 'url', maxLength: 2048, wide: true,
    help: 'Paste the full URL of a publicly accessible image.' },
  { name: 'biography', label: 'Biography', maxLength: 10000, wide: true,
    help: 'Summarize the politician’s public service using verified information.' },
]

const TERM_FIELDS = [
  { name: 'termStart', label: 'Term start', type: 'date', help: 'Select the date the term began.' },
  { name: 'termEnd', label: 'Term end', type: 'date', help: 'Select the date the term ends.' },
]

const REQUIRED_ERRORS = {
  fullName: 'Enter the politician’s full name.',
  position: 'Enter the government position.',
  jurisdiction: 'Enter the jurisdiction.',
  termStart: 'Enter the term start date.',
  termEnd: 'Enter the term end date.',
}

const lengthError = maxLength => `Use ${maxLength.toLocaleString('en-PH')} characters or fewer.`

function validateProfile(fields, draft, form, originalImageUrl) {
  const errors = {}
  for (const { name, type, maxLength, required } of fields) {
    const value = draft[name]
    const input = form.elements.namedItem(name)
    if (type === 'date' && (input.validity.badInput || (value && !/^\d{4}-\d{2}-\d{2}$/.test(value)))) {
      errors[name] = name === 'termStart' ? 'Enter a valid term start date.' : 'Enter a valid term end date.'
    } else if (required && !value.trim()) {
      errors[name] = REQUIRED_ERRORS[name]
    } else if (maxLength && value.length > maxLength) {
      errors[name] = lengthError(maxLength)
    } else if (name === 'profileImageUrl' && value !== originalImageUrl && input.validity.typeMismatch) {
      errors[name] = 'Enter a complete image URL, including https://.'
    }
  }
  if (!errors.termStart && !errors.termEnd && draft.termStart && draft.termEnd
    && form.elements.termEnd.valueAsNumber < form.elements.termStart.valueAsNumber) {
    errors.termEnd = 'Enter an end date on or after the start date.'
  }
  return errors
}

function backendFieldErrors(failure, fields) {
  const errors = {}
  for (const { name, label, maxLength } of fields) {
    const violation = failure.fields?.[name]
    if (!violation) continue
    if (REQUIRED_ERRORS[name] && violation === 'required') errors[name] = REQUIRED_ERRORS[name]
    else if (maxLength && violation === 'size') errors[name] = lengthError(maxLength)
    else errors[name] = `Check the ${label.toLowerCase()} and try again.`
  }
  return errors
}

export default function PoliticianEditor({ politician, token, onSaved, onClose }) {
  const isEditing = Boolean(politician)
  const fields = (isEditing ? PROFILE_FIELDS : [...PROFILE_FIELDS, ...TERM_FIELDS]).map(field => ({
    ...field,
    required: field.name === 'fullName' || field.type === 'date'
      || (['position', 'jurisdiction'].includes(field.name) && politician?.profileOrigin !== 'CONGRESS_DATASET'),
  }))
  const [draft, setDraft] = useState(() => Object.fromEntries(fields.map(({ name }) => [name, politician?.[name] ?? ''])))
  const [busy, setBusy] = useState(false)
  const [errors, setErrors] = useState({})
  const [saveError, setSaveError] = useState('')
  const [retrySubmission, setRetrySubmission] = useState(null)
  const [preview, setPreview] = useState(null)
  const [lookupAttempt, setLookupAttempt] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [review, setReview] = useState(null)
  const [reviewAttempt, setReviewAttempt] = useState(0)
  const pending = useRef(false)
  const formRef = useRef(null)
  const saveErrorRef = useRef(null)
  const focusTarget = useRef('')
  const panelRef = useRef(null)
  const id = useId()
  const affiliationListId = `${id}-affiliations`
  const identityChanged = !isEditing || ['fullName', 'position', 'jurisdiction']
    .some(field => draft[field].trim() !== (politician[field] ?? '').trim())
  const lookupKey = identityChanged && /[\p{L}\p{N}]/u.test(draft.fullName) ? JSON.stringify({
    fullName: draft.fullName,
    position: draft.position || null,
    jurisdiction: draft.jurisdiction || null,
    termStart: (isEditing ? politician.termStart : draft.termStart) || null,
    termEnd: (isEditing ? politician.termEnd : draft.termEnd) || null,
    excludeId: politician?.politicianId ?? null,
  }) : ''
  const currentPreview = preview?.key === lookupKey ? preview : null
  const previewMatches = currentPreview?.matches ?? []
  const reviewId = review?.candidate.politicianId

  useEffect(() => {
    if (!lookupKey) return undefined
    const controller = new AbortController()
    const check = () => {
      requestApi(`${API_BASE_URL}/api/politicians/duplicate-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: lookupKey,
        signal: controller.signal,
      }).then(matches => {
        if (!controller.signal.aborted) setPreview({ key: lookupKey, matches })
      }).catch(error => {
        if (!controller.signal.aborted) setPreview({ key: lookupKey, error: requestErrorMessage(error) })
      })
    }
    const delay = lookupAttempt?.key === lookupKey ? null : setTimeout(check, 550)
    if (delay === null) check()
    return () => {
      clearTimeout(delay)
      controller.abort()
    }
  }, [lookupKey, lookupAttempt, token])

  useEffect(() => {
    if (!reviewId) return undefined
    const controller = new AbortController()
    requestApi(`${API_BASE_URL}/api/politicians/${encodeURIComponent(reviewId)}/duplicate-review`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(profile => {
      if (!controller.signal.aborted) setReview(current => ({ ...current, profile, error: null }))
    }).catch(error => {
      if (!controller.signal.aborted) setReview(current => ({ ...current, error: requestErrorMessage(error) }))
    })
    return () => controller.abort()
  }, [reviewId, reviewAttempt, token])

  useEffect(() => {
    if (reviewId || confirmation) panelRef.current?.focus()
  }, [reviewId, confirmation])

  useEffect(() => {
    if (busy || !focusTarget.current) return
    if (focusTarget.current === 'saveError') saveErrorRef.current?.focus()
    else formRef.current?.elements.namedItem(focusTarget.current)?.focus()
    focusTarget.current = ''
  }, [busy, errors, saveError, reviewId, confirmation])

  function updateField(event) {
    const { name, value } = event.target
    setDraft(current => ({ ...current, [name]: value }))
    setErrors(current => {
      const next = { ...current }
      delete next[name]
      if (name === 'termStart') delete next.termEnd
      return next
    })
  }

  function save(event) {
    event.preventDefault()
    if (pending.current) return
    if (retrySubmission) {
      void submit(retrySubmission.payload, retrySubmission.duplicateConfirmation)
      return
    }
    const form = event.currentTarget
    const fieldErrors = validateProfile(fields, draft, form, politician?.profileImageUrl)
    const firstError = Object.keys(fieldErrors)[0]
    focusTarget.current = firstError || ''
    setErrors(fieldErrors)
    setSaveError('')
    if (firstError) return

    const payload = Object.fromEntries(fields.map(({ name }) => [
      name, draft[name].trim() ? draft[name] : null,
    ]))
    void submit(payload)
  }

  async function submit(payload, duplicateConfirmation) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setSaveError('')
    let saved
    try {
      saved = await requestAdminMutation(`${API_BASE_URL}/api/politicians${isEditing ? `/${politician.politicianId}` : ''}`, {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(duplicateConfirmation && { 'Duplicate-Confirmation': duplicateConfirmation }),
        },
        body: JSON.stringify(payload),
      })
    } catch (failure) {
      if (failure.duplicate) {
        setRetrySubmission(null)
        setPreview({ key: lookupKey, matches: failure.duplicate.matches })
        setConfirmation({ ...failure.duplicate, payload })
        return
      }
      if (isUnconfirmed(failure)) {
        setRetrySubmission({ payload, duplicateConfirmation })
        setSaveError(requestErrorMessage(failure))
        focusTarget.current = 'saveError'
        return
      }
      if (!retrySubmission || ![401, 403, 429].includes(failure.status)) setRetrySubmission(null)
      if (failure.fields) setConfirmation(null)
      const backendErrors = backendFieldErrors(failure, fields)
      const [field] = Object.keys(backendErrors)
      if (field) {
        focusTarget.current = field
        setErrors(backendErrors)
      } else {
        focusTarget.current = 'saveError'
        setSaveError(requestErrorMessage(failure, 'PolitikApp could not save this profile. Please try again.'))
      }
      return
    } finally {
      pending.current = false
      setBusy(false)
    }
    onSaved(saved)
    onClose()
  }

  function returnToEditing() {
    if (retrySubmission) return
    focusTarget.current = 'fullName'
    setConfirmation(null)
    setReview(null)
  }

  function closeReview() {
    if (!confirmation) focusTarget.current = 'fullName'
    setReview(null)
  }

  const title = review ? 'Existing politician profile'
    : confirmation ? 'Potential duplicate politician'
      : isEditing ? 'Edit politician' : 'Add politician'

  return <BaseModal isOpen title={title}
    onClose={review ? closeReview : confirmation ? returnToEditing : onClose} isDismissDisabled={busy || Boolean(confirmation && retrySubmission)}>
    {review ? <section className="politicianEditor politicianDuplicatePanel" ref={panelRef} tabIndex={-1} aria-label={title}>
      <PoliticianMatchDetails profile={review.profile ?? review.candidate} />
      {review.profile?.partyAffiliation && <p>{review.profile.partyAffiliation}</p>}
      {review.profile?.biography && <p>{review.profile.biography}</p>}
      {review.error ? <RequestFeedback message={review.error} onRetry={() => {
        setReview(current => ({ ...current, error: null }))
        setReviewAttempt(attempt => attempt + 1)
      }} />
        : !review.profile && <p role="status">Loading profile details…</p>}
      <div className="politicianEditorActions">
        {review.candidate.status !== 'ARCHIVED' && <a href={profilePath(reviewId)} target="_blank" rel="noopener noreferrer">
          Open full profile in a new tab
        </a>}
        <button type="button" onClick={closeReview}>{confirmation ? 'Back to matches' : 'Return to editing'}</button>
      </div>
    </section> : confirmation ? <section className="politicianEditor politicianDuplicatePanel" ref={panelRef}
      tabIndex={-1} aria-label={title}>
      <p>Potential duplicate politician detected. Please review the existing profiles before {isEditing ? 'saving your changes' : 'creating a new one'}.</p>
      <div className="politicianDuplicateDraft">
        <p className="ty-label">Your draft</p>
        <PoliticianMatchDetails profile={{
          ...confirmation.payload,
          profileImageUrl: null,
          termStart: isEditing ? politician.termStart : confirmation.payload.termStart,
          termEnd: isEditing ? politician.termEnd : confirmation.payload.termEnd,
        }} />
      </div>
      <PoliticianDuplicateMatches matches={confirmation.matches} disabled={busy} onReview={candidate => setReview({ candidate })} />
      <RequestFeedback message={saveError} messageRef={saveErrorRef} className="politicianEditorError" />
      <div className="politicianEditorActions">
        <button type="button" disabled={busy || Boolean(retrySubmission)} onClick={returnToEditing}>Return to editing</button>
        <ActionButton busy={busy} busyLabel="Saving profile…" type="button"
          onClick={() => submit(confirmation.payload, confirmation.confirmation)}>
          {retrySubmission ? 'Retry save' : isEditing ? 'Continue saving' : 'Continue creating'}
        </ActionButton>
      </div>
    </section> : <form className="politicianEditor" noValidate onSubmit={save} ref={formRef}>
      <p className="politicianEditorHelp">Fields marked with an asterisk (<span className="politicianEditorRequired">*</span>) are required.</p>
      {Object.keys(errors).length > 0 && <p className="politicianEditorError" role="alert">Review the highlighted fields.</p>}
      <fieldset aria-label="Politician profile" className="politicianEditorFields" disabled={busy || Boolean(retrySubmission)}>
        {fields.map(({ name, label, maxLength, type, wide, placeholder, help, required }) => {
          const fieldId = `${id}-${name}`
          const error = errors[name]
          const control = {
            id: fieldId, name, required, maxLength, placeholder,
            value: draft[name], onChange: updateField,
            'aria-invalid': error ? true : undefined,
            'aria-describedby': [help && `${fieldId}-help`, error && `${fieldId}-error`].filter(Boolean).join(' ') || undefined,
          }
          return <div key={name} className="politicianEditorField" data-wide={wide || undefined}>
            <label htmlFor={fieldId}>{label}
              {required
                ? <span className="politicianEditorRequired" aria-hidden="true">*</span>
                : <span className="politicianEditorOptional">Optional</span>}
            </label>
            {name === 'biography' ? <textarea {...control} rows={4} />
              : <input {...control} type={type || 'text'}
                min={name === 'termEnd' ? draft.termStart || undefined : undefined}
                list={name === 'partyAffiliation' ? affiliationListId : undefined} />}
            {help && <p id={`${fieldId}-help`} className="politicianEditorHelp">{help}</p>}
            {error && <p id={`${fieldId}-error`} className="politicianEditorError">{error}</p>}
          </div>
        })}
        <datalist id={affiliationListId}>
          {AFFILIATION_CLASSIFICATIONS.map(label => <option key={label} value={label} />)}
        </datalist>
      </fieldset>
      <div className="politicianDuplicateAnnouncement" role="status">
        {previewMatches.length > 0 && 'Potential duplicate politician detected. Matching profiles are available for review.'}
      </div>
      <RequestFeedback message={currentPreview?.error && `Duplicate check unavailable. ${currentPreview.error}`}
        onRetry={() => {
          setPreview(null)
          setLookupAttempt({ key: lookupKey })
        }} retryLabel="Retry duplicate check" />
      {previewMatches.length > 0 && <section className="politicianDuplicateWarning" aria-labelledby={`${id}-duplicate-warning`}>
        <h3 id={`${id}-duplicate-warning`}>Potential duplicate politician detected</h3>
        <p>Review the existing profiles before {isEditing ? 'saving your changes' : 'creating a new one'}.</p>
        <PoliticianDuplicateMatches matches={previewMatches} disabled={busy} onReview={candidate => setReview({ candidate })} />
      </section>}
      <RequestFeedback message={saveError} messageRef={saveErrorRef} className="politicianEditorError" />
      <div className="politicianEditorActions">
        <button disabled={busy} type="button" onClick={onClose}>Cancel</button>
        <ActionButton busy={busy} busyLabel="Saving profile…" type="submit">{retrySubmission ? 'Retry save' : 'Save profile'}</ActionButton>
      </div>
    </form>}
  </BaseModal>
}
