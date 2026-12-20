import { parseReleaseVersion } from './release-version.mjs'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function createUpdateManifest(version, directory, date = new Date().toISOString()) {
  parseReleaseVersion(version)
  const platforms = {}
  for (const [target, suffix] of Object.entries({ 'darwin-x86_64': 'macos-intel.app.tar.gz', 'darwin-aarch64': 'macos-apple-silicon.app.tar.gz', 'windows-x86_64': 'windows-x64.exe', 'linux-x86_64': 'linux-x64.AppImage' })) {
    const name = `iPak_${version}_${suffix}`
    if (!fs.existsSync(path.join(directory, name))) throw Error(`Missing updater: ${name}`)
    const signature = fs.readFileSync(path.join(directory, name + '.sig'), 'utf8').trim()
    if (signature.length < 40 || !/^[A-Za-z0-9+/=]+$/.test(signature)) throw Error(`Invalid signature format: ${name}`)
    platforms[target] = { url: `https://github.com/Khojimatov14/iPak/releases/download/desktop-v${version}/${name}`, signature }
  }
  return { version, notes: 'A new iPak release is ready. See GitHub Releases for the full release notes.', pub_date: date, platforms }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = JSON.parse(fs.readFileSync('package.json', 'utf8')).version
  fs.writeFileSync('release-assets/latest.json', JSON.stringify(createUpdateManifest(version, 'release-assets'), null, 2) + '\n')
}
