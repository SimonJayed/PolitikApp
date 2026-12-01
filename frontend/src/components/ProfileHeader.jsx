import { initialsFor } from '../pages/pageHelpers'
import './ProfileFrame.css'

export default function ProfileHeader({ title, name, imageUrl, children, actions, className = '' }) {
  return (
    <header className={`profileIdentityHeader ${className}`}>
      <div className="profileIdentityMain">
        <span className="profilePortrait" aria-hidden="true">
          {initialsFor(name || title)}
          {imageUrl && <img key={imageUrl} src={imageUrl} alt="" onError={event => { event.currentTarget.hidden = true }} />}
        </span>
        <div className="profileIdentityDetails">
          <h1>{title}</h1>
          {children}
        </div>
      </div>
      {actions && <div className="profileIdentityActions">{actions}</div>}
    </header>
  )
}

export function ProfileAreaNav({ active, onNavigate }) {
  return <nav className="profileAreaNav" aria-label="Your profile">
    <a className="profileAction" href="/?view=profileMatrix" aria-current={active === 'profileMatrix' ? 'page' : undefined}
      onClick={event => navigate(event, 'profileMatrix', onNavigate)}>My profile</a>
    <a className="profileAction" href="/?view=account" aria-current={active === 'account' ? 'page' : undefined}
      onClick={event => navigate(event, 'account', onNavigate)}>Account settings</a>
  </nav>
}

function navigate(event, view, onNavigate) {
  if (!onNavigate || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  onNavigate(view)
}

export function ProfileAccountDetails({ actor, showEmail, showTrust }) {
  const status = actor?.accountStatus || actor?.status
  return <dl className="profileDetailList">
    {showEmail && <div><dt>Email</dt><dd>{actor?.email || 'Unavailable'}</dd></div>}
    <div><dt>Role</dt><dd>{actor?.role || 'Unavailable'}</dd></div>
    <div><dt>Account status</dt><dd>{status
      ? <span className="profileAccountStatus" data-active={status === 'ACTIVE' || undefined}>{status.toLowerCase().replaceAll('_', ' ')}</span>
      : 'Unavailable'}</dd></div>
    {showTrust && actor?.trustScore != null && <div><dt>Trust score</dt><dd>{actor.trustScore}</dd></div>}
  </dl>
}
