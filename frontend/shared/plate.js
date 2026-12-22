import rules from '../../db/plates.json' with { type: 'json' }

const prefixes = new Set([rules.states, rules.territories, rules.legacy].join(' ').split(' '))
const standard = new RegExp(rules.standard)
const bharat = new RegExp(rules.bharat)

export function registration(value) {
  if (value.length > 24 || /[^a-zA-Z0-9 -]/.test(value)) return { error: rules.characters }
  const text = value.replace(/[ -]/g, '').toUpperCase()
  if (!text) return { error: 'Enter a vehicle registration.' }
  if (/^[0-9]{2}/.test(text)) {
    const match = bharat.exec(text)
    if (!match) return { error: rules.invalid }
    const year = new Date(Date.now() + 19800000).getUTCFullYear() % 100
    if (+match[1] < 21 || +match[1] > year) return { error: rules.year }
    return +match[2] ? { number: text } : { error: rules.number }
  }
  if (!prefixes.has(text.slice(0, 2))) return { error: rules.unknown }
  const match = standard.exec(text)
  if (!match) return { error: rules.invalid }
  const [, prefix, office, series, serial] = match
  if (!+office) return { error: rules.district }
  if (!+serial) return { error: rules.number }
  return { number: prefix + office.padStart(2, '0') + series + serial }
}
