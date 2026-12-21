import { brandIcons } from './brand-icons'

// Exact aliases only: never infer a brand from an arbitrary substring or display name.
const groups: Record<string, string[]> = {
  nodedotjs: ['node', 'nodejs', 'openjs.nodejs', 'openjs.nodejs.lts'],
  python: ['python', 'python3'], rust: ['rust', 'rustc', 'rustup', 'rustlang.rustup'],
  go: ['go', 'golang', 'golang-go', 'golang.go'], git: ['git', 'git.git'],
  postgresql: ['postgresql'], redis: ['redis', 'redis-server'], docker: ['docker', 'docker.io', 'docker-desktop', 'docker.dockerdesktop'],
  neovim: ['neovim', 'neovim.neovim'], ffmpeg: ['ffmpeg', 'gyan.ffmpeg'], sqlite: ['sqlite', 'sqlite3'],
  cmake: ['cmake', 'kitware.cmake'], curl: ['curl', 'curl.curl'], github: ['gh', 'github.cli'],
  starship: ['starship', 'starship.starship'], openssl: ['openssl', 'openssl3'],
  tmux: ['tmux'], fishshell: ['fish'], zsh: ['zsh'], gnubash: ['bash'],
  vim: ['vim'], gnuemacs: ['emacs'], npm: ['npm'], pnpm: ['pnpm'], yarn: ['yarn'],
  deno: ['deno', 'denoland.deno'], bun: ['bun', 'oven-sh.bun'], ruby: ['ruby'], php: ['php'],
  kotlin: ['kotlin'], swift: ['swift'], dart: ['dart'], lua: ['lua'], zig: ['zig'],
  mysql: ['mysql', 'mysql-server'], mariadb: ['mariadb', 'mariadb-server'], mongodb: ['mongodb', 'mongodb-community'],
  nginx: ['nginx'], caddy: ['caddy'], kubernetes: ['kubernetes', 'kubernetes-cli', 'kubectl', 'kubernetes.kubectl'],
  helm: ['helm', 'helm.helm'], terraform: ['terraform', 'hashicorp.terraform'], ansible: ['ansible'],
  vlcmediaplayer: ['vlc', 'videolan.vlc'], firefox: ['firefox', 'mozilla.firefox'], googlechrome: ['google-chrome', 'google-chrome-stable', 'google.chrome'],
  uv: ['uv', 'astral-sh.uv'], poetry: ['poetry', 'python-poetry'],
  code: ['visual-studio-code', 'code', 'microsoft.visualstudiocode'],
  terminal: ['microsoft.windowsterminal'], tools: ['microsoft.powertoys', 'build-essential', 'autoconf', 'automake', 'libtool'],
  json: ['jq', 'jqlang.jq', 'yq'], search: ['ripgrep', 'burntsushi.ripgrep.msvc', 'fd', 'fd-find', 'sharkdp.fd', 'fzf', 'junegunn.fzf'],
  tree: ['tree', 'eza'], download: ['wget'], activity: ['htop', 'btop'], file: ['bat', 'sharkdp.bat'],
  build: ['ninja', 'ninja-build', 'ninja-build.ninja', 'pkgconf', 'pkgconfig', 'pkg-config'],
  archive: ['zip', 'unzip', 'xz', 'xz-utils', 'zstd', '7zip.7zip'], sync: ['rsync'],
  image: ['imagemagick', 'imagemagick7'], document: ['pandoc'], shield: ['gnupg', 'gnupg2'], disk: ['ncdu'],
}
const aliases = new Map(Object.entries(groups).flatMap(([icon, ids]) => ids.map(id => [id, icon] as const)))
const versioned = new Set(['python', 'node', 'nodejs', 'postgresql', 'ruby', 'php', 'lua', 'mysql', 'mariadb', 'mongodb-community', 'openssl'])
export function packageIcon(manager: string, packageId: string): { icon: string; color: string } {
  let id = packageId.toLowerCase()
  if (manager === 'apt') id = id.replace(/:(amd64|arm64|i386|armhf|all)$/, '')
  let icon = aliases.get(id)
  // Runtime versions are recognized only within the native manager's naming convention.
  if (!icon && ['homebrew', 'macports', 'apt'].includes(manager)) {
    const match = id.match(/^([a-z-]+)(?:@\d+(?:\.\d+)*|\d+(?:\.\d+)*)$/)
    if (match && versioned.has(match[1])) icon = aliases.get(match[1])
  }
  if (!icon && manager === 'winget' && /^python\.python\.3\.\d+$/.test(id)) icon = 'python'
  icon ??= 'package'
  return { icon, color: icon in brandIcons ? brandIcons[icon as keyof typeof brandIcons].color : '#9b83c7' }
}
