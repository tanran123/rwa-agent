import crypto from 'node:crypto'

export const TASK_STATUSES = ['AUTO', 'REVIEW', 'BLOCKED', 'FAILED', 'COMPLETED', 'CANCELLED']
export const AGENT_TYPES = [
  'orchestrator',
  'requirement-analysis',
  'code-analysis',
  'regulatory-knowledge',
  'test-design',
  'asset-governance',
  'automation',
  'quality-analysis',
  'qa-learning',
]

export function createTask(store, input = {}) {
  const agentType = String(input.agentType || 'orchestrator')
  if (!AGENT_TYPES.includes(agentType)) throw new Error('unknown agent type: ' + agentType)
  if (!Array.isArray(store.agentTasks)) store.agentTasks = []
  const task = {
    taskId: 'TASK-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    parentTaskId: input.parentTaskId || null,
    agentType,
    eventId: input.eventId || '',
    inputContextRef: input.inputContextRef || '',
    contextHash: input.contextHash || '',
    outputArtifactRef: input.outputArtifactRef || '',
    sourceRefs: Array.isArray(input.sourceRefs) ? input.sourceRefs.slice() : [],
    status: TASK_STATUSES.includes(input.status) ? input.status : 'AUTO',
    qualityStatus: input.qualityStatus || '',
    createdAt: new Date().toISOString(),
    completedAt: '',
    error: '',
  }
  store.agentTasks.push(task)
  return task
}

export function updateTask(store, taskId, patch = {}) {
  const task = (store.agentTasks || []).find((item) => item.taskId === taskId)
  if (!task) throw new Error('task not found: ' + taskId)
  const allowed = ['status', 'qualityStatus', 'outputArtifactRef', 'sourceRefs', 'error', 'completedAt']
  for (const key of allowed) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) task[key] = patch[key]
  }
  if (patch.status && TASK_STATUSES.includes(patch.status) && ['COMPLETED', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(patch.status)) {
    task.completedAt = task.completedAt || new Date().toISOString()
  }
  return task
}

export function listTasks(store, { status, agentType, eventId } = {}) {
  return (store.agentTasks || []).filter((item) => (
    (!status || item.status === status)
    && (!agentType || item.agentType === agentType)
    && (!eventId || item.eventId === eventId)
  )).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

export function addAgentRun(store, input = {}) {
  if (!Array.isArray(store.agentRuns)) store.agentRuns = []
  const run = {
    runId: 'AGENTRUN-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    taskId: input.taskId || '',
    agentType: input.agentType || '',
    model: input.model || '',
    contextHash: input.contextHash || '',
    outputArtifactRef: input.outputArtifactRef || '',
    status: input.status || 'COMPLETED',
    startedAt: input.startedAt || new Date().toISOString(),
    endedAt: input.endedAt || new Date().toISOString(),
    error: input.error || '',
  }
  store.agentRuns.push(run)
  return run
}
