// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { mergeDashboard, withoutPythonPackages } from './package-snapshots'
import type { Dashboard } from './types'
it('preserves inventory for a failed manager but removes packages actually absent from a successful scan', () => {
  const before: Dashboard = { platform: 'macos', arch: 'x86_64', scannedAt: 1, managers: [], packages: [{ id: 'a:one', manager: 'a', name: 'one', version: '1' }, { id: 'b:two', manager: 'b', name: 'two', version: '2' }] }
  const after: Dashboard = { ...before, packages: [], managers: [{ id: 'a', name: 'A', available: true, version: '1', packageCount: 0, error: 'temporarily busy' }, { id: 'b', name: 'B', available: true, version: '1', packageCount: 0, error: null }] }
  expect(mergeDashboard(before, after).packages.map(p => p.name)).toEqual(['one'])
})
it('reconciles Python removals using normalized identities and retains other packages and versions', () => {
  const result = withoutPythonPackages({ packages: [{ name: 'Some_Package', version: '1' }, { name: 'other', version: '2' }], outdated: [{ name: 'some-package', version: '1', latest_version: '3' }], issue: null }, ['some.package'])
  expect(result.packages).toEqual([{ name: 'other', version: '2' }]); expect(result.outdated).toEqual([])
})
it('retains the global pip count even though pip is managed outside the system inventory list', () => {
  const data: Dashboard = { platform: 'macos', arch: 'x86_64', scannedAt: 1, managers: [{ id: 'pip', name: 'pip', available: true, version: '26', packageCount: 123, error: null }], packages: [] }
  expect(mergeDashboard(null, data).managers[0].packageCount).toBe(123)
})
