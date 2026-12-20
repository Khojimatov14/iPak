import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
const expected = [`macos-intel.dmg`, `macos-apple-silicon.dmg`, `windows-x64.exe`, `linux-x64.deb`, `linux-x64.AppImage`].map(suffix => `iPak_${version}_${suffix}`).sort()
if (process.env.IPAK_REQUIRE_UPDATER === '1') {
  expected.push(...['macos-intel.app.tar.gz', 'macos-intel.app.tar.gz.sig', 'macos-apple-silicon.app.tar.gz', 'macos-apple-silicon.app.tar.gz.sig', 'windows-x64.exe.sig', 'linux-x64.AppImage.sig'].map(suffix => `iPak_${version}_${suffix}`))
  expected.sort()
}
const actual = fs.readdirSync('release-assets').filter(name => !name.startsWith('SHA256SUMS')).sort()
if (JSON.stringify(actual) !== JSON.stringify(expected)) throw Error(`The release is incomplete or contains unexpected files: ${actual.join(', ')}`)
const declarations = fs.readdirSync('release-assets').filter(name => /^SHA256SUMS-.+\.txt$/.test(name)).flatMap(name => fs.readFileSync(path.join('release-assets', name), 'utf8').trim().split('\n'))
if (declarations.length !== expected.length) throw Error('Missing or duplicate per-platform checksums')
const sums = expected.map(name => {
  const file = path.join('release-assets', name)
  if (fs.statSync(file).size < (name.endsWith('.sig') ? 40 : 1024)) throw Error(`Installer is empty: ${name}`)
  const line = `${createHash('sha256').update(fs.readFileSync(file)).digest('hex')}  ${name}`
  if (declarations.filter(value => value === line).length !== 1) throw Error(`Checksum mismatch: ${name}`)
  return line
})
fs.writeFileSync('release-assets/SHA256SUMS.txt', sums.join('\n') + '\n')
console.log('Verified all release assets and per-platform SHA-256 checksums')
