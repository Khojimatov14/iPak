import type { Dashboard } from '../lib/types'
import type { TranslationKey } from '../lib/translation-types'
interface PreviewPackage { name: string; descriptionKey: TranslationKey; category: string; command: string }
export const catalog: PreviewPackage[] = [
  { name: 'Node.js', descriptionKey: 'catalog.node.description', category: 'Development', command: 'node' },
  { name: 'Python', descriptionKey: 'catalog.python.description', category: 'Development', command: 'python' },
  { name: 'Git', descriptionKey: 'catalog.git.description', category: 'Essentials', command: 'git' },
  { name: 'PostgreSQL', descriptionKey: 'catalog.postgresql.description', category: 'Databases', command: 'postgresql' },
  { name: 'Docker', descriptionKey: 'catalog.docker.description', category: 'Development', command: 'docker' },
  { name: 'Rust', descriptionKey: 'catalog.rust.description', category: 'Development', command: 'rust' },
  { name: 'Go', descriptionKey: 'catalog.go.description', category: 'Development', command: 'go' },
  { name: 'Redis', descriptionKey: 'catalog.redis.description', category: 'Databases', command: 'redis' },
  { name: 'jq', descriptionKey: 'catalog.jq.description', category: 'Utilities', command: 'jq' },
  { name: 'ripgrep', descriptionKey: 'catalog.ripgrep.description', category: 'Utilities', command: 'ripgrep' },
  { name: 'Visual Studio Code', descriptionKey: 'catalog.vscode.description', category: 'Essentials', command: 'visual-studio-code' },
  { name: 'curl', descriptionKey: 'catalog.curl.description', category: 'Essentials', command: 'curl' },
  { name: 'Tree', descriptionKey: 'catalog.tree.description', category: 'Utilities', command: 'tree' },
  { name: 'wget', descriptionKey: 'catalog.wget.description', category: 'Utilities', command: 'wget' },
  { name: 'htop', descriptionKey: 'catalog.htop.description', category: 'Utilities', command: 'htop' },
  { name: 'tmux', descriptionKey: 'catalog.tmux.description', category: 'Development', command: 'tmux' },
  { name: 'Neovim', descriptionKey: 'catalog.neovim.description', category: 'Development', command: 'neovim' },
  { name: 'FFmpeg', descriptionKey: 'catalog.ffmpeg.description', category: 'Utilities', command: 'ffmpeg' },
  { name: 'SQLite', descriptionKey: 'catalog.sqlite.description', category: 'Databases', command: 'sqlite' },
  { name: 'CMake', descriptionKey: 'catalog.cmake.description', category: 'Development', command: 'cmake' },
  { name: 'Ninja', descriptionKey: 'catalog.ninja.description', category: 'Development', command: 'ninja' },
  { name: 'fzf', descriptionKey: 'catalog.fzf.description', category: 'Utilities', command: 'fzf' },
  { name: 'bat', descriptionKey: 'catalog.bat.description', category: 'Utilities', command: 'bat' },
  { name: 'GitHub CLI', descriptionKey: 'catalog.gh.description', category: 'Development', command: 'gh' },
  { name: 'fd', descriptionKey: 'catalog.fd.description', category: 'Utilities', command: 'fd' },
  { name: 'eza', descriptionKey: 'catalog.eza.description', category: 'Utilities', command: 'eza' },
  { name: 'Starship', descriptionKey: 'catalog.starship.description', category: 'Utilities', command: 'starship' },
  { name: 'yq', descriptionKey: 'catalog.yq.description', category: 'Utilities', command: 'yq' },
  { name: 'Pandoc', descriptionKey: 'catalog.pandoc.description', category: 'Utilities', command: 'pandoc' },
  { name: 'Zstandard', descriptionKey: 'catalog.zstd.description', category: 'Utilities', command: 'zstd' },
  { name: 'rsync', descriptionKey: 'catalog.rsync.description', category: 'Utilities', command: 'rsync' },
  { name: 'fish', descriptionKey: 'catalog.fish.description', category: 'Development', command: 'fish' },
  { name: 'Zsh', descriptionKey: 'catalog.zsh.description', category: 'Development', command: 'zsh' },
  { name: 'OpenSSL', descriptionKey: 'catalog.openssl.description', category: 'Utilities', command: 'openssl' },
  { name: 'ImageMagick', descriptionKey: 'catalog.imagemagick.description', category: 'Utilities', command: 'imagemagick' },
  { name: 'ncdu', descriptionKey: 'catalog.ncdu.description', category: 'Utilities', command: 'ncdu' },
]
export const previewDashboard: Dashboard = { platform: 'macos', arch: 'aarch64', scannedAt: Date.now() / 1000, managers: [{ id: 'homebrew', name: 'Homebrew', available: true, version: 'Preview connection', packageCount: 6, error: null }, { id: 'macports', name: 'MacPorts', available: false, version: null, packageCount: 0, error: null }], packages: [ ['git', '2.47.1'], ['node', '22.12.0'], ['python', '3.13.1'], ['go', '1.23.4'], ['jq', '1.7.1'], ['curl', '8.11.1'] ].map(([name, version]) => ({ id: `homebrew:${name}`, name, version, manager: 'homebrew' })) }

// Browser design fixtures only. Native metadata/links come from the Rust adapter registry.
export const previewManagerLinks: Record<string, string> = {
  homebrew: 'https://brew.sh/', macports: 'https://www.macports.org/install.php',
  apt: 'https://documentation.ubuntu.com/server/how-to/software/package-management/',
  winget: 'https://learn.microsoft.com/en-us/windows/package-manager/winget/', pip: 'https://pip.pypa.io/en/stable/installation/',
}
