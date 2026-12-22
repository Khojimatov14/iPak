// Build the DMG once, using a pinned Tauri helper with resilient unmount.
// App bundling and updater signing remain owned by Tauri.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { resilientDmgScript } from './dmg-unmount.mjs'
const target=process.argv[2]
if (process.platform!=='darwin' || !['x86_64-apple-darwin','aarch64-apple-darwin'].includes(target)) throw Error('Expected a macOS target')
const root=process.cwd()
const config=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'))
const bundle=path.resolve('target',target,'release/bundle')
const dmgDir=path.join(bundle,'dmg')
fs.mkdirSync(dmgDir,{recursive:true})
if(fs.readdirSync(dmgDir).some(name=>name.endsWith('.dmg')))throw Error('Expected a clean DMG output directory')
const dmgs=[`iPak_${config.version}_${target.startsWith('aarch64')?'aarch64':'x64'}.dmg`]
const vendor=path.join(root,'scripts/vendor/create-dmg')
fs.cpSync(path.join(vendor,'support'),path.join(dmgDir,'support'),{recursive:true})
fs.writeFileSync(path.join(dmgDir,'.this-is-the-create-dmg-repo'),'')
const layout=config.bundle.macOS.dmg
const output='iPak-styled.dmg'
const upstream=fs.readFileSync(path.join(vendor,'bundle_dmg.sh'),'utf8')
const script=path.join(bundle,'dmg/bundle_dmg-resilient.sh')
fs.writeFileSync(script,resilientDmgScript(upstream),{mode:0o700})
execFileSync('bash',[script,
 '--volname','iPak','--volicon',path.join(root,'src-tauri/icons/icon.icns'),
 '--background',path.join(root,'src-tauri',layout.background),
 '--icon-size','156','--text-size','13',
 '--window-size',String(layout.windowSize.width),String(layout.windowSize.height),
 '--icon','iPak.app',String(layout.appPosition.x),String(layout.appPosition.y),
 '--app-drop-link',String(layout.applicationFolderPosition.x),String(layout.applicationFolderPosition.y),
 '--hide-extension','iPak.app',output,'iPak.app'],{cwd:path.join(bundle,'macos'),stdio:'inherit'})
fs.renameSync(path.join(bundle,'macos',output),path.join(bundle,'dmg',dmgs[0]))
execFileSync('hdiutil',['verify',path.join(dmgDir,dmgs[0])],{stdio:'inherit'})
console.log('Applied 156px icon canvases, 13px labels and the configured premium DMG layout')
