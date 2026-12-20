import { parseReleaseVersion } from './release-version.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
const [platform, target] = process.argv.slice(2)
const formats = { 'macos-intel': ['.dmg'], 'macos-apple-silicon': ['.dmg'], 'windows-x64': ['.exe'], 'linux-x64': ['.deb', '.AppImage'] }
if (!Object.hasOwn(formats, platform) || !/^[a-z0-9_-]+$/.test(target || '')) throw Error('Unknown release platform or target')
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
parseReleaseVersion(version)
const root = path.join('target', target, 'release', 'bundle')
function walk(dir) { return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(path.join(dir, entry.name)) : entry.isFile() ? [path.join(dir, entry.name)] : []) }
const files = walk(root)
fs.mkdirSync('release-assets', { recursive: true })
const sums = []
for (const ext of formats[platform]) {
  const candidates = files.filter(file => file.endsWith(ext) && /^i[-_]?pak/i.test(path.basename(file)))
  if (candidates.length !== 1) throw Error(`Expected one ${ext} installer; got ${candidates.length}: ${candidates.join(', ')}`)
  const name = `iPak_${version}_${platform}${ext}`
  const destination = path.join('release-assets', name)
  fs.copyFileSync(candidates[0], destination)
  sums.push(`${createHash('sha256').update(fs.readFileSync(destination)).digest('hex')}  ${name}`)
  console.log(`Collected ${name}`)
}
if (process.env.IPAK_REQUIRE_UPDATER === '1') {
  const ext = platform.startsWith('macos') ? '.app.tar.gz' : platform === 'windows-x64' ? '.exe' : '.AppImage'
  const candidates = files.filter(file => file.endsWith(ext) && /^i[-_]?pak/i.test(path.basename(file)))
  if (candidates.length !== 1 || !fs.existsSync(candidates[0] + '.sig')) throw Error('Expected exactly one signed updater bundle')
  const name = platform.startsWith('macos') ? `iPak_${version}_${platform}.app.tar.gz` : `iPak_${version}_${platform}${ext}`
  fs.copyFileSync(candidates[0], path.join('release-assets', name))
  fs.copyFileSync(candidates[0] + '.sig', path.join('release-assets', name + '.sig'))
  for (const asset of platform.startsWith('macos') ? [name, name + '.sig'] : [name + '.sig']) {
    sums.push(`${createHash('sha256').update(fs.readFileSync(path.join('release-assets', asset))).digest('hex')}  ${asset}`)
  }
}
fs.writeFileSync(`release-assets/SHA256SUMS-${platform}.txt`, sums.join('\n') + '\n')
