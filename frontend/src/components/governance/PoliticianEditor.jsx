import { useEffect, useId, useRef, useState } from 'react'
import ActionButton from '../ActionButton'
import BaseModal from '../BaseModal'
import { API_BASE_URL, readApiResponse } from '../../api/client'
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
  if (failure.status !== 400) return {}
  // Spring returns Bean Validation errors as "field: message" entries.
  const violations = failure.message.split('; ')
  const errors = {}
  for (const { name, label, maxLength } of fields) {
    const violation = violations.find(message => message.startsWith(`${name}: `))
    if (!violation) continue
    if (REQUIRED_ERRORS[name] && violation.endsWith('must not be blank')) errors[name] = REQUIRED_ERRORS[name]
    else if (maxLength && violation.includes('size must be between')) errors[name] = lengthError(maxLength)
    else errors[name] = `Check the ${label.toLowerCase()} and try again.`
  }
  return errors
}

function saveErrorMessage(failure) {
  if (failure.status === 400) return 'The server could not accept this profile. Review the fields and try again.'
  if (failure.status === 401) return 'PolitikApp could not verify your session. Copy your changes before signing in again.'
  if (failure.status === 403) return 'You need an administrator account to save this profile.'
  if (failure.status === 404) return 'This profile is no longer available. Check the politician directory.'
  if (failure.status === 409) return 'This change conflicts with an existing record. Check the politician directory before trying again.'
  if (failure instanceof TypeError) return 'PolitikApp could not reach the server. Check your connection and try again.'
  return 'PolitikApp could not confirm the save. Check the politician directory before trying again.'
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
  const [preview, setPreview] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [review, setReview] = useState(null)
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
  const previewMatches = preview?.key === lookupKey ? preview.matches : []
  const reviewId = review?.candidate.politicianId

  useEffect(() => {
    if (!lookupKey) return undefined
    const controller = new AbortController()
    const delay = setTimeout(() => {
      fetch(`${API_BASE_URL}/api/politicians/duplicate-check`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: lookupKey,
        signal: controller.signal,
      }).then(readApiResponse).then(matches => {
        if (!controller.signal.aborted) setPreview({ key: lookupKey, matches })
      }).catch(() => {
        // The save endpoint repeats the check even if the preview request failed.
      })
    }, 550)
    return () => {
      clearTimeout(delay)
      controller.abort()
    }
  }, [lookupKey, token])

  useEffect(() => {
    if (!reviewId) return undefined
    const controller = new AbortController()
    fetch(`${API_BASE_URL}/api/politicians/${encodeURIComponent(reviewId)}/duplicate-review`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    }).then(readApiResponse).then(profile => {
      if (!controller.signal.aborted) setReview(current => ({ ...current, profile }))
    }).catch(() => {
      if (!controller.signal.aborted) setReview(current => ({ ...current, failed: true }))
    })
    return () => controller.abort()
  }, [reviewId, token])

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
    let saved
    try {
      saved = await fetch(`${API_BASE_URL}/api/politicians${isEditing ? `/${politician.politicianId}` : ''}`, {
        method: isEditing ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(duplicateConfirmation && { 'Duplicate-Confirmation': duplicateConfirmation }),
        },
        body: JSON.stringify(payload),
      }).then(readApiResponse)
    } catch (failure) {
      if (failure.status === 409 && failure.body?.code === 'POLITICIAN_DUPLICATE_REVIEW_REQUIRED') {
        setPreview({ key: lookupKey, matches: failure.body.matches })
        setConfirmation({ ...failure.body, payload })
        return
      }
      setConfirmation(null)
      const backendErrors = backendFieldErrors(failure, fields)
      const [field] = Object.keys(backendErrors)
      if (field) {
        focusTarget.current = field
        setErrors(backendErrors)
      } else {
        focusTarget.current = 'saveError'
        setSaveError(saveErrorMessage(failure))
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
    onClose={review ? closeReview : confirmation ? returnToEditing : onClose} isDismissDisabled={busy}>
    {review ? <section className="politicianEditor politicianDuplicatePanel" ref={panelRef} tabIndex={-1} aria-label={title}>
      <PoliticianMatchDetails profile={review.profile ?? review.candidate} />
      {review.profile?.partyAffiliation && <p>{review.profile.partyAffiliation}</p>}
      {review.profile?.biography && <p>{review.profile.biography}</p>}
      {review.failed ? <p role="status">Additional profile details are unavailable.</p>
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
      <div className="politicianEditorActions">
        <button type="button" disabled={busy} onClick={returnToEditing}>Return to editing</button>
        <ActionButton busy={busy} busyLabel="Saving profile…" type="button"
          onClick={() => submit(confirmation.payload, confirmation.confirmation)}>
          {isEditing ? 'Continue saving' : 'Continue creating'}
        </ActionButton>
      </div>
    </section> : <form className="politicianEditor" noValidate onSubmit={save} ref={formRef}>
      <p className="politicianEditorHelp">Fields marked with an asterisk (<span className="politicianEditorRequired">*</span>) are required.</p>
      {Object.keys(errors).length > 0 && <p className="politicianEditorError" role="alert">Review the highlighted fields.</p>}
      <fieldset aria-label="Politician profile" className="politicianEditorFields" disabled={busy}>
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
      {previewMatches.length > 0 && <section className="politicianDuplicateWarning" aria-labelledby={`${id}-duplicate-warning`}>
        <h3 id={`${id}-duplicate-warning`}>Potential duplicate politician detected</h3>
        <p>Review the existing profiles before {isEditing ? 'saving your changes' : 'creating a new one'}.</p>
        <PoliticianDuplicateMatches matches={previewMatches} disabled={busy} onReview={candidate => setReview({ candidate })} />
      </section>}
      {saveError && <p className="politicianEditorError" ref={saveErrorRef} role="alert" tabIndex={-1}>{saveError}</p>}
      <div className="politicianEditorActions">
        <button disabled={busy} type="button" onClick={onClose}>Cancel</button>
        <ActionButton busy={busy} busyLabel="Saving profile…" type="submit">Save profile</ActionButton>
      </div>
    </form>}
  </BaseModal>
}
