import fs from 'node:fs'
import { lessons } from './topics.mjs'
import { LANGUAGES, tx } from '../lib/i18n.mjs'
const brand = fs.readFileSync(new URL('../renderer/brand.svg', import.meta.url), 'utf8').trim()
const esc = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
const num = (i) => String(i + 1).padStart(2, '0')
const css =
  ':root{color-scheme:dark;--bg:#11131d;--bar:#191c29;--line:#30374a;--fg:#dee4f1;--sub:#aeb8d2;--hi:#82e6c1;--link:#b6adff;font:16px/1.65 "Segoe UI Variable","Segoe UI",sans-serif}' +
  '*{box-sizing:border-box}html{scroll-padding-top:14px}body,h1,h2,h3,p{margin:0}body{background:var(--bg);color:var(--fg)}' +
  'body>div{max-width:1070px;margin:auto;padding:45px 32px 85px;display:grid;grid-template-columns:220px minmax(0,1fr);gap:54px}' +
  'header{display:flex;align-items:center;gap:12px;padding:0 0 15px;font-size:20px;font-weight:650}header svg{width:37px;height:37px}' +
  'aside{align-self:start;position:sticky;top:24px}nav{margin:16px 0 26px;display:grid;gap:7px}a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}' +
  'nav a{font-size:14px;display:flex;align-items:center;gap:11px;color:var(--fg)}nav a:hover{color:var(--hi)}nav em{color:var(--hi);font-style:normal;font-size:12px;font-variant-numeric:tabular-nums}' +
  '.langs{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:13px}aside small{color:var(--sub);font-size:12px}h1{font-size:29px;letter-spacing:-.7px}section{border-top:1px solid var(--line);margin:29px 0;padding-top:27px}' +
  'h2{display:flex;align-items:center;gap:13px;font-size:23px;color:var(--hi);line-height:1.35}h2 span{background:#1b3c39;font-size:15px;line-height:26px;padding:0 6px;box-shadow:-3px 0 #1b3c39,3px 0 #1b3c39,0 -3px #1b3c39,0 3px #1b3c39}' +
  'h3{margin:19px 0 4px;font-size:17px}p{color:#c6cfe2}h2+p{margin:12px 0 21px;color:var(--sub);font-size:15px}main>a{font-size:14px}' +
  '@media(max-width:840px){body>div{display:block;padding:18px 22px 50px}aside{position:static}nav{display:flex;flex-wrap:wrap;gap:10px 24px}h1{font-size:23px;margin-top:24px}}' +
  '@media print{:root{color-scheme:light;--bg:white;--fg:black;--hi:#09443b;--sub:#384354;--link:#183465;--line:#ddd;font-size:11pt}nav,.langs,main>a,header svg{display:none}aside{position:static}body>div{display:block;padding:0}section{break-before:page;border:0;margin:0}section:first-of-type{break-before:auto}section div{break-inside:avoid}h2 span{background:white;box-shadow:none}p{color:#222}}'
export function guides(version) {
  const output = new URL('../../../docs/office/guide/', import.meta.url)
  fs.mkdirSync(output, { recursive: true })
  for (const [lang] of LANGUAGES) {
    const entries = lessons(lang)
    const title = esc(tx('Pixel AI Orchestra kılavuzu', lang))
    const nav = entries
      .map(({ id, title }, i) => '<a href="#' + id + '"><em>' + num(i) + '</em>' + esc(title) + '</a>')
      .join('\n')
    const body = entries
      .map(
        ({ id, title, intro, steps }, i) =>
          '<section id="' +
          id +
          '"><h2><span>' +
          num(i) +
          '</span>' +
          esc(title) +
          '</h2><p>' +
          esc(intro) +
          '</p>\n' +
          steps
            .map(([name, body]) => '<div><h3>' + esc(name) + '</h3><p>' + esc(body) + '</p></div>')
            .join('\n') +
          '</section>',
      )
      .join('\n')
    const html =
      '<!doctype html>\n<html lang="' +
      lang +
      '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'\"><title>" +
      title +
      '</title><style>' +
      css +
      '</style></head>\n' +
      '<body id="top"><div><aside><header>' +
      brand +
      'Pixel AI Orchestra</header><small>' +
      esc(version) +
      '</small><nav>' +
      nav +
      '</nav>' +
      '<p class="langs">' +
      LANGUAGES.filter(([id]) => id !== lang)
        .map(([id, name]) => '<a href="' + id + '.html" lang="' + id + '">' + name + '</a>')
        .join(' ') +
      '</p></aside>\n<main><h1>' +
      title +
      '</h1>\n' +
      body +
      '<a href="#top">↑ ' +
      esc(tx('Başa dön', lang)) +
      '</a></main></div></body></html>\n'
    fs.writeFileSync(new URL(lang + '.html', output), html)
  }
}
