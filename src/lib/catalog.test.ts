import { describe, expect, it } from 'vitest'
import { catalog, previewDashboard } from '../data/catalog'
import { filterCatalog, installedMatch } from './catalog'
import { packageIdentifier } from './package-source'
const options = { installed: previewDashboard.packages, onlyAvailable: false, onlyPinned: false, pinned: [] as string[] }
describe('workspace catalog', () => {
  it('searches names, descriptions, and tags without case sensitivity', () => { expect(filterCatalog(catalog, 'JAVASCRIPT', 'All packages', options).map(p => p.id)).toEqual(['node']) })
  it('combines categories and available-only filters', () => { const result = filterCatalog(catalog, '', 'Development', { ...options, onlyAvailable: true }); expect(result.map(p => p.id)).toEqual(expect.arrayContaining(['docker', 'rust'])); expect(result.every(p => p.category === 'Development' && !installedMatch(p, options.installed))).toBe(true) })
  it('never fabricates a pinned result', () => { expect(filterCatalog(catalog, '', 'All packages', { ...options, onlyPinned: true, pinned: ['git'] }).map(p => p.id)).toEqual(['git']) })
  it('recognizes installed versioned formula names', () => { expect(installedMatch(catalog.find(p => p.id === 'python')!, [{ id: 'x', name: 'python@3.13', version: '3.13', manager: 'homebrew' }])).toBeDefined() })
  it('does not guess unknown manager identifiers or cask support', () => { const vscode = catalog.find(p => p.id === 'vscode')!; expect(packageIdentifier(vscode, 'homebrew')).toBeUndefined(); expect(packageIdentifier(vscode, 'winget')).toBe('Microsoft.VisualStudioCode'); expect(packageIdentifier(catalog[0], 'macports')).toBeUndefined() })
})
