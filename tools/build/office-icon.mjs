// Small, original grid icon based on the Office identity. Pure Node, no external artwork.
import { deflateSync, crc32 } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
const grid = [
  '................................',
  '................................',
  '..............aaaa..............',
  '..............aggg..............',
  '..............agga..............',
  '..............aqqa..............',
  '........aaaaaaaaaaaaaaaa........',
  '......aawwwwwwwwwwwwwwwwaa......',
  '.....awwwwwwwwwwwwwwwwwwwwa.....',
  '....awwwwwwawwwwwwwwwwwwwwwa....',
  '....awwwggaaaaaaaaaaaaaaaaaw....',
  '....awwaggaaaaaaaaaaaaaaaaaa....',
  '...awwaaaaaaaaaaaaaaaaaaaaaaa...',
  '...awwaaqqqqqqqqqqqqqqqqaaaaa...',
  '...awwaqddddddddddddddddqaaaa...',
  '...awwaqddddddddddddddddqaaaa...',
  '...awwaqdddwwwddddwwwdddqaaaa...',
  '...awwaqdddwwwddddwwwdddqaaaa...',
  '...awwaqdddwwwddddwwwdddqaaaa...',
  '...aaaaqdddaaaddddaaadddqaaac...',
  '...aaaaqddddddddddddddddqaacc...',
  '...aaaaaqqqqqqqqqqqqqqqqaaacc...',
  '....aaaaaaaaaaaaaaaaaaaaaacc....',
  '....ccaaaaaaaaaaaaaaaaaaaccc....',
  '....ccccaaaaaaaaaaaaaaacccc.....',
  '......cccccccccccccccccccc......',
  '.......cccccccccccccccccc.......',
  '.........cccccccccccccc.........',
  '................................',
  '................................',
  '................................',
  '................................',
]
const colors = { a: '83e8bcff', w: 'bdffe3ff', g: 'ffe79dff', c: '34957aff', d: '143444ff', q: '265362ff' }
const word = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32BE(n)
  return b
}
function chunk(type, bytes) {
  const body = Buffer.concat([Buffer.from(type), bytes])
  return Buffer.concat([word(bytes.length), body, word(crc32(body))])
}
function png(size) {
  const pixels = Buffer.alloc(size * (4 * size + 1))
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sx = Math.floor(((x + 0.5) / size) * 32),
        sy = Math.floor(((y + 0.5) / size) * 32)
      const hex = colors[grid[sy][sx]]
      if (hex) pixels.writeUInt32BE(Number.parseInt(hex, 16), (4 * size + 1) * y + 1 + 4 * x)
    }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([word(size), word(size), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
export function makeOfficeIcon(dir) {
  mkdirSync(dir, { recursive: true })
  const sizes = [16, 24, 32, 48, 64, 128, 256],
    files = sizes.map(png)
  const header = Buffer.alloc(6 + files.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(files.length, 4)
  let offset = header.length
  files.forEach((b, i) => {
    const start = 6 + i * 16
    header[start] = header[start + 1] = sizes[i] % 256
    header.writeUInt16LE(1, start + 4)
    header.writeUInt16LE(32, start + 6)
    header.writeUInt32LE(b.length, start + 8)
    header.writeUInt32LE(offset, start + 12)
    offset += b.length
  })
  writeFileSync(path.join(dir, 'office.ico'), Buffer.concat([header, ...files]))
  writeFileSync(path.join(dir, 'office.png'), files.at(-1))
}
