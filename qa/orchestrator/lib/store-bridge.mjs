import { loadStore, mutateStore } from '../../plugin/src/store.mjs'

export function readStore(root) {
  return loadStore(root)
}

export function writeStore(root, fn, meta = {}) {
  return mutateStore(root, fn, {
    source: 'orchestrator',
    actor: 'orchestrator',
    ...meta,
  })
}

function dayKey() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '')
}

export function nextTaskId(store) {
  const day = dayKey()
  const key = 'qaTask:' + day
  store.counters = store.counters || {}
  store.counters[key] = (store.counters[key] || 0) + 1
  return 'QAT-' + day + '-' + String(store.counters[key]).padStart(4, '0')
}

export function nextDefectId(store) {
  const day = dayKey()
  const key = 'qaDefect:' + day
  store.counters = store.counters || {}
  store.counters[key] = (store.counters[key] || 0) + 1
  return 'DEF-' + day + '-' + String(store.counters[key]).padStart(4, '0')
}

export function addTaskEvent(store, taskId, { phase = '', type = 'STATE', message = '', actor = 'orchestrator', evidenceRef = '' } = {}) {
  if (!Array.isArray(store.qaTaskEvents)) store.qaTaskEvents = []
  const event = {
    eventId: 'QATE-' + Date.now().toString(36) + '-' + Math.random().toString(16).slice(2, 6),
    taskId,
    at: new Date().toISOString(),
    phase,
    type,
    message,
    actor,
    evidenceRef,
  }
  store.qaTaskEvents.push(event)
  return event
}

export function findTask(store, taskId) {
  return (store.qaTasks || []).find((item) => item.taskId === taskId) || null
}

export function findDefect(store, defectId) {
  return (store.defects || []).find((item) => item.defectId === defectId) || null
}
