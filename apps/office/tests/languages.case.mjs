import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import english from '../lib/en.mjs'
import { LANGUAGES, countLabel, say, setLanguage, tx } from '../lib/i18n.mjs'
import { assessTask } from '../lib/scope.mjs'
import { copy } from '../guide/topics.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const extra = LANGUAGES.map(([code]) => code).filter((code) => code !== 'en' && code !== 'tr')
const places = (text) => (text.match(/\{\w+\}/g) || []).sort().join(' ')
const shape = (value) =>
  Array.isArray(value)
    ? value.map(shape)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shape(item)]))
      : typeof value

test('every language has every text, with the same places', async () => {
  for (const code of extra) {
    const book = (await import(`../lib/lang/${code}.mjs`)).default
    assert.deepEqual(
      Object.keys(english).filter((key) => !Object.hasOwn(book, key)),
      [],
      code + ' misses texts',
    )
    assert.deepEqual(
      Object.keys(book).filter((key) => !Object.hasOwn(english, key)),
      [],
      code + ' has texts nobody uses',
    )
    for (const [key, text] of Object.entries(book)) {
      assert.ok(typeof text === 'string' && text.trim(), `${code}: ${key}`)
      assert.equal(places(text), places(english[key]), `${code}: ${key}`)
    }
  }
})

test('every counted word has every plural form', async () => {
  const used = new Set()
  for (const dir of ['lib', 'renderer'])
    for (const file of fs.readdirSync(path.join(root, dir)).filter((name) => /\.(mjs|jsx|js)$/.test(name) && name !== 'i18n.mjs')) {
      const source = fs.readFileSync(path.join(root, dir, file), 'utf8')
      for (const match of source.matchAll(/countLabel\(/g)) {
        const literals = source.slice(match.index, match.index + 400).match(/'(?:[^'\\]|\\.)*'/g) || []
        if (literals[1]) used.add(literals[1].slice(1, -1))
      }
    }
  for (const code of extra) {
    const { counts } = await import(`../lib/lang/${code}.mjs`)
    assert.ok(used.size > 30)
    for (const word of used) assert.ok(Object.hasOwn(counts, word), `${code}: ${word}`)
    const needed = code === 'pl' ? ['one', 'few', 'many', 'other'] : ['one', 'other']
    for (const [word, forms] of Object.entries(counts))
      for (const form of needed) assert.ok(forms[form]?.trim(), `${code}: ${word} ${form}`)
  }
})

test('the guide has the same shape in every language', () => {
  for (const [code] of LANGUAGES) assert.deepEqual(shape(copy[code]), shape(copy.tr), code)
})

test('numbers pick the plural form of the language', () => {
  try {
    setLanguage('pl')
    const [one, few, many] = [1, 3, 5].map((n) => countLabel(n, 'dosya', 'file').replace(/^\d+ /, ''))
    assert.equal(new Set([one, few, many]).size, 3)
    assert.equal(countLabel('1.234', 'dosya', 'file'), '1.234 ' + few)
    setLanguage('de')
    assert.notEqual(countLabel(1, 'çağrı', 'call').slice(2), countLabel(2, 'çağrı', 'call').slice(2))
    for (const code of extra) {
      setLanguage(code)
      assert.notEqual(tx('Duraklat'), 'Duraklat')
      assert.match(say('{used} / {max} çağrı', { used: 3, max: 24 }), /3.*24/)
    }
  } finally {
    setLanguage('tr')
  }
})

test('risky work is recognised in every interface language', () => {
  const cases = {
    risk_security: [
      'Behebe die Sicherheitslücke beim Login',
      'Speichere das Benutzerpasswort sicherer',
      'Popraw uwierzytelnianie użytkownika',
      'Zmień sposób zapisu hasła',
      'Corrige l’enregistrement du mot de passe',
      'Correggi l’autenticazione degli utenti',
      'Guarda la contraseña de otra forma',
      'Corrija o armazenamento da senha',
    ],
    risk_payment: [
      'Ändere das Zahlungsmodul',
      'Zmień moduł płatności',
      'Modifie le module de paiement',
      'Cambia il modulo dei pagamenti',
      'Cambia el módulo de pagos',
      'Altere o módulo de pagamento',
    ],
    risk_data: [
      'Lösche die alten Einträge',
      'Usuń stare rekordy',
      'Supprime les anciennes entrées',
      'Elimina le vecchie voci',
      'Borra las entradas antiguas',
      'Exclua os registros antigos',
    ],
  }
  for (const [code, texts] of Object.entries(cases))
    for (const text of texts) {
      const found = assessTask(text)
      assert.ok(found.risk && found.reasons.includes(code), text)
      assert.notEqual(found.kind, 'solo', text)
    }
  for (const text of [
    'Hallo, was ist ein Array?',
    'Erkläre die Berechnung der Summe',
    'Wyjaśnij tę funkcję',
    'Explique cette fonction',
    'Spiegami questo ciclo',
    'Explica este bucle',
    'Explique este laço',
    'Bu döngüyü açıkla',
    'Explain this loop and how to borrow a value',
  ])
    assert.equal(assessTask(text).risk, false, text)
})
