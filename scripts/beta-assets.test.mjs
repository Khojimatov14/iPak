import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
const scripts = path.dirname(fileURLToPath(import.meta.url))
function fixture() { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipak-beta-assets-')); fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ version: '0.1.0-beta.1' })); return dir }
function run(dir, script, ...args) { return spawnSync(process.execPath, [path.join(scripts, script), ...args], { cwd: dir, encoding: 'utf8' }) }
test('all five installers must exist and match their independently collected hashes', () => {
  const dir = fixture()
  try {
    for (const [platform, target, extensions] of [['macos-intel', 'x86_64-apple-darwin', ['.dmg']], ['macos-apple-silicon', 'aarch64-apple-darwin', ['.dmg']], ['windows-x64', 'x86_64-pc-windows-msvc', ['.exe']], ['linux-x64', 'x86_64-unknown-linux-gnu', ['.deb', '.AppImage']]]) {
      const bundle = path.join(dir, 'target', target, 'release/bundle/fixture'); fs.mkdirSync(bundle, { recursive: true })
      for (const ext of extensions) fs.writeFileSync(path.join(bundle, `iPak_fixture${ext}`), Buffer.alloc(4096, platform))
      const result = run(dir, 'collect-beta-assets.mjs', platform, target); assert.equal(result.status, 0, result.stderr)
    }
    const complete = run(dir, 'verify-beta-assets.mjs'); assert.equal(complete.status, 0, complete.stderr)
    const sums = fs.readFileSync(path.join(dir, 'release-assets/SHA256SUMS.txt'), 'utf8').trim().split('\n'); assert.equal(sums.length, 5)
    const dmg = path.join(dir, 'release-assets/iPak_0.1.0-beta.1_macos-intel.dmg'); fs.appendFileSync(dmg, 'tampered')
    const tampered = run(dir, 'verify-beta-assets.mjs'); assert.notEqual(tampered.status, 0); assert.match(tampered.stderr, /Checksum mismatch/)
    fs.unlinkSync(dmg); const missing = run(dir, 'verify-beta-assets.mjs'); assert.notEqual(missing.status, 0); assert.match(missing.stderr, /incomplete/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('missing and ambiguous installer outputs cannot be uploaded as a complete platform', () => {
  const dir = fixture()
  try {
    const bundle = path.join(dir, 'target/x86_64-apple-darwin/release/bundle/dmg'); fs.mkdirSync(bundle, { recursive: true })
    assert.notEqual(run(dir, 'collect-beta-assets.mjs', 'macos-intel', 'x86_64-apple-darwin').status, 0)
    for (const name of ['iPak_one.dmg', 'iPak_two.dmg']) fs.writeFileSync(path.join(bundle, name), Buffer.alloc(2048))
    assert.notEqual(run(dir, 'collect-beta-assets.mjs', 'macos-intel', 'x86_64-apple-darwin').status, 0)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
test('updater releases require all update bundles and signatures in the checksum set', () => {
  const dir = fixture()
  const signed = (script, ...args) => spawnSync(process.execPath, [path.join(scripts, script), ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, IPAK_REQUIRE_UPDATER: '1' } })
  try {
    for (const [platform, target, extensions, updateExt] of [['macos-intel', 'x86_64-apple-darwin', ['.dmg'], '.app.tar.gz'], ['macos-apple-silicon', 'aarch64-apple-darwin', ['.dmg'], '.app.tar.gz'], ['windows-x64', 'x86_64-pc-windows-msvc', ['.exe'], '.exe'], ['linux-x64', 'x86_64-unknown-linux-gnu', ['.deb', '.AppImage'], '.AppImage']]) {
      const bundle = path.join(dir, 'target', target, 'release/bundle/fixture'); fs.mkdirSync(bundle, { recursive: true })
      for (const ext of new Set([...extensions, updateExt])) fs.writeFileSync(path.join(bundle, `iPak_fixture${ext}`), Buffer.alloc(4096, platform))
      assert.notEqual(signed('collect-beta-assets.mjs', platform, target).status, 0)
      fs.writeFileSync(path.join(bundle, `iPak_fixture${updateExt}.sig`), Buffer.from('fixture signature, not a production signature').toString('base64'))
      const result = signed('collect-beta-assets.mjs', platform, target); assert.equal(result.status, 0, result.stderr)
    }
    const complete = signed('verify-beta-assets.mjs'); assert.equal(complete.status, 0, complete.stderr)
    assert.equal(fs.readFileSync(path.join(dir, 'release-assets/SHA256SUMS.txt'), 'utf8').trim().split('\n').length, 11)
    fs.appendFileSync(path.join(dir, 'release-assets/iPak_0.1.0-beta.1_windows-x64.exe.sig'), 'tampered')
    assert.match(signed('verify-beta-assets.mjs').stderr, /Checksum mismatch/)
  } finally { fs.rmSync(dir, { recursive: true, force: true }) }
})
