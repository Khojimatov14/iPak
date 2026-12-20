import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseReleaseVersion, compareReleaseVersions } from './release-version.mjs'
test('stable versions follow beta versions and prevent feed downgrades', () => {
  assert.equal(parseReleaseVersion('0.1.0').beta, null)
  assert.equal(compareReleaseVersions('0.1.0', '0.1.0-beta.3'), 1)
  assert.equal(compareReleaseVersions('0.1.0-beta.4', '0.1.0'), -1)
  assert.equal(compareReleaseVersions('0.1.1', '0.1.0'), 1)
  assert.equal(compareReleaseVersions('0.1.0', '0.1.0'), 0)
  assert.equal(compareReleaseVersions('0.1.0-beta.10', '0.1.0-beta.9'), 1)
  for (const invalid of ['../bad', '01.1.0', '0.1.0-beta.01', '0.1.0-beta', '0.1.0-rc.1']) assert.throws(() => parseReleaseVersion(invalid))
})
