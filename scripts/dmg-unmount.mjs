// Preserve create-dmg's device scoping and error checks. Only its own temporary
// image is retried; force-detach is a final fallback after ordinary retries.
export function resilientDmgScript(source) {
  const limit = 'MAXIMUM_UNMOUNTING_ATTEMPTS=3'
  const detach = 'hdiutil detach "$1"'
  if (source.split(limit).length !== 2 || source.split(detach).length !== 2) {
    throw Error('Unsupported create-dmg unmount helper; review the upstream script before building')
  }
  return source.replace(limit, 'MAXIMUM_UNMOUNTING_ATTEMPTS=5').replace(detach,
    `if (( unmounting_attempts == MAXIMUM_UNMOUNTING_ATTEMPTS )); then
      hdiutil detach -force "$1"
    else
      hdiutil detach "$1"
    fi`)
}
