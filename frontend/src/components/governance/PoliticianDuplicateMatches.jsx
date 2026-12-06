import { formatJurisdiction, formatPosition } from './positionConfig'

function dateLabel(date) {
  return new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date))
}

export function PoliticianMatchDetails({ profile }) {
  const { fullName, position, jurisdiction, termStart, termEnd, profileImageUrl, status } = profile
  const office = [position && formatPosition(position), jurisdiction && formatJurisdiction(jurisdiction)].filter(Boolean)
  return <div className="politicianMatchDetails">
    {profileImageUrl && <img src={profileImageUrl} alt="" width="48" height="48" loading="lazy" />}
    <div>
      <strong>{fullName}</strong>
      {office.length > 0 && <p>{office.join(' · ')}</p>}
      {termStart && termEnd ? <p>{dateLabel(termStart)} – {dateLabel(termEnd)}</p>
        : termStart ? <p>Term began {dateLabel(termStart)}</p>
          : termEnd && <p>Term ended {dateLabel(termEnd)}</p>}
      {status === 'ARCHIVED' && <p>Archived profile</p>}
    </div>
  </div>
}

export default function PoliticianDuplicateMatches({ matches, onReview, disabled }) {
  return <ul className="politicianDuplicateMatches">
    {matches.map(profile => <li key={profile.politicianId}>
      <PoliticianMatchDetails profile={profile} />
      <button type="button" disabled={disabled} onClick={() => onReview(profile)}
        aria-label={`View existing profile for ${profile.fullName}`}>View existing profile</button>
    </li>)}
  </ul>
}
