import english from './en.mjs'

// Only developer-provided labels pass through tx. Never transform names, messages, file contents,
// credentials or provider replies. The service can pin a job locale with AsyncLocalStorage.
let ui = 'tr',
  scope = () => undefined
export function setLanguage(value) {
  ui = value === 'en' ? 'en' : 'tr'
  return ui
}
export function attachLanguage(getter) {
  scope = getter
}
export const language = () => scope() || ui
export const isEnglish = () => language() === 'en'
export const intl = () => (isEnglish() ? 'en-US' : 'tr-TR')
export function tx(value, locale = language()) {
  if (locale !== 'en' || typeof value !== 'string') return value
  const key = value.trim()
  if (!Object.hasOwn(english, key)) return value
  return value.slice(0, value.indexOf(key)) + english[key] + value.slice(value.indexOf(key) + key.length)
}
export function labels(source) {
  const out = {}
  for (const [key, value] of Object.entries(source))
    Object.defineProperty(out, key, { enumerable: true, get: () => tx(value) })
  return Object.freeze(out)
}
export function countLabel(amount, tr, singular, plural = singular + 's') {
  return amount + ' ' + (isEnglish() ? (Number(amount) === 1 ? singular : plural) : tr)
}
export function percent(n, digits = 0) {
  if (n > 0 && n < 0.5 * 10 ** -digits) return '<' + percent(10 ** -digits, digits)
  if (n < 100 && n > 100 - 0.5 * 10 ** -digits && n > 0) return '>' + percent(100 - 10 ** -digits, digits)
  return new Intl.NumberFormat(intl(), {
    style: 'percent',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(n / 100)
}
