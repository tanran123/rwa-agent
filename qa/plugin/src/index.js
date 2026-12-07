import { defineTool } from '@deepseek-ai/dsh-tools'
import { registerWorkbenchRoutes, resolveCwd } from './workbench-api.mjs'
import {
  QaError,
  findStorePath,
  gitInfo,
  loadStore,
  mutateStore,
  readDiskSchemaVersion,
  readSafeQaEnv,
  storeSummary,
} from './store.mjs'
import {
  automateCase,
  caseReport,
  coverageGaps,
  createRequirement,
  generateCase,
  listCases,
  listRequirements,
  listTestpoints,
  proposeTestpoint,
  recordRun,
  reviewCase,
  reviewTestpoint,
  traceMatrix,
  updateCase,
  updateRequirement,
  updateTestpoint,
} from './domain.mjs'
import { createProposal, listProposals } from './proposals.mjs'
import { runAssetGovernance } from './services/governance/asset-governance-agent.mjs'
import { createCandidateBaseline } from './services/governance/baseline-service.mjs'
import { rememberCwd } from './runtime-context.mjs'
import { aiGenerate, aiSelection } from './services/ai/ai-adapter.mjs'
import { createTestBatch } from './services/assistant/test-batch-service.mjs'
import { appKnowledge } from './services/knowledge/app-knowledge.mjs'
import { attachAiResult, buildAiPlanPrompt } from './services/ai/test-task-service.mjs'
import { createScanScheduler, readScanConfig } from './services/workflow/scan-scheduler.mjs'

export const name = 'rwa-qa-manager'
export const inject = ['tools', 'workingDirectory', 'workspaceRegistry', 'llm', 'agentDefaultModel']

const VERSION = '0.7.0-p1.16'

const jsonOutput = {
  schema: { type: 'json' },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }],
}

const textOutput = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
}

const pStr = (description) => ({ type: 'string', description })
const pReqStr = (description) => ({ type: 'string', required: true, description })
const pArrStr = (description) => ({ type: 'array', items: { type: 'string' }, description })
const pReqArrStr = (description) => ({ type: 'array', items: { type: 'string' }, required: true, description })
const pArrJson = (description) => ({ type: 'array', items: { type: 'json' }, description })
const pReqArrJson = (description) => ({ type: 'array', items: { type: 'json' }, required: true, description })
const pJson = (description) => ({ type: 'json', description })
const pReqJson = (description) => ({ type: 'json', required: true, description })
const pEnum = (description, values) => ({ type: 'string', enum: values, description })
const pInt = (description) => ({ type: 'integer', description })

async function cwdOf(ctx, exec) {
  const service = ctx.workingDirectory
  if (service && typeof service.ensure === 'function' && exec && exec.agent) {
    try {
      return await service.ensure(exec.agent, exec.signal)
    } catch {
      // Fall through to the host process cwd.
    }
  }
  return process.cwd()
}

function parseJsonObject(value, label) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      // Fall through to the explicit error.
    }
  }
  throw new QaError('QA_JSON_OBJECT', label + ' 必须是 JSON 对象')
}

function checkAbort(exec) {
  if (exec && exec.signal && exec.signal.aborted) {
    const error = new Error('QA operation aborted')
    error.name = 'AbortError'
    throw error
  }
}

async function readStore(ctx, exec, fn) {
  checkAbort(exec)
  const cwd = await cwdOf(ctx, exec)
  rememberCwd(cwd)
  const store = loadStore(cwd)
  const result = await fn(store, cwd)
  checkAbort(exec)
  return result
}

async function writeStore(ctx, exec, fn, options = {}) {
  checkAbort(exec)
  const cwd = await cwdOf(ctx, exec)
  rememberCwd(cwd)
  const result = await mutateStore(cwd, (store) => fn(store, cwd), {
    source: 'agent',
    actor: 'agent',
    action: options.action || 'write',
    note: options.note || '',
  })
  checkAbort(exec)
  return result
}

function register(ctx, spec) {
  ctx.tools.register(defineTool(spec))
}

export function apply(ctx) {
  register(ctx, {
    name: 'rwa_qa_ping',
    description: 'Health check for the RWA QA Manager plugin. Returns ok plus the plugin version.',
    parameters: {},
    output: textOutput,
    async execute() {
      return 'rwa_qa_ping ok (rwa-qa-manager ' + VERSION + ')'
    },
  })

  register(ctx, {
    name: 'rwa_qa_ai_probe',
    description: 'Probe the DSH internal LLM adapter used by the QA platform. Tests several call shapes and returns events/finish/usage. No external service.',
    parameters: {},
    output: jsonOutput,
    async execute(_args, exec) {
      const selection = aiSelection(ctx)
      const sessionId = exec?.agent?.session?.id || exec?.agent?.sessionId || 'rwa-qa-manager'
      if (!selection || !selection.provider || !selection.model) {
        return { ok: false, error: 'DSH 默认模型未配置', selection: selection || null, sessionId }
      }
      const prompt = 'Reply with exactly: OK'
      const message = { role: 'user', content: [{ type: 'text', text: prompt }] }
      async function run(label, extra = {}) {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 30000)
        let text = ''
        const chunks = []
        try {
          for await (const chunk of ctx.llm.stream({
            provider: selection.provider,
            model: selection.model,
            messages: [message],
            maxTokens: 500,
            sessionId,
            ...extra,
            signal: controller.signal,
          })) {
            if (!chunk) continue
            chunks.push(chunk)
            if (chunk.type === 'text-delta') text += chunk.text || ''
            if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text') text += chunk.block.text || ''
          }
        } catch (error) {
          return { label, error: error.message || String(error), events: chunks.map((item) => item.type) }
        } finally {
          clearTimeout(timer)
        }
        const finish = chunks.find((item) => item.type === 'finish')
        const usage = chunks.find((item) => item.type === 'usage')
        return {
          label,
          text: text.trim(),
          events: chunks.map((item) => item.type),
          finish: finish ? { reason: finish.reason } : null,
          usage: usage ? usage.usage : null,
        }
      }
      const variants = [
        await run('default', { system: 'You are a health check. Reply with exactly: OK' }),
        await run('no-system'),
        await run('no-max-tokens', { system: 'You are a health check. Reply with exactly: OK', maxTokens: undefined }),
        await run('purpose-chat', { system: 'You are a health check. Reply with exactly: OK', purpose: 'chat' }),
      ]
      return { ok: variants.some((item) => item.text.toUpperCase().includes('OK')), selection, sessionId, variants }
    },
  })

  register(ctx, {
    name: 'rwa_qa_ai_test_create',
    description: 'Create an AI test task for a module using the DSH internal model for the task explanation and the existing deterministic batch planner. Does not execute or approve.',
    parameters: {
      module: pStr('Module id, default M01.'),
      mode: pStr('FORMAL_BATCH or DAILY_BATCH; default FORMAL_BATCH.'),
      prompt: pStr('Optional natural-language test goal.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      const module = String(args.module || 'M01')
      const mode = String(args.mode || 'FORMAL_BATCH')
      const prompt = String(args.prompt || '')
      const created = await writeStore(ctx, exec, (store) => {
        const batch = createTestBatch(store, { module, mode, prompt })
        batch.knowledge = appKnowledge(store, module)
        return { batch }
      }, { action: 'create_ai_task' })
      let result = null
      let error = ''
      try {
        result = await aiGenerate(ctx, {
          system: '你是 RWA 银行监管计量系统的测试规划助手。不要改变计划，不要声称已经执行测试，不要编造事实。',
          prompt: buildAiPlanPrompt(created.batch, created.batch.knowledge),
          maxTokens: 700,
          sessionId: exec?.agent?.session?.id || 'rwa-qa-manager',
        })
      } catch (err) {
        error = err instanceof Error ? err.message : String(err)
      }
      const updated = await writeStore(ctx, exec, (store) => {
        const batch = (store.testRequests || []).find((item) => item.requestId === created.batch.requestId)
        if (!batch) throw new QaError('QA_TEST_BATCH_NOT_FOUND', '测试任务不存在')
        attachAiResult(batch, result, prompt)
        if (error) batch.ai.error = error
        return { batch }
      }, { action: 'attach_ai_plan' })
      return updated
    },
  })

  register(ctx, {
    name: 'rwa_qa_project_inspect',
    description: 'Inspect the RWA QA project: module catalog, store path, Git state, safe QA environment facts and entity counts. Read-only.',
    parameters: {},
    output: jsonOutput,
    async execute(_args, exec) {
      return readStore(ctx, exec, (store, cwd) => ({
        plugin: { name, version: VERSION },
        project: store.project,
        modules: store.modules,
        storePath: findStorePath(cwd),
        schemaVersion: store.schemaVersion,
        diskSchemaVersion: readDiskSchemaVersion(cwd),
        git: gitInfo(cwd),
        qa: readSafeQaEnv(cwd),
        counts: storeSummary(store),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_module_list',
    description: 'List the RWA business modules from the QA store.',
    parameters: {},
    output: jsonOutput,
    async execute(_args, exec) {
      return readStore(ctx, exec, (store) => ({ modules: store.modules || [] }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_requirement_list',
    description: 'List requirements, optionally filtered by module or status.',
    parameters: {
      module: pStr('Module id, e.g. M01.'),
      status: pStr('Requirement status, e.g. DRAFT / PROPOSED / APPROVED.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store) => ({
        requirements: listRequirements(store, { module: args.module, status: args.status }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_requirement_create',
    description: 'Create a BR/FR/TR/NFR requirement in the QA store. Does not approve it; approval is a separate user-confirmed step.',
    parameters: {
      module: pReqStr('Module id, e.g. M01.'),
      type: pEnum('Requirement type.', ['BR', 'FR', 'TR', 'NFR']),
      title: pReqStr('Requirement title.'),
      description: pStr('Requirement description.'),
      business_reason: pStr('Why the requirement exists.'),
      acceptance_criteria: pArrStr('Given/When/Then or other verifiable acceptance criteria.'),
      priority: pEnum('Priority.', ['P0', 'P1', 'P2', 'P3']),
      source: pStr('Requirement source.'),
      parent_requirement_id: pStr('Parent requirement id.'),
      owner: pStr('Requirement owner.'),
      related_code: pArrStr('Related code paths.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        requirement: createRequirement(store, {
          module: args.module,
          type: args.type,
          title: args.title,
          description: args.description,
          businessReason: args.business_reason,
          acceptanceCriteria: args.acceptance_criteria,
          priority: args.priority,
          source: args.source,
          parentRequirementId: args.parent_requirement_id,
          owner: args.owner,
          relatedCode: args.related_code,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_requirement_approve',
    description: 'Disabled in 0.6.0-B: the agent cannot approve. APPROVED is reserved for the user confirmation flow in 0.6.0-C.',
    parameters: {
      requirement_id: pReqStr('Requirement id, e.g. M01-BR-001.'),
      approved_by: pReqStr('Must be user/human.'),
      approval_ref: pReqStr('Chat message id or other approval reference.'),
      reason: pStr('Approval reason.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute() {
      throw new QaError('QA_AGENT_APPROVAL_FORBIDDEN', '0.6.0-B 禁止 Agent 直接批准；APPROVED 只由本人在 0.6.0-C 确认流程中写入')
    },
  })

  const REQUIREMENT_PATCH_MAP = {
    title: 'title',
    description: 'description',
    type: 'type',
    priority: 'priority',
    business_reason: 'businessReason',
    acceptance_criteria: 'acceptanceCriteria',
    parent_requirement_id: 'parentRequirementId',
    owner: 'owner',
    related_code: 'relatedCode',
    source: 'source',
  }

  register(ctx, {
    name: 'rwa_qa_requirement_update',
    description: 'Update allowed requirement fields. Changing an approved requirement returns it to PROPOSED and records a new version.',
    parameters: {
      requirement_id: pReqStr('Requirement id, e.g. M01-BR-001.'),
      patch: pReqJson('Object with snake_case fields: title, description, type, priority, business_reason, acceptance_criteria, parent_requirement_id, owner, related_code, source.'),
      note: pStr('Change reason.'),
      updated_by: pStr('Who changed it.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      const patch = {}
      for (const [key, value] of Object.entries(parseJsonObject(args.patch, 'patch'))) {
        const target = REQUIREMENT_PATCH_MAP[key]
        if (!target) throw new QaError('QA_REQUIREMENT_PATCH_FIELD', '不允许更新的字段：' + key)
        patch[target] = value
      }
      return writeStore(ctx, exec, (store) => ({
        requirement: updateRequirement(store, {
          requirementId: args.requirement_id,
          patch,
          note: args.note,
          updatedBy: args.updated_by,
          expectedVersion: args.expected_version,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_testpoint_list',
    description: 'List test points, optionally filtered by module, status or dimension.',
    parameters: {
      module: pStr('Module id, e.g. M01.'),
      status: pStr('Test point status.'),
      dimension: pStr('Dimension, e.g. D01 or S01.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store) => ({
        testpoints: listTestpoints(store, {
          module: args.module,
          status: args.status,
          dimension: args.dimension,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_testpoint_propose',
    description: 'Propose a test point linked to one or more requirements. The test point starts as PROPOSED.',
    parameters: {
      module: pReqStr('Module id, e.g. M01.'),
      title: pReqStr('Test point title.'),
      objective: pStr('What this test point proves.'),
      scenario: pStr('Business scenario.'),
      dimension: pEnum('Test dimension.', [
        'D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D12',
        'S01', 'S02', 'S03', 'S04', 'S05', 'S06',
      ]),
      priority: pEnum('Priority.', ['P0', 'P1', 'P2', 'P3']),
      risk_level: pEnum('Risk level.', ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']),
      requirement_ids: pReqArrStr('Requirement ids this test point traces to.'),
      source_evidence: pArrStr('Page/API/code evidence paths.'),
      expected_coverage: pStr('Expected coverage description.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        testpoint: proposeTestpoint(store, {
          module: args.module,
          title: args.title,
          objective: args.objective,
          scenario: args.scenario,
          dimension: args.dimension,
          priority: args.priority,
          riskLevel: args.risk_level,
          requirementIds: args.requirement_ids,
          sourceEvidence: args.source_evidence,
          expectedCoverage: args.expected_coverage,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_testpoint_review',
    description: 'Mark a test point as REVIEWED after internal review. Still not executable until approved by the user.',
    parameters: {
      testpoint_id: pReqStr('Test point id, e.g. M01-TP-01.'),
      reviewed_by: pStr('Reviewer.'),
      note: pStr('Review note.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        testpoint: reviewTestpoint(store, {
          testpointId: args.testpoint_id,
          reviewedBy: args.reviewed_by,
          note: args.note,
          expectedVersion: args.expected_version,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_testpoint_approve',
    description: 'Disabled in 0.6.0-B: the agent cannot approve. APPROVED is reserved for the user confirmation flow in 0.6.0-C.',
    parameters: {
      testpoint_id: pReqStr('Test point id, e.g. M01-TP-01.'),
      approved_by: pReqStr('Must be user/human.'),
      approval_ref: pReqStr('Chat message id or other approval reference.'),
      note: pStr('Approval note.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute() {
      throw new QaError('QA_AGENT_APPROVAL_FORBIDDEN', '0.6.0-B 禁止 Agent 直接批准；APPROVED 只由本人在 0.6.0-C 确认流程中写入')
    },
  })

  const TESTPOINT_PATCH_MAP = {
    title: 'title',
    objective: 'objective',
    scenario: 'scenario',
    dimension: 'dimension',
    priority: 'priority',
    risk_level: 'riskLevel',
    requirement_ids: 'requirementIds',
    source_evidence: 'sourceEvidence',
    expected_coverage: 'expectedCoverage',
  }

  register(ctx, {
    name: 'rwa_qa_testpoint_update',
    description: 'Update allowed test point fields. Changing an approved test point returns it to REVIEWED and clears approval.',
    parameters: {
      testpoint_id: pReqStr('Test point id, e.g. M01-TP-01.'),
      patch: pReqJson('Object with snake_case fields: title, objective, scenario, dimension, priority, risk_level, requirement_ids, source_evidence, expected_coverage.'),
      note: pStr('Change reason.'),
      updated_by: pStr('Who changed it.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      const patch = {}
      for (const [key, value] of Object.entries(parseJsonObject(args.patch, 'patch'))) {
        const target = TESTPOINT_PATCH_MAP[key]
        if (!target) throw new QaError('QA_TESTPOINT_PATCH_FIELD', '不允许更新的字段：' + key)
        patch[target] = value
      }
      return writeStore(ctx, exec, (store) => ({
        testpoint: updateTestpoint(store, {
          testpointId: args.testpoint_id,
          patch,
          note: args.note,
          updatedBy: args.updated_by,
          expectedVersion: args.expected_version,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_case_list',
    description: 'List test cases, optionally filtered by module, status, priority or test point.',
    parameters: {
      module: pStr('Module id, e.g. M01.'),
      status: pStr('Case status.'),
      priority: pStr('Priority P0–P3.'),
      testpoint_id: pStr('Only cases linked to this test point.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store) => ({
        cases: listCases(store, {
          module: args.module,
          status: args.status,
          priority: args.priority,
          testpointId: args.testpoint_id,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_case_generate',
    description: 'Create a detailed test case from approved test points. The case starts as PROPOSED; review and user approval are separate steps.',
    parameters: {
      module: pReqStr('Module id, e.g. M01.'),
      title: pReqStr('Case title.'),
      objective: pReqStr('What this case proves.'),
      priority: pEnum('Priority.', ['P0', 'P1', 'P2', 'P3']),
      risk_level: pEnum('Risk level.', ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']),
      testpoint_ids: pReqArrStr('Approved test point ids.'),
      requirement_ids: pReqArrStr('Requirement ids.'),
      preconditions: pArrStr('Environment/data/precondition list.'),
      test_data: pArrJson('Test data items.'),
      steps: pReqArrJson('Execution steps. Each item should include n/action/expected.'),
      expected_results: pReqArrStr('Case-level expected results.'),
      assertions: pReqArrJson('Executable assertions. Each item should include id/layer/type/expected.'),
      test_layers: pReqArrStr('UI/API/DB/AGENT/CALC.'),
      evidence_requirements: pArrStr('screenshot/trace/api_summary/db_before_after/log.'),
      business_references: pArrStr('Regulatory clauses or rule references.'),
      case_id: pStr('Optional explicit case id.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        case: generateCase(store, {
          module: args.module,
          title: args.title,
          objective: args.objective,
          priority: args.priority,
          riskLevel: args.risk_level,
          testpointIds: args.testpoint_ids,
          requirementIds: args.requirement_ids,
          preconditions: args.preconditions,
          testData: args.test_data,
          steps: args.steps,
          expectedResults: args.expected_results,
          assertions: args.assertions,
          testLayers: args.test_layers,
          evidenceRequirements: args.evidence_requirements,
          businessReferences: args.business_references,
          caseId: args.case_id,
        }),
      }))
    },
  })

  const PATCH_MAP = {
    title: 'title',
    objective: 'objective',
    priority: 'priority',
    risk_level: 'riskLevel',
    preconditions: 'preconditions',
    test_data: 'testData',
    steps: 'steps',
    expected_results: 'expectedResults',
    assertions: 'assertions',
    test_layers: 'testLayers',
    requirement_ids: 'requirementIds',
    testpoint_ids: 'testpointIds',
    business_references: 'businessReferences',
    evidence_requirements: 'evidenceRequirements',
    automation_script_status: 'automationScriptStatus',
    source_change_id: 'sourceChangeId',
    blocked_reason: 'blockedReason',
    data_strategy: 'dataStrategy',
    cleanup: 'cleanup',
    dependencies: 'dependencies',
    known_issues: 'knownIssues',
  }

  register(ctx, {
    name: 'rwa_qa_case_update',
    description: 'Update allowed case fields. Changing an approved case invalidates its approval and returns it to REVIEWED.',
    parameters: {
      case_id: pReqStr('Case id, e.g. M01-TC-01.'),
      patch: pReqJson('Object with snake_case fields: title, objective, priority, risk_level, preconditions, test_data, steps, expected_results, assertions, test_layers, requirement_ids, testpoint_ids, business_references, evidence_requirements, source_change_id, blocked_reason.'),
      note: pStr('Change reason.'),
      updated_by: pStr('Who changed it.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      const patch = {}
      for (const [key, value] of Object.entries(parseJsonObject(args.patch, 'patch'))) {
        const target = PATCH_MAP[key]
        if (!target) throw new QaError('QA_CASE_PATCH_FIELD', '不允许更新的字段：' + key)
        patch[target] = value
      }
      return writeStore(ctx, exec, (store) => ({
        case: updateCase(store, {
          caseId: args.case_id,
          patch,
          note: args.note,
          updatedBy: args.updated_by,
          expectedVersion: args.expected_version,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_case_review',
    description: 'Mark a case as REVIEWED. Fails when required case fields are missing.',
    parameters: {
      case_id: pReqStr('Case id, e.g. M01-TC-01.'),
      reviewed_by: pStr('Reviewer.'),
      note: pStr('Review note.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        case: reviewCase(store, {
          caseId: args.case_id,
          reviewedBy: args.reviewed_by,
          note: args.note,
          expectedVersion: args.expected_version,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_case_approve',
    description: 'Disabled in 0.6.0-B: the agent cannot approve. APPROVED is reserved for the user confirmation flow in 0.6.0-C.',
    parameters: {
      case_id: pReqStr('Case id, e.g. M01-TC-01.'),
      approved_by: pReqStr('Must be user/human.'),
      approval_ref: pReqStr('Chat message id or other approval reference.'),
      note: pStr('Approval note.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute() {
      throw new QaError('QA_AGENT_APPROVAL_FORBIDDEN', '0.6.0-B 禁止 Agent 直接批准；APPROVED 只由本人在 0.6.0-C 确认流程中写入')
    },
  })

  register(ctx, {
    name: 'rwa_qa_case_automate',
    description: 'Register an existing automation script for an approved case. The script must be a file inside the workspace. Sets status AUTOMATED.',
    parameters: {
      case_id: pReqStr('Case id, e.g. M01-TC-01.'),
      automation_script: pReqStr('Repo-relative script path, e.g. qa/tests/e2e/module01-exposure.spec.js.'),
      automation_selector: pJson('Optional selector, e.g. {type:"tag", value:"@M01-TC-01"}.'),
      note: pStr('Registration note.'),
      expected_version: pInt('Optional expected version; conflict returns QA_VERSION_CONFLICT.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store, cwd) => ({
        case: automateCase(store, {
          caseId: args.case_id,
          automationScript: args.automation_script,
          automationSelector: args.automation_selector,
          note: args.note,
          expectedVersion: args.expected_version,
        }, { cwd }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_governance_scan',
    description: 'Run the deterministic P1 Asset Governance Agent for one module. Writes event/task/run/quality-gate metadata only; does not change asset content.',
    parameters: {
      module: pStr('Module id, default M01.'),
      max_cases: pInt('Max cases to inspect, default 50.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => {
        const report = runAssetGovernance(store, { module: args.module || 'M01', maxCases: args.max_cases || 50 })
        return {
          eventId: report.event.eventId,
          taskId: report.task.taskId,
          runId: report.run.runId,
          counts: report.counts,
          findings: report.findings,
        }
      }, { action: 'asset_governance_scan' })
    },
  })

  register(ctx, {
    name: 'rwa_qa_baseline_candidate',
    description: 'Create an immutable CANDIDATE baseline from passed quality gates. Never creates APPROVED or a confirmation record.',
    parameters: {
      module: pStr('Module id, default M01.'),
      label: pStr('Optional baseline label.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => {
        const result = createCandidateBaseline(store, { module: args.module || 'M01', label: args.label })
        return { baseline: result.baseline, items: result.items }
      }, { action: 'create_candidate_baseline' })
    },
  })

  register(ctx, {
    name: 'rwa_qa_proposal_create',
    description: 'Create an AI/manual edit proposal for a requirement, test point or case. The proposal does not change the live asset; the user must apply it in the workbench. Never writes APPROVED.',
    parameters: {
      target_type: pEnum('Target type.', ['requirement', 'testpoint', 'case']),
      target_id: pReqStr('Target id, e.g. M01-TC-01.'),
      patch: pReqJson('Snake_case patch fields accepted by the target update tool.'),
      rationale: pStr('Why this change is proposed.'),
      confidence: pEnum('Confidence.', ['CONFIRMED', 'INFERRED', 'UNKNOWN']),
      base_version: pInt('Optional base version; defaults to the current version.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        proposal: createProposal(store, {
          targetType: args.target_type,
          targetId: args.target_id,
          patch: parseJsonObject(args.patch, 'patch'),
          rationale: args.rationale,
          confidence: args.confidence,
          baseVersion: args.base_version,
          source: 'agent',
          createdBy: 'agent',
        }),
      }), { action: 'create_proposal' })
    },
  })

  register(ctx, {
    name: 'rwa_qa_proposal_list',
    description: 'List edit proposals (read-only). Filter by status, target type, target id or module.',
    parameters: {
      status: pEnum('Optional proposal status.', ['PROPOSED', 'APPLIED', 'REJECTED', 'SUPERSEDED']),
      target_type: pEnum('Optional target type.', ['requirement', 'testpoint', 'case']),
      target_id: pStr('Optional target id.'),
      module: pStr('Optional module id.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store) => ({
        items: listProposals(store, {
          status: args.status,
          targetType: args.target_type,
          targetId: args.target_id,
          module: args.module,
        }),
      }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_trace_matrix',
    description: 'Return the requirement → test point → case → automation trace matrix.',
    parameters: {
      module: pStr('Optional module id, e.g. M01.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store) => traceMatrix(store, { module: args.module }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_coverage_gaps',
    description: 'Return coverage gaps: requirement without test point, test point without case, case without automation, missing script, missing approval, stale approval, incomplete case fields.',
    parameters: {
      module: pStr('Optional module id, e.g. M01.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store, cwd) => coverageGaps(store, { module: args.module, cwd }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_case_report',
    description: 'Generate a Markdown quality report for one module or the whole store, including coverage metrics, trace matrix and gaps. Read-only.',
    parameters: {
      module: pStr('Optional module id, e.g. M01.'),
    },
    output: textOutput,
    async execute(args, exec) {
      return readStore(ctx, exec, (store, cwd) => caseReport(store, { module: args.module, cwd }))
    },
  })

  register(ctx, {
    name: 'rwa_qa_run_record',
    description: 'Record an execution summary in the QA store. This is a log entry, not a test executor.',
    parameters: {
      module: pReqStr('Module id, e.g. M01.'),
      run_id: pStr('Optional run id; generated when omitted.'),
      status: pEnum('Run status.', ['PASS', 'FAIL', 'BLOCKED', 'NOT_VERIFIED', 'NOT_RUN', 'NOT_IN_SCOPE']),
      passed: pInt('Passed case count.'),
      failed: pInt('Failed case count.'),
      blocked: pInt('Blocked case count.'),
      evidence: pStr('Evidence path.'),
      note: pStr('Run note.'),
    },
    output: jsonOutput,
    async execute(args, exec) {
      return writeStore(ctx, exec, (store) => ({
        run: recordRun(store, {
          module: args.module,
          runId: args.run_id,
          status: args.status,
          passed: args.passed,
          failed: args.failed,
          blocked: args.blocked,
          evidence: args.evidence,
          note: args.note,
        }),
      }))
    },
  })


  // Scheduled asset-governance scan. The timer is owned by the Host, so it is
  // disposed with this plugin and cannot keep the process alive. The scheduler
  // resolves its working directory from a scope that actually has
  // `workingDirectory`; the outer apply context may not expose it yet.
  let scheduler = null
  ctx.inject(['timer', 'workingDirectory'], (scoped) => {
    scheduler = createScanScheduler({
      resolveCwd: () => resolveCwd(scoped),
      config: readScanConfig(),
    })
    const dispose = scheduler.start(scoped.timer)
    return () => {
      dispose()
      scheduler.stop()
    }
  })

  // Read-only workbench API: only mounts when the Host serves webServer.
  registerWorkbenchRoutes(ctx, {
    get scheduler() {
      return scheduler
    },
  })
}