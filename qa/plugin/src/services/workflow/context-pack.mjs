import { sha256, stableStringify } from '../../store-maintenance.mjs'

/**
 * Build a bounded context for one Agent task. It intentionally does not return
 * the whole store: only the event, its module, related assets and references.
 */
export function buildContextPack(store, event, { maxCases = 10, maxTestpoints = 20 } = {}) {
  const module = String((event && event.module) || (event && event.payload && event.payload.module) || '')
  const requirements = (store.requirements || []).filter((item) => !module || item.module === module)
  const testpoints = (store.testpoints || []).filter((item) => !module || item.module === module).slice(0, maxTestpoints)
  const cases = (store.cases || []).filter((item) => !module || item.module === module).slice(0, maxCases)
  const changes = (store.changes || []).filter((item) => (
    (event && event.commit && item.commit === event.commit)
    || (event && event.payload && event.payload.changeId && item.changeId === event.payload.changeId)
  ))
  const sourceRefs = [
    event ? 'event:' + event.eventId : '',
    event && event.commit ? 'commit:' + event.commit : '',
    ...requirements.map((item) => 'requirement:' + item.id),
    ...testpoints.map((item) => 'testpoint:' + item.id),
    ...cases.map((item) => 'case:' + item.id),
  ].filter(Boolean)
  const payload = { event, module, requirements, testpoints, cases, changes, sourceRefs }
  return {
    contextId: 'CTX-' + sha256(stableStringify(payload)).slice(0, 16),
    contextHash: sha256(stableStringify(payload)),
    event,
    module,
    requirements,
    testpoints,
    cases,
    changes,
    sourceRefs,
    stats: {
      requirements: requirements.length,
      testpoints: testpoints.length,
      cases: cases.length,
      changes: changes.length,
    },
  }
}
