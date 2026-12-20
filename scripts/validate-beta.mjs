import { parseReleaseVersion } from './release-version.mjs'
import fs from 'node:fs'
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const config = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const version = pkg.version
parseReleaseVersion(version)
if (config.version !== version) throw Error('Expected matching versions in package.json and Tauri config')
for (const manifest of ['src-tauri/Cargo.toml', 'crates/ipak-core/Cargo.toml']) {
  const actual = fs.readFileSync(manifest, 'utf8').match(/^version = "([^"]+)"/m)?.[1]
  if (actual !== version) throw Error(`Version mismatch in ${manifest}`)
}
const tag = `desktop-v${version}`
if (process.env.GITHUB_REF_TYPE === 'tag' && process.env.GITHUB_REF_NAME !== tag) throw Error('Release tag does not match the desktop version')
if (!fs.existsSync(`docs/releases/${version}.md`)) throw Error('Write release notes before building this release')
if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\ntag=${tag}\n`)
console.log(`Validated ${tag}`)
