import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PackageMark } from '../components/package-mark'
import { packageIcon } from './package-icons'
import { brandIcons } from './brand-icons'

describe('offline package icons', () => {
  it.each(['homebrew', 'macports', 'apt', 'winget'])('covers every featured %s package', manager => {
    const source = readFileSync(`crates/ipak-core/src/managers/${manager}.rs`, 'utf8')
    const featured = source.match(/const FEATURED[^=]*= &\[([\s\S]*?)\];/)?.[1]
    expect(featured).toBeTruthy()
    const ids = [...featured!.matchAll(/"([^"]+)"/g)].map(match => match[1])
    expect(ids.length).toBeGreaterThan(20)
    for (const id of ids) expect(packageIcon(manager, id).icon, `${manager}:${id}`).not.toBe('package')
  })
  it.each([
    ['macports', 'nodejs24', 'nodedotjs'], ['homebrew', 'node@22', 'nodedotjs'],
    ['winget', 'OpenJS.NodeJS.LTS', 'nodedotjs'], ['winget', 'Python.Python.3.14', 'python'],
    ['apt', 'python3.13:amd64', 'python'], ['macports', 'postgresql18', 'postgresql'],
    ['winget', 'GoLang.Go', 'go'], ['winget', 'Git.Git', 'git'],
  ])('recognizes %s:%s', (manager, id, expected) => expect(packageIcon(manager, id).icon).toBe(expected))
  it.each(['python-helper', 'postgresql-extension', 'docker-compose-plugin', 'git-tools', 'node-addon', 'not-redis', 'fake.GoLang.Go'])('does not misbrand %s', id => {
    expect(packageIcon('homebrew', id).icon).toBe('package')
  })
  it('does not version-normalize arbitrary WinGet or pip packages', () => {
    expect(packageIcon('winget', 'postgresql18').icon).toBe('package')
    expect(packageIcon('pip', 'python314').icon).toBe('package')
  })
  it('renders every bundled brand as local SVG without network resources', () => {
    for (const brand of Object.values(brandIcons)) {
      expect(brand.paths.length).toBeGreaterThan(0)
      expect(brand.color).toMatch(/^#[a-f0-9]{6}$/i)
      for (const path of brand.paths) expect(path).toMatch(/^[Mm]/)
    }
    for (const id of ['nodejs24', 'jq', 'missing-package']) {
      const markup = renderToStaticMarkup(createElement(PackageMark, { pkg: { manager: 'macports', package: id }, small: true }))
      expect(markup).toContain('<svg')
      expect(markup).toContain('aria-hidden="true"')
      expect(markup).not.toMatch(/<img|(?:src|href)=["']https?:|<script|<image/)
    }
  })
})
