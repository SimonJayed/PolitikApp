export const AFFILIATION_CLASSIFICATIONS = ['Independent', 'Non-affiliated', 'Non-partisan']

export function formatPartyAffiliation(value) {
  const affiliation = value?.trim()
  return AFFILIATION_CLASSIFICATIONS.find(label => label.toLowerCase() === affiliation?.toLowerCase())
    || affiliation || 'Party affiliation unavailable'
}
