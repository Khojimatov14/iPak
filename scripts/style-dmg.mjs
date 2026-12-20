// Tauri's config exposes positions but not icon size. Reuse its generated
// create-dmg script to apply the same layout with an explicit icon canvas.
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { resilientDmgScript } from './dmg-unmount.mjs'
const target=process.argv[2]
if (process.platform!=='darwin' || !['x86_64-apple-darwin','aarch64-apple-darwin'].includes(target)) throw Error('Expected a macOS target')
const root=process.cwd()
const config=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'))
const bundle=path.resolve('target',target,'release/bundle')
const dmgs=fs.readdirSync(path.join(bundle,'dmg')).filter(name=>name.endsWith('.dmg'))
if(dmgs.length!==1)throw Error('Expected one Tauri DMG')
const layout=config.bundle.macOS.dmg
const output='iPak-styled.dmg'
const upstream=fs.readFileSync(path.join(bundle,'dmg/bundle_dmg.sh'),'utf8')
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
console.log('Applied 156px icon canvases, 13px labels and the configured premium DMG layout')
