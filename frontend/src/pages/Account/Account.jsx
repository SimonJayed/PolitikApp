import { useEffect, useRef, useState } from 'react'
import ActionButton from '../../components/ActionButton'
import ProfileHeader, { ProfileAreaNav, ProfileAccountDetails } from '../../components/ProfileHeader'
import { LoadingSkeleton } from '../../components/Skeletons'
import { API_BASE_URL, readApiResponse } from '../../api/client'
import { useAuth } from '../../auth/AuthContext'
import './Account.css'

function fields(profile) {
  return { fullName: profile?.fullName || '', username: profile?.username || '' }
}

export default function Account({ token, user, onNavigate }) {
  const { updateSession } = useAuth()
  const [profile, setProfile] = useState(null)
  const [form, setForm] = useState(() => fields(null))
  const [read, setRead] = useState({ pending: true, error: '' })
  const [feedback, setFeedback] = useState(null)
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)
  const savedToken = useRef(null)
  const saveRequest = useRef(null)

  useEffect(() => () => saveRequest.current?.abort(), [token])

  useEffect(() => {
    if (token && savedToken.current === token) return
    const controller = new AbortController()
    setRead({ pending: true, error: '' })
    fetch(`${API_BASE_URL}/users/me`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(response => {
        if (!controller.signal.aborted && [401, 403].includes(response.status)) updateSession(null)
        return readApiResponse(response)
      })
      .then(data => {
        if (controller.signal.aborted) return
        setProfile(data)
        setForm(fields(data))
        setRead({ pending: false, error: '' })
      })
      .catch(error => {
        if (!controller.signal.aborted) setRead({ pending: false, error: error.message || 'Failed to load account details.' })
      })
    return () => controller.abort()
  }, [token, retry, updateSession])

  const original = fields(profile)
  const changed = form.fullName !== original.fullName || form.username !== original.username
  const actor = read.pending || read.error ? user : profile

  async function onSave(event) {
    event.preventDefault()
    if (!changed || saveRequest.current || read.pending || read.error) return
    const controller = new AbortController()
    saveRequest.current = controller
    setSaving(true)
    setFeedback(null)
    try {
      const data = await fetch(`${API_BASE_URL}/users/me`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(form),
        signal: controller.signal,
      }).then(readApiResponse)
      if (controller.signal.aborted) return
      const updated = data.user || data
      setProfile(updated)
      setForm(fields(updated))
      savedToken.current = data.token || null
      updateSession(data)
      setFeedback({ text: 'Profile updated.' })
    } catch (error) {
      if (!controller.signal.aborted) setFeedback({ error: true, text: error.message || 'Could not save your changes.' })
    } finally {
      saveRequest.current = null
      setSaving(false)
    }
  }

  function edit(event) {
    const { name, value } = event.target
    setForm(current => ({ ...current, [name]: value }))
    setFeedback(null)
  }

  return (
    <section className="profileFrame accountPage">
      <div className="profileSurface">
        <ProfileHeader title="Account settings" name={actor?.fullName || actor?.username}
          actions={<ProfileAreaNav active="account" onNavigate={onNavigate} />}>
          {actor?.fullName && <p className="accountDisplayName">{actor.fullName}</p>}
          {actor?.username && <p className="profileHandle">@{actor.username}</p>}
        </ProfileHeader>
      </div>

      <div className="accountLayout">
        <section className="profileSurface accountEditor" aria-labelledby="account-editor-title" aria-busy={read.pending || saving}>
          <div className="accountEditorHead">
            <h2 className="profileSectionTitle" id="account-editor-title">Edit public profile</h2>
            <p>Your name and username identify you when you contribute or comment.</p>
          </div>
          {read.pending ? <LoadingSkeleton label="Loading account details" rows={3} />
            : read.error ? <div className="accountReadError">
              <p className="profileFeedback error" role="alert">{read.error}</p>
              <button type="button" className="profileAction" onClick={() => setRetry(value => value + 1)}>Try again</button>
            </div> : <form className="accountEditorForm" onSubmit={onSave}>
              <fieldset disabled={saving}>
                <label htmlFor="account-name">Full name</label>
                <input id="account-name" name="fullName" autoComplete="name" maxLength={150} value={form.fullName} onChange={edit} />
                <label htmlFor="account-username">Username</label>
                <input id="account-username" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  aria-describedby="account-username-hint" required minLength={3} maxLength={80} pattern={'[A-Za-z0-9_.\\-]+'}
                  value={form.username} onChange={edit} />
                <p id="account-username-hint">Use 3–80 letters, numbers, dots, underscores, or hyphens.</p>
              </fieldset>
              {feedback && <p className={`profileFeedback${feedback.error ? ' error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>}
              <div className="accountEditorActions">
                <button className="profileAction" type="button" disabled={!changed || saving}
                  onClick={() => { setForm(original); setFeedback(null) }}>Cancel changes</button>
                <ActionButton className="profileAction primary" busy={saving} busyLabel="Saving…" disabled={!changed} type="submit">Save changes</ActionButton>
              </div>
            </form>}
        </section>
        <aside className="profileSurface accountDetails" aria-labelledby="account-details-title">
          <h2 className="profileSectionTitle" id="account-details-title">Account details</h2>
          <ProfileAccountDetails actor={actor} showEmail />
        </aside>
      </div>
    </section>
  )
}
