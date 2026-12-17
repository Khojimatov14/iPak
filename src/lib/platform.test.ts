import { expect, it } from 'vitest'
import { archName, platformName } from './bridge'
it('uses platform-correct architecture names', () => { expect(archName('windows', 'aarch64')).toBe('ARM64'); expect(archName('macos', 'aarch64')).toBe('Apple Silicon'); expect(archName('linux', 'x86_64')).toBe('x64'); expect(platformName('windows')).toBe('Windows') })
