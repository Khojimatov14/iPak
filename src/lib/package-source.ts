import type { CatalogPackage } from './types'
// A starter catalog is not a universal identifier registry. Only expose plans
// when an explicit manager mapping exists; unknown mappings remain review-only.
const ports: Record<string, string> = { git: 'git', jq: 'jq', ripgrep: 'ripgrep', curl: 'curl' }
const apt: Record<string, string> = { node: 'nodejs', python: 'python3', git: 'git', postgresql: 'postgresql', docker: 'docker.io', rust: 'rustc', go: 'golang', redis: 'redis-server', jq: 'jq', ripgrep: 'ripgrep', curl: 'curl' }
export function packageIdentifier(pkg: CatalogPackage, manager: string): string | undefined {
  if (manager === 'winget') return pkg.winget
  if (manager === 'macports') return ports[pkg.id]
  if (manager === 'apt') return apt[pkg.id]
  if (manager === 'homebrew' && pkg.id !== 'vscode') return pkg.command
  return undefined
}
