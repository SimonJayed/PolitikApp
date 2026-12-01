import { useEffect, useState } from 'react'
import { chamberForPosition, normalizePosition } from './politicianDirectory'
import { normalizeJurisdiction } from '../../components/jurisdiction'

const defaults = { q: '', branch: 'ALL', jurisdiction: 'ALL', position: 'ALL', congress: 'ALL', active: '' }

function readFilters() {
  const params = new URLSearchParams(window.location.search)
  const filters = Object.fromEntries(Object.entries(defaults).map(([name, value]) => [name, params.get(name) || value]))
  filters.position = normalizePosition(filters.position) || 'ALL'
  filters.jurisdiction = normalizeJurisdiction(filters.jurisdiction) || 'ALL'
  if (!chamberForPosition(filters.position)) filters.congress = 'ALL'
  return filters
}

export function useDirectoryFilters() {
  const [filters, setFilters] = useState(readFilters)
  useEffect(() => {
    function restore() { setFilters(readFilters()) }
    window.addEventListener('popstate', restore)
    return () => window.removeEventListener('popstate', restore)
  }, [])

  function change(values) {
    const url = new URL(window.location.href)
    for (const [name, value] of Object.entries(values)) {
      if (value === defaults[name] || !String(value).trim()) url.searchParams.delete(name)
      else url.searchParams.set(name, value)
    }
    window.history.replaceState(window.history.state, '', url)
    setFilters(current => ({ ...current, ...values }))
  }

  return {
    query: filters.q, setQuery: q => change({ q }),
    branchFilter: ['EXECUTIVE', 'LEGISLATIVE'].includes(filters.branch) ? filters.branch : 'ALL',
    setBranchFilter: branch => change({ branch, position: 'ALL', congress: 'ALL', jurisdiction: 'ALL' }),
    jurisdictionFilter: filters.jurisdiction, setJurisdictionFilter: jurisdiction => change({ jurisdiction }),
    positionFilter: filters.position,
    setPositionFilter: position => change({ position, congress: 'ALL' }),
    congressFilter: filters.congress, setCongressFilter: congress => change({ congress }),
    activeOnly: filters.active === '1', setActiveOnly: active => change({ active: active ? '1' : '' }),
    resetFilters: () => change(defaults),
  }
}
