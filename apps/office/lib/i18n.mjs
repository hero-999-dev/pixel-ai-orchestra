import english from './en.mjs'
import * as pl from './lang/pl.mjs'
import * as de from './lang/de.mjs'
import * as fr from './lang/fr.mjs'
import * as it from './lang/it.mjs'
import * as es from './lang/es.mjs'
import * as pt from './lang/pt.mjs'

// The source text is Turkish and doubles as the key. A text missing in a language falls back to
// English, then to the source. Order and names match the owner's other pages.
export const LANGUAGES = Object.freeze([
  ['en', 'English'],
  ['tr', 'Türkçe'],
  ['pl', 'Polski'],
  ['de', 'Deutsch'],
  ['fr', 'Français'],
  ['it', 'Italiano'],
  ['es', 'Español'],
  ['pt', 'Português'],
])
const locales = {
  en: 'en-US',
  tr: 'tr-TR',
  pl: 'pl-PL',
  de: 'de-DE',
  fr: 'fr-FR',
  it: 'it-IT',
  es: 'es-ES',
  pt: 'pt-BR',
}
const prompts = {
  en: 'English',
  tr: 'Turkish',
  pl: 'Polish',
  de: 'German',
  fr: 'French',
  it: 'Italian',
  es: 'Spanish',
  pt: 'Brazilian Portuguese',
}
const books = { pl, de, fr, it, es, pt }
const rules = {}

// Only developer-provided labels pass through tx. Never transform names, messages, file contents,
// credentials or provider replies. The service can pin a job locale with AsyncLocalStorage.
let ui = 'tr',
  scope = () => undefined
export const isLanguage = (value) => typeof value === 'string' && Object.hasOwn(locales, value)
export function setLanguage(value) {
  ui = isLanguage(value) ? value : 'tr'
  return ui
}
export function attachLanguage(getter) {
  scope = getter
}
export const language = () => scope() || ui
export const intl = () => locales[language()] || locales.tr
// The language a model is asked to answer in.
export const promptLanguage = (value) => (isLanguage(value) ? prompts[value] : prompts.tr)
export function tx(value, locale = language()) {
  if (locale === 'tr' || typeof value !== 'string') return value
  const key = value.trim()
  const book = books[locale]?.default
  const text = book && Object.hasOwn(book, key) ? book[key] : Object.hasOwn(english, key) ? english[key] : null
  if (text == null) return value
  const at = value.indexOf(key)
  return value.slice(0, at) + text + value.slice(at + key.length)
}
// A whole sentence with {named} places, because word order differs between languages.
// Values go in untouched and are never scanned for places themselves.
export function say(text, values) {
  return tx(text).replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all))
}
export function labels(source) {
  const out = {}
  for (const [key, value] of Object.entries(source))
    Object.defineProperty(out, key, { enumerable: true, get: () => tx(value) })
  return Object.freeze(out)
}
// `amount` may already be formatted ("1.234"). Languages with their own plural rules
// keep the forms under the English singular.
export function countLabel(amount, tr, singular, plural = singular + 's') {
  const lang = language()
  if (lang === 'tr') return amount + ' ' + tr
  const n = typeof amount === 'number' ? amount : Number(String(amount).replace(/\D/g, ''))
  const forms = books[lang]?.counts?.[singular]
  if (!forms) return amount + ' ' + (n === 1 ? singular : plural)
  rules[lang] ||= new Intl.PluralRules(locales[lang])
  return amount + ' ' + (forms[rules[lang].select(n)] || forms.other)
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
