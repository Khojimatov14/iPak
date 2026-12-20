import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resilientDmgScript } from './dmg-unmount.mjs'

function fixture(forceFails=false) {
  // A shell function replaces hdiutil: these tests never touch real disk images.
  return `MAXIMUM_UNMOUNTING_ATTEMPTS=3
sleep() { :; }
hdiutil() {
  printf 'CALL:%s\n' "$*"
  if [[ "$2" == "-force" ]]; then return ${forceFails ? 16 : 0}; fi
  return 16
}
hdiutil_detach_retry() {
  unmounting_attempts=0
  until
    (( unmounting_attempts++ ))
    hdiutil detach "$1"
    exit_code=$?
    (( exit_code == 0 )) && break
    (( exit_code != 16 )) && exit "$exit_code"
  do
    (( unmounting_attempts == MAXIMUM_UNMOUNTING_ATTEMPTS )) && exit 16
    sleep $(( 1 * (2 ** unmounting_attempts) ))
  done
}
hdiutil_detach_retry /dev/fake-ipak-build-disk
`
}
test('busy image gets four normal attempts and a final scoped force-detach', () => {
  const result=spawnSync('bash',['-c',resilientDmgScript(fixture())],{encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  const calls=result.stdout.trim().split('\n')
  assert.equal(calls.length,5)
  assert.deepEqual(calls.slice(0,4),Array(4).fill('CALL:detach /dev/fake-ipak-build-disk'))
  assert.equal(calls[4],'CALL:detach -force /dev/fake-ipak-build-disk')
})
test('failed final detach still fails the build instead of reporting success', () => {
  const result=spawnSync('bash',['-c',resilientDmgScript(fixture(true))],{encoding:'utf8'})
  assert.equal(result.status,16)
})
test('a healthy detach completes immediately without using force', () => {
  const source=fixture().replace('  return 16\n}', '  return 0\n}')
  const result=spawnSync('bash',['-c',resilientDmgScript(source)],{encoding:'utf8'})
  assert.equal(result.status,0,result.stderr)
  assert.deepEqual(result.stdout.trim().split('\n'),['CALL:detach /dev/fake-ipak-build-disk'])
})
test('a non-busy error is preserved without retries or force', () => {
  const source=fixture().replace('  return 16\n}', '  return 5\n}')
  const result=spawnSync('bash',['-c',resilientDmgScript(source)],{encoding:'utf8'})
  assert.equal(result.status,5)
  assert.equal(result.stdout.trim().split('\n').length,1)
  assert.doesNotMatch(result.stdout,/-force/)
})
test('changed or ambiguous upstream helpers must be reviewed, not silently patched', () => {
  assert.throws(()=>resilientDmgScript('changed upstream script'),/Unsupported/)
  assert.throws(()=>resilientDmgScript(fixture()+fixture()),/Unsupported/)
})
