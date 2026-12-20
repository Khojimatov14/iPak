// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { workspaceStorage } from './workspace-storage'
import { activityLimit, loadActivities, saveActivities } from './activity-store'
it('restores dated history after reopening, bounds it and ignores malformed records', () => {
  const time = new Date('2026-12-20T12:00:00Z')
  saveActivities(Array.from({ length: activityLimit + 10 }, (_, i) => ({ id: String(i), kind: 'scan' as const, titleKey: 'activity.refreshed.title' as const, detailKey: 'activity.refreshed.description' as const, time })))
  expect(loadActivities()).toHaveLength(activityLimit); expect(loadActivities()[0].time).toEqual(time)
  workspaceStorage.write('activity', JSON.stringify([{ id: 'bad', time: 'invalid', kind: 'scan' }, { id: 'valid', time: time.toISOString(), kind: 'scan', titleKey: 'activity.refreshed.title' }]))
  expect(loadActivities().map(a => a.id)).toEqual(['valid'])
})
