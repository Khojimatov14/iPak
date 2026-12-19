import { execFileSync } from 'node:child_process'
const repository = 'Khojimatov14/iPak'
const tag = process.env.RELEASE_TAG
if (!/^desktop-v\d+\.\d+\.\d+-beta\.\d+$/.test(tag || '')) throw Error('Expected desktop beta tag')
function api(route, method='GET', value) {
  return JSON.parse(execFileSync('gh', ['api', `repos/${repository}/${route}`, '--method', method, ...(value ? ['--input','-'] : [])], { input: value ? JSON.stringify(value) : undefined, encoding:'utf8' }))
}
const release = api(`releases/tags/${tag}`)
if (release.draft || !release.prerelease) throw Error('Only published beta releases may update this channel')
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
let previous
try { previous = api('contents/beta.json?ref=update-feed') } catch { /* First published updater release. */ }
if (previous) {
  const existing = JSON.parse(Buffer.from(previous.content,'base64').toString('utf8'))
  const sequence = value => value.match(/^(\d+)\.(\d+)\.(\d+)-beta\.(\d+)$/)?.slice(1).map(Number)
  const before=sequence(existing.version), after=sequence(manifest.version)
  if (!before || !after) throw Error('Invalid channel version')
  const difference=after.map((value,index)=>value-before[index]).find(value=>value!==0)
  if (difference !== undefined && difference < 0) throw Error('Refusing to downgrade update channel')
}
api('contents/beta.json','PUT',{message:`Publish iPak ${manifest.version} beta update`,branch:'update-feed',sha:previous?.sha,content:Buffer.from(JSON.stringify(manifest,null,2)+'\n').toString('base64')})
console.log(`Published verified release metadata for ${tag} to the beta update feed`)
