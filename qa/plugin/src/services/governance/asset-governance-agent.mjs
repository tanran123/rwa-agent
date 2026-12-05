import { createEvent, updateEventStatus } from '../events/event-store.mjs'
import { addAgentRun, createTask, updateTask } from '../workflow/task-store.mjs'
import { buildContextPack } from '../workflow/context-pack.mjs'
import { evaluateCaseGate, evaluateTestpointGate } from '../../domain/quality-gates.mjs'
import { syncGovernanceTasks } from './governance-task-service.mjs'

/**
 * P1 deterministic Asset Governance Agent.
 *
 * It inspects assets, writes event/task/run/quality-gate metadata, and returns a
 * report. It never changes requirement/testpoint/case content.
 *
 * A caller may pass an existing event (the scheduler does this) so one scan has
 * exactly one event. A manual scan creates its own event with a timestamp, so
 * two manual runs are distinct events instead of piling tasks onto one event.
 */
export function runAssetGovernance(store, { module = 'M01', maxCases = 50, event: providedEvent } = {}) {
  const event = providedEvent || createEvent(store, {
    type: 'SCHEDULED_SCAN',
    source: 'asset-governance-agent',
    module,
    payload: {
      scan: 'asset-governance',
      module,
      trigger: 'manual',
      at: new Date().toISOString(),
    },
  })
  const context = buildContextPack(store, event, { maxCases })
  const task = createTask(store, {
    agentType: 'asset-governance',
    eventId: event.eventId,
    contextHash: context.contextHash,
    inputContextRef: 'ctx:' + context.contextId,
    sourceRefs: context.sourceRefs,
    status: 'AUTO',
  })

  const cases = (store.cases || []).filter((item) => item.module === module).slice(0, maxCases)
  const testpoints = (store.testpoints || []).filter((item) => item.module === module)
  const gates = [
    ...cases.map((item) => evaluateCaseGate(store, item)),
    ...testpoints.map((item) => evaluateTestpointGate(store, item)),
  ]
  if (!Array.isArray(store.qualityGates)) store.qualityGates = []
  store.qualityGates.push(...gates)

  const governance = syncGovernanceTasks(store, { module })
  const review = gates.filter((gate) => gate.decision !== 'CANDIDATE')
  const taskStatus = review.length ? 'REVIEW' : 'COMPLETED'
  updateTask(store, task.taskId, {
    status: taskStatus,
    qualityStatus: review.length ? 'REVIEW' : 'PASS',
    outputArtifactRef: 'artifact://governance/' + task.taskId,
  })
  const run = addAgentRun(store, {
    taskId: task.taskId,
    agentType: 'asset-governance',
    model: 'deterministic-p1',
    contextHash: context.contextHash,
    outputArtifactRef: 'artifact://governance/' + task.taskId,
    status: 'COMPLETED',
  })
  if (event.status !== 'DONE') updateEventStatus(store, event.eventId, 'DONE')
  return {
    event,
    task,
    run,
    module,
    counts: {
      cases: cases.length,
      testpoints: testpoints.length,
      candidate: gates.filter((gate) => gate.decision === 'CANDIDATE').length,
      review: review.length,
    },
    governance,
    findings: gates.map((gate) => ({
      targetType: gate.targetType,
      targetId: gate.targetId,
      decision: gate.decision,
      failedMandatory: gate.summary.mandatoryFailed,
      failed: gate.checks.filter((entry) => entry.status !== 'PASS').map((entry) => entry.id),
    })),
    gates,
  }
}
