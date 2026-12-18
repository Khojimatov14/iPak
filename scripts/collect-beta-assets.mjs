import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
const [platform, target] = process.argv.slice(2)
const formats = { 'macos-intel': ['.dmg'], 'macos-apple-silicon': ['.dmg'], 'windows-x64': ['.exe'], 'linux-x64': ['.deb', '.AppImage'] }
if (!Object.hasOwn(formats, platform) || !/^[a-z0-9_-]+$/.test(target || '')) throw Error('Unknown release platform or target')
const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(version)) throw Error('Invalid beta version')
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
fs.writeFileSync(`release-assets/SHA256SUMS-${platform}.txt`, sums.join('\n') + '\n')
