import { normalizeJurisdiction } from '../../components/jurisdiction.js'
import { formatDisplayName } from './displayName.js'

export function normalizePosition(value) {
  const position = String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')
  return ({ SENATE: 'SENATOR', HOUSE: 'HOUSE_REPRESENTATIVE', REPRESENTATIVE: 'HOUSE_REPRESENTATIVE',
    HOUSE_OF_REPRESENTATIVES: 'HOUSE_REPRESENTATIVE', CONGRESSMAN: 'HOUSE_REPRESENTATIVE', CONGRESSWOMAN: 'HOUSE_REPRESENTATIVE',
    VICE_PRES: 'VICE_PRESIDENT' })[position] || position
}

export function chamberForPosition(position) {
  return ({ SENATOR: 'senate', HOUSE_REPRESENTATIVE: 'house' })[normalizePosition(position)] || null
}

function memberships(person, metadata) {
  return metadata?.get(person.politicianId)?.memberships || []
}

function positionsFor(person, metadata) {
  const office = normalizePosition(person.position)
  if (office) return [office]
  // Profiles imported from Congress may have no recorded office.
  return memberships(person, metadata).filter(member => chamberForPosition(member.chamber))
    .map(member => normalizePosition(member.chamber))
}

export function matchesBranch(person, branch, metadata) {
  if (branch === 'ALL') return true
  const position = normalizePosition(person.position)
  const executive = position.startsWith('EXECUTIVE_')
    || ['PRESIDENT', 'VICE_PRESIDENT', 'GOVERNOR', 'VICE_GOVERNOR', 'MAYOR', 'VICE_MAYOR'].includes(position)
  if (branch === 'EXECUTIVE') return executive
  return branch === 'LEGISLATIVE' && positionsFor(person, metadata)
    .some(office => office === 'CITY_COUNCILOR' || chamberForPosition(office))
}

export function matchesPosition(person, position, metadata) {
  if (position === 'ALL') return true
  return positionsFor(person, metadata).includes(normalizePosition(position))
}

export function directoryJurisdiction(person, metadata) {
  if (person.jurisdiction) return person.jurisdiction
  return positionsFor(person, metadata).some(office => chamberForPosition(office)
    || office === 'PRESIDENT' || office === 'VICE_PRESIDENT' || office.startsWith('EXECUTIVE_')) ? 'NATIONAL' : null
}

export function matchesCongress(person, position, congress, metadata) {
  const chamber = chamberForPosition(position)
  return congress === 'ALL' || Boolean(chamber && matchesPosition(person, position, metadata)
    && memberships(person, metadata).some(member => member.chamber === chamber && Number(member.congress) === Number(congress)))
}

export function congressOptions(people, position, metadata) {
  const chamber = chamberForPosition(position)
  if (!chamber) return []
  return [...new Set(people.filter(person => person.status !== 'ARCHIVED' && matchesPosition(person, position, metadata))
    .flatMap(person => memberships(person, metadata).filter(member => member.chamber === chamber)
      .map(member => Number(member.congress))))]
    .filter(number => Number.isInteger(number) && number > 0).sort((a, b) => b - a)
}

function currentTerm(person, today) {
  if (person.status === 'INACTIVE' || person.status === 'ARCHIVED') return false
  return Boolean(person.termStart && person.termEnd && person.termStart <= today && person.termEnd >= today)
}

export function directoryRank(person, metadata, currentCongress, today) {
  const position = normalizePosition(person.position)
  const active = currentTerm(person, today)
  if (active && position === 'PRESIDENT') return 0
  if (active && position === 'VICE_PRESIDENT') return 1
  if (person.status === 'ACTIVE' && position.startsWith('EXECUTIVE_')) return 3.5
  const other = { GOVERNOR: 4, VICE_GOVERNOR: 5, MAYOR: 6, VICE_MAYOR: 7, CITY_COUNCILOR: 8 }
  if (active && Object.hasOwn(other, position)) return other[position]
  const records = memberships(person, metadata)
  const current = chamber => records.some(member => member.chamber === chamber
    && currentCongress != null && Number(member.congress) === Number(currentCongress))
  // A current office outranks former chamber memberships held by the same person.
  if (active && position === 'SENATOR') return 2
  if (active && position === 'HOUSE_REPRESENTATIVE') return 3
  const inactive = person.status === 'INACTIVE' || (chamberForPosition(position) && person.termEnd && person.termEnd < today)
  const currentSenate = !inactive && current('senate')
  const currentHouse = !inactive && current('house')
  if (currentSenate) return 2
  if (currentHouse) return 3
  if (records.some(member => member.chamber === 'senate') || position === 'SENATOR') return 10
  if (records.some(member => member.chamber === 'house') || position === 'HOUSE_REPRESENTATIVE') return 11
  // Offices without verified current terms remain discoverable above former legislators.
  return 9
}

export function sortDirectory(people, metadata, currentCongress, today) {
  const collator = new Intl.Collator('en-PH', { sensitivity: 'base', numeric: true })
  const sortName = person => {
    const source = metadata?.get(person.politicianId)
    return source?.lastName ? `${source.lastName}, ${source.firstName || person.fullName}` : formatDisplayName(person.fullName).name
  }
  return people.map(person => ({ person, rank: directoryRank(person, metadata, currentCongress, today), name: sortName(person) }))
    .sort((left, right) => left.rank - right.rank
      || collator.compare(left.name, right.name) || collator.compare(left.person.fullName, right.person.fullName)
      || String(left.person.politicianId).localeCompare(String(right.person.politicianId)))
    .map(row => row.person)
}

function normalizeName(value) {
  return String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function matchesDirectoryName(person, query, metadata) {
  const words = normalizeName(query).split(' ').filter(Boolean)
  if (!words.length) return true
  const source = metadata.get(person.politicianId)
  const names = [person.fullName, formatDisplayName(person.fullName).name,
    [source?.firstName, source?.lastName].filter(Boolean).join(' ')]
  return names.some(name => {
    const normalized = normalizeName(name)
    return words.every(word => normalized.includes(word))
  })
}

export function directoryPositions(people, metadata) {
  const values = people.filter(person => person.status !== 'ARCHIVED').flatMap(person => positionsFor(person, metadata))
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b))
}

export function directoryJurisdictions(people, position, metadata) {
  return [...new Set(people.filter(person => person.status !== 'ARCHIVED' && matchesPosition(person, position, metadata))
    .map(person => normalizeJurisdiction(directoryJurisdiction(person, metadata))).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b))
}
