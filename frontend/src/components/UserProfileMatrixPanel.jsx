import { useCallback, useEffect, useRef, useState } from 'react'
import ActionButton from './ActionButton'
import ActionToast from './ActionToast'
import ProfileHeader, { ProfileAreaNav, ProfileAccountDetails } from './ProfileHeader'
import { LoadingSkeleton } from './Skeletons'
import { BookmarkIcon, MessageCircleIcon } from './icons/Lucide'
import { newsPath } from '../config/appRoutes'
import { newsCacheFor } from '../api/readCache'
import { updateNewsArticle } from '../features/news/newsArticleCache'
import { API_BASE_URL, readApiResponse } from '../api/client'
import './ProfileMatrix.css'

const TABS = [
  { id: 'comments', label: 'Comments', Icon: MessageCircleIcon },
  { id: 'saved', label: 'Saved', Icon: BookmarkIcon },
]

function useProfileRead(path, token) {
  const [result, setResult] = useState(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    fetch(`${API_BASE_URL}${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: controller.signal })
      .then(readApiResponse)
      .then(data => {
        if (!controller.signal.aborted) setResult({ token, revision, data })
      }).catch(error => {
        if (!controller.signal.aborted) setResult({ token, revision, error: error.message || 'Request failed.' })
      })
    return () => controller.abort()
  }, [path, token, revision])

  const current = result?.token === token && result?.revision === revision ? result : null
  return {
    data: current?.data,
    error: current?.error,
    loading: !current,
    retry: () => setRevision(value => value + 1),
    update: change => setResult(value => value?.token === token && value.data
      ? { ...value, data: change(value.data) } : value),
  }
}

function ActivityRecord({ title, body, date, children }) {
  const parsed = date ? new Date(date) : null
  const validDate = parsed && !Number.isNaN(parsed.getTime())
  return (
    <li>
      <article className="profileActivityRecord">
        <div>
          <h3>{title || 'Article title unavailable'}</h3>
          {validDate && <time dateTime={parsed.toISOString()}>
            {new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium' }).format(parsed)}
          </time>}
        </div>
        {body && <p>{body}</p>}
        {children && <footer className="profileActivityActions">{children}</footer>}
      </article>
    </li>
  )
}

function ActivityNotice({ Icon, title, hint, error, onRetry }) {
  return <div className={`profileActivityNotice${error ? ' error' : ''}`} role={error ? 'alert' : undefined}>
    {Icon && <Icon size={20} aria-hidden="true" />}
    <div><strong>{title}</strong><p>{hint}</p></div>
    {onRetry && <button type="button" className="profileAction" onClick={onRetry}>Try again</button>}
  </div>
}

export default function UserProfileMatrixPanel({ token, user, onNavigate }) {
  const profile = useProfileRead('/users/me', token)
  const comments = useProfileRead('/api/me/comments', token)
  const saved = useProfileRead('/api/me/saved-posts', token)
  const [tab, setTab] = useState('comments')
  const [savingId, setSavingId] = useState(null)
  const [toast, setToast] = useState(null)
  const tabRefs = useRef({})
  const dismissToast = useCallback(() => setToast(null), [])
  const actor = profile.data ? { ...user, ...profile.data } : user
  const isComments = tab === 'comments'
  const selected = isComments ? comments : saved
  const items = Array.isArray(selected.data) ? selected.data : []

  async function unsave(id) {
    if (savingId) return
    setSavingId(id)
    try {
      const response = await fetch(`${API_BASE_URL}/api/news/${id}/save`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
      await readApiResponse(response)
      updateNewsArticle(newsCacheFor(token), id, item => ({ ...item, saved: false }))
      saved.update(current => current.filter(item => item.id !== id))
      setToast({ text: 'Bookmark removed' })
    } catch {
      setToast({ text: 'Could not remove the bookmark. Please try again.', error: true })
    } finally {
      setSavingId(null)
    }
  }

  function handleTabKeyDown(event, index) {
    const last = TABS.length - 1
    const nextIndex = {
      ArrowRight: index === last ? 0 : index + 1,
      ArrowLeft: index === 0 ? last : index - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (nextIndex === undefined) return
    event.preventDefault()
    const next = TABS[nextIndex].id
    setTab(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <section className="profileFrame memberProfile">
      <div className="profileSurface">
        <ProfileHeader title={actor?.fullName || actor?.username || 'My profile'}
          actions={<ProfileAreaNav active="profileMatrix" onNavigate={onNavigate} />}>
          {actor?.username && <p className="profileHandle">@{actor.username}</p>}
        </ProfileHeader>
      </div>

      <div className="profileActivityLayout">
        <section className="profileSurface profileActivity" aria-labelledby="profile-activity-title">
          <header className="profileActivityHead">
            <h2 className="profileSectionTitle" id="profile-activity-title">Activity</h2>
            <div className="profileActivityTabs" role="tablist" aria-label="Your activity">
              {TABS.map(({ id, label, Icon }, index) => {
                const entries = id === 'comments' ? comments.data : saved.data
                return <button key={id} ref={node => { tabRefs.current[id] = node }}
                  className="profileAction" type="button" role="tab" id={`profile-tab-${id}`}
                  aria-selected={tab === id} aria-controls={`profile-panel-${id}`} tabIndex={tab === id ? 0 : -1}
                  onClick={() => setTab(id)} onKeyDown={event => handleTabKeyDown(event, index)}>
                  <Icon size={16} aria-hidden="true" /> {label}
                  {Array.isArray(entries) && <span className="profileActivityCount">{entries.length}</span>}
                </button>
              })}
            </div>
          </header>

          {TABS.map(({ id, Icon }) => <div key={id} className="profileActivityPanel" role="tabpanel"
            id={`profile-panel-${id}`} aria-labelledby={`profile-tab-${id}`} hidden={tab !== id}
            tabIndex={tab === id ? 0 : -1} aria-busy={tab === id && selected.loading}>
            {tab === id && (selected.loading ? <LoadingSkeleton label={isComments ? 'Loading comments' : 'Loading saved articles'} rows={3} />
              : selected.error ? <ActivityNotice error title={isComments ? 'Comments could not be loaded' : 'Saved articles could not be loaded'}
                hint={selected.error} onRetry={selected.retry} />
                : items.length === 0 ? <ActivityNotice Icon={Icon}
                  title={isComments ? 'No comments yet' : 'No saved articles yet'}
                  hint={isComments ? 'Join a discussion on a government update to see it here.' : 'Bookmark a government update to read it later.'} />
                  : <ul className="profileActivityList">
                    {isComments ? items.map(item => <ActivityRecord key={item.id} title={item.articleTitle} body={item.content} date={item.createdAt}>
                      {item.articleId && <a href={newsPath(item.articleId)}>Read discussion</a>}
                    </ActivityRecord>)
                      : items.map(item => <ActivityRecord key={item.id} title={item.headline || item.originalTitle} body={item.summary} date={item.publishedAt}>
                        <a href={newsPath(item.id)}>Read article</a>
                        <ActionButton className="profileAction" busy={savingId === item.id} busyLabel="Removing…"
                          type="button" disabled={Boolean(savingId)} onClick={() => unsave(item.id)}>Remove bookmark</ActionButton>
                      </ActivityRecord>)}
                  </ul>)}
          </div>)}
        </section>
        <aside className="profileSurface profileActivityDetails" aria-labelledby="profile-summary-title">
          <h2 className="profileSectionTitle" id="profile-summary-title">Account summary</h2>
          {profile.loading && !actor ? <LoadingSkeleton label="Loading account summary" rows={2} />
            : profile.error && !actor ? <ActivityNotice error title="Account summary unavailable" hint={profile.error} onRetry={profile.retry} />
              : <ProfileAccountDetails actor={actor} showTrust />}
        </aside>
      </div>
      <ActionToast message={toast} onDismiss={dismissToast} />
    </section>
  )
}
