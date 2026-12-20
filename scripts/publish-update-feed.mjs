import { parseReleaseVersion, compareReleaseVersions } from './release-version.mjs'
import { execFileSync } from 'node:child_process'
const repository = 'Khojimatov14/iPak'
const tag = process.env.RELEASE_TAG
if (!tag?.startsWith('desktop-v')) throw Error('Expected desktop release tag')
const version = tag.slice('desktop-v'.length)
const stable = parseReleaseVersion(version).beta === null
function api(route, method='GET', value) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${repository}/${route}`, '--method', method, ...(value ? ['--input','-'] : [])], { input: value ? JSON.stringify(value) : undefined, encoding:'utf8' }))
}
const release = api(`releases/tags/${tag}`)
if (release.draft || release.prerelease === stable) throw Error('Expected a published release with matching prerelease status')
const asset = release.assets.find(item => item.name === 'latest.json')
if (!asset) throw Error('Missing update manifest')
const response = await fetch(asset.browser_download_url)
if (!response.ok) throw Error('Could not read published manifest')
const manifest = await response.json()
if (`desktop-v${manifest.version}` !== tag) throw Error('Release/manifest mismatch')
const targets = ['darwin-x86_64','darwin-aarch64','windows-x86_64','linux-x86_64']
if (JSON.stringify(Object.keys(manifest.platforms || {}).sort()) !== JSON.stringify(targets.sort())) throw Error('Incomplete platform manifest')
for (const entry of Object.values(manifest.platforms)) {
  if (!entry.url.startsWith(`https://github.com/${repository}/releases/download/${tag}/`) || !release.assets.some(item => item.browser_download_url === entry.url) || !/^[A-Za-z0-9+/=]{40,}$/.test(entry.signature)) throw Error('Invalid update asset')
}
let branch
try { branch = api('git/ref/heads/update-feed') } catch {
  const main = api('git/ref/heads/main')
  branch = api('git/refs','POST',{ref:'refs/heads/update-feed',sha:main.object.sha})
}
// Keep the legacy feed available so beta.2/beta.3 users can upgrade to stable.
const feeds = stable ? ['stable.json', 'beta.json'] : ['beta.json']
const updates = feeds.map(file => {
  let previous
  try { previous = api(`contents/${file}?ref=update-feed`) } catch (error) {
    // Only a genuinely missing file is safe to create; other API errors must fail.
    if (!String(error.stderr || error.message).includes('404')) throw error
  }
  if (previous) {
    const existing = JSON.parse(Buffer.from(previous.content,'base64').toString('utf8'))
    if (compareReleaseVersions(manifest.version, existing.version) < 0) throw Error('Refusing to downgrade update channel')
  }
  return { file, previous }
})
for (const { file, previous } of updates) {
  api(`contents/${file}`,'PUT',{message:`Publish iPak ${manifest.version} update`,branch:'update-feed',sha:previous?.sha,content:Buffer.from(JSON.stringify(manifest,null,2)+'\n').toString('base64')})
}
console.log(`Published verified release metadata for ${tag} to ${feeds.join(', ')}`)
