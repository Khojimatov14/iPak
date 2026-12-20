import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createUpdateManifest } from './update-manifest.mjs'
for (const version of ['0.1.0-beta.2', '0.1.0']) test(`${version}: updates use exact architecture-specific release assets and require every signature`, () => {
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'ipak-updates-'))
  try {
    const suffixes=['macos-intel.app.tar.gz','macos-apple-silicon.app.tar.gz','windows-x64.exe','linux-x64.AppImage']
    for(const suffix of suffixes) {
      const file=path.join(directory,`iPak_${version}_${suffix}`)
      fs.writeFileSync(file,'fixture');fs.writeFileSync(file+'.sig',Buffer.from('fixture signature, not a production signature').toString('base64'))
    }
    const manifest=createUpdateManifest(version,directory)
    assert.equal(Object.keys(manifest.platforms).length,4)
    assert.match(manifest.platforms['darwin-aarch64'].url,/macos-apple-silicon\.app\.tar\.gz$/)
    assert.match(manifest.platforms['darwin-x86_64'].url,/macos-intel\.app\.tar\.gz$/)
    assert.throws(()=>createUpdateManifest('../bad',directory),/Invalid desktop release version/)
    fs.unlinkSync(path.join(directory,`iPak_${version}_windows-x64.exe.sig`))
    assert.throws(()=>createUpdateManifest(version,directory),/ENOENT/)
  } finally {fs.rmSync(directory,{recursive:true,force:true})}
})
