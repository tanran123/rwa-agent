import crypto from 'node:crypto'
import { sha256, stableStringify } from '../../store-maintenance.mjs'

export const EVENT_TYPES = [
  'CODE_CHANGED',
  'REQUIREMENT_CHANGED',
  'REGULATION_CHANGED',
  'RULE_CONFIG_CHANGED',
  'DB_SCHEMA_CHANGED',
  'TEST_ASSET_CHANGED',
  'TEST_FAILED',
  'SCHEDULED_SCAN',
]

export const EVENT_STATUSES = ['NEW', 'PROCESSING', 'DONE', 'BLOCKED', 'FAILED', 'CANCELLED']

export function eventKey(input = {}) {
  return sha256(stableStringify({
    type: input.type || '',
    source: input.source || '',
    commit: input.commit || '',
    files: Array.isArray(input.files) ? input.files.slice().sort() : [],
    artifactRef: input.artifactRef || '',
    payloadHash: input.payloadHash || (input.payload ? sha256(stableStringify(input.payload)) : ''),
  }))
}

/**
 * Idempotent event creation. Callers should run this inside a store write
 * transaction; the function only mutates the passed store object.
 */
export function createEvent(store, input = {}) {
  const type = String(input.type || '')
  if (!EVENT_TYPES.includes(type)) throw new Error('unknown event type: ' + type)
  const key = eventKey(input)
  if (!Array.isArray(store.events)) store.events = []
  const existing = store.events.find((item) => item.eventKey === key)
  if (existing) return existing
  const event = {
    eventId: 'EVT-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    eventKey: key,
    type,
    source: String(input.source || 'manual'),
    module: String(input.module || ''),
    commit: String(input.commit || ''),
    files: Array.isArray(input.files) ? input.files.slice() : [],
    artifactRef: String(input.artifactRef || ''),
    payload: input.payload && typeof input.payload === 'object' ? input.payload : {},
    payloadHash: input.payloadHash || (input.payload ? sha256(stableStringify(input.payload)) : ''),
    status: 'NEW',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  store.events.push(event)
  return event
}

export function listEvents(store, { type, status, module } = {}) {
  return (store.events || []).filter((item) => (
    (!type || item.type === type)
    && (!status || item.status === status)
    && (!module || item.module === module)
  )).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

export function updateEventStatus(store, eventId, status) {
  if (!EVENT_STATUSES.includes(status)) throw new Error('unknown event status: ' + status)
  const event = (store.events || []).find((item) => item.eventId === eventId)
  if (!event) throw new Error('event not found: ' + eventId)
  event.status = status
  event.updatedAt = new Date().toISOString()
  return event
}
