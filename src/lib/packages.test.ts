import { describe, expect, it } from 'vitest'
import { findInstalled, findUpdate, packageAction } from './packages'
import type { InstalledPackage, PackageUpdate } from './types'
const installed: InstalledPackage[] = [{ id: 'macports:jq', manager: 'macports', name: 'jq', version: '1.7.1' }]
const updates: PackageUpdate[] = [{ manager: 'macports', package: 'jq', installedVersion: '1.7.1', availableVersion: '1.8.2' }]
describe('package actions', () => {
  it('offers only the action supported by actual manager state', () => { const item = { manager: 'macports', package: 'jq' }; expect(packageAction(item, [], [])).toBe('install'); expect(packageAction(item, installed, [])).toBe('remove'); expect(packageAction(item, installed, updates)).toBe('update'); expect(packageAction(item, [], updates)).toBe('update') })
  it('keeps identical package names in different managers separate', () => { const item = { manager: 'homebrew', package: 'jq' }; expect(findInstalled(item, installed)).toBeUndefined(); expect(findUpdate(item, updates)).toBeUndefined(); expect(packageAction(item, installed, updates)).toBe('install') })
  it('does not confuse a versioned formula with a different unversioned package', () => { expect(findInstalled({ manager: 'homebrew', package: 'python' }, [{ id: 'x', manager: 'homebrew', name: 'python@3.13', version: '3.13' }])).toBeUndefined() })
  it('recognizes unique APT architecture qualifiers without mixing architectures', () => { const inventory = [{ id: 'x', manager: 'apt', name: 'libfoo:amd64', version: '1.0' }]; expect(findInstalled({ manager: 'apt', package: 'libfoo' }, inventory)?.name).toBe('libfoo:amd64'); expect(findInstalled({ manager: 'apt', package: 'libfoo:arm64' }, inventory)).toBeUndefined(); expect(findUpdate({ manager: 'apt', package: 'libfoo:arm64' }, [{ manager: 'apt', package: 'libfoo:amd64', installedVersion: '1.0', availableVersion: '2.0' }])).toBeUndefined() })
})

it('keeps independently installed WinGet versions qualified by their full IDs', () => {
  const installed = [{ id: 'winget:Python.Python.3.13', name: 'Python.Python.3.13', manager: 'winget', version: '3.13.1' }]
  const updates = [{ manager: 'winget', package: 'Python.Python.3.13', installedVersion: '3.13.1', availableVersion: '3.13.2' }]
  expect(packageAction({ manager: 'winget', package: 'Python.Python.3.12' }, installed, updates)).toBe('install')
  expect(packageAction({ manager: 'winget', package: 'Python.Python.3.13' }, installed, updates)).toBe('update')
})
