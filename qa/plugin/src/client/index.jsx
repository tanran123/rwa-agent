import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { labelOf } from './lib/labels.js'

/** The Host route prefix, document-relative for sub-path deployments. */
const API = 'api/rwa-qa'
const PAGE_SIZE = 25

export const inject = ['slots']

const SECTIONS = [
  ['home', '工作台首页'],
  ['start', '开始检查'],
  ['changes', '修改影响检查'],
  ['scope', '功能与检查范围'],
  ['issues', '问题跟踪'],
  ['reports', '检查报告'],
  ['settings', '系统设置'],
]

const ASSET_TABS = [
  ['requirements', '需求'],
  ['testpoints', '测试点'],
  ['cases', '测试案例'],
  ['trace', '对应关系'],
  ['gaps', '待完善问题'],
]

function normalizeTab(tab) {
  if (!tab) return 'ops'
  if (tab === 'overview') return 'ops'
  if (tab === 'governance' || tab === 'm01' || tab === 'tasks') return 'start'
  if (tab === 'proposals') return 'changes'
  if (tab === 'report' || tab === 'executions' || tab === 'quality') return 'reports'
  if (tab === 'assets') return 'scope'
  return tab
}

function sectionOfTab(tab) {
  if (['requirements', 'testpoints', 'cases', 'trace', 'gaps', 'scope'].includes(tab)) return 'scope'
  if (['governance', 'm01', 'tasks', 'start'].includes(tab)) return 'start'
  if (tab === 'proposals') return 'changes'
  if (['report', 'reports', 'executions', 'quality'].includes(tab)) return 'reports'
  if (tab === 'issues') return 'issues'
  if (tab === 'settings') return 'settings'
  if (tab === 'overview' || tab === 'ops') return 'home'
  return tab
}

const STATUS_OPTIONS = ['PROPOSED', 'REVIEWED', 'APPROVED', 'AUTOMATED', 'DEPRECATED', 'BLOCKED']
const PRIORITIES = ['P0', 'P1', 'P2', 'P3']
const DIMENSIONS = ['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D12', 'S01', 'S02', 'S03', 'S04', 'S05', 'S06']

const FIELD_LABELS = {
  objective: '测试目标',
  riskLevel: '风险等级',
  preconditions: '前置条件',
  testData: '测试数据',
  steps: '测试步骤',
  expectedResults: '预期结果',
  assertions: '断言',
  testLayers: '测试层',
  evidenceRequirements: '证据要求',
  businessReferences: '业务依据',
  testpointIds: '测试点关联',
  requirementIds: '需求关联',
  acceptanceCriteria: '验收标准',
  description: '需求描述',
  scenario: '业务场景',
  dimension: '测试维度',
  sourceEvidence: '来源证据',
  expectedCoverage: '预期覆盖',
}

function fieldLabel(name) {
  return FIELD_LABELS[name] || name
}

function fieldList(names) {
  return (Array.isArray(names) ? names : []).map(fieldLabel).join('、')
}

const M01_GROUP_HELP = {
  requirements: '需求是否有验收标准，并且有本人确认记录。',
  testpoints: '测试点是否补齐测试目标、业务场景、维度、风险、来源证据。',
  cases: '案例是否补齐执行所需字段：目标、前置、数据、步骤、预期、断言、证据、业务依据。',
  links: '17 个 M01 案例中，有多少已经关联到测试点；2/17 表示只有 2 条已关联，其余 15 条未关联。',
  confirmations: '已批准的需求/测试点/案例中，有多少有本人确认记录。',
  gaps: 'M01 当前 20 条状态型缺口；不是全部治理工作量。',
  'new-testpoints': 'v2 建议新增的 TP-19～22 是否已经入库。',
  decisions: '6 个业务口径需要你确认，确认后才能写预期结果。',
}

const STATUS_COLORS = {
  DRAFT: 'idle',
  PROPOSED: 'idle',
  UNDER_REVIEW: 'warn',
  REVIEWED: 'accent',
  APPROVED: 'ok',
  AUTOMATED: 'ok',
  AUTO: 'accent',
  REVIEW: 'warn',
  COMPLETED: 'ok',
  CANDIDATE: 'accent',
  APPROVED_BASELINE: 'ok',
  OPEN: 'warn',
  CLOSED: 'ok',
  TRANSFERRED: 'accent',
  DEPRECATED: 'idle',
  REJECTED: 'err',
  BLOCKED: 'warn',
  PASS: 'ok',
  FAIL: 'err',
  NOT_VERIFIED: 'warn',
  NOT_RUN: 'idle',
  NOT_IN_SCOPE: 'idle',
}

async function getJson(path) {
  const response = await fetch(API + path, { cache: 'no-store', credentials: 'same-origin' })
  const text = await response.text()
  let body = null
  try { body = text ? JSON.parse(text) : null } catch { body = { error: { message: text } } }
  if (!response.ok || !body || body.ok !== true) {
    const message = body && body.error && body.error.message ? body.error.message : 'HTTP ' + response.status
    throw new Error(message)
  }
  return body.data
}

async function writeJson(path, method, body) {
  const response = await fetch(API + path, {
    method,
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-rwa-qa-write': '1' },
    body: JSON.stringify(body || {}),
  })
  const text = await response.text()
  let payload = null
  try { payload = text ? JSON.parse(text) : null } catch { payload = { error: { message: text } } }
  if (!response.ok || !payload || payload.ok !== true) {
    const info = payload && payload.error ? payload.error : {}
    const error = new Error(info.message || 'HTTP ' + response.status)
    error.code = info.code || ''
    error.details = info.details
    error.status = response.status
    throw error
  }
  return payload.data
}

function listQuery({ module, q, status, priority, dimension, sort, page, limit = PAGE_SIZE }) {
  const params = new URLSearchParams()
  if (module) params.set('module', module)
  if (q) params.set('q', q)
  if (status) params.set('status', status)
  if (priority) params.set('priority', priority)
  if (dimension) params.set('dimension', dimension)
  if (sort) params.set('sort', sort)
  params.set('limit', String(limit))
  params.set('offset', String((page || 0) * limit))
  return '?' + params.toString()
}

function moduleQuery(module) {
  return module ? '?module=' + encodeURIComponent(module) : ''
}

function readHash() {
  const raw = window.location.hash.replace(/^#\/?/, '')
  if (!raw.startsWith('rwa-qa')) return {}
  const index = raw.indexOf('?')
  const params = new URLSearchParams(index >= 0 ? raw.slice(index + 1) : '')
  return {
    module: params.get('module') || '',
    tab: params.get('tab') || '',
    q: params.get('q') || '',
    status: params.get('status') || '',
    priority: params.get('priority') || '',
    dimension: params.get('dimension') || '',
    sort: params.get('sort') || '',
    page: Number(params.get('page') || 0) || 0,
    id: params.get('id') || '',
  }
}

function writeHash(state) {
  const params = new URLSearchParams()
  if (state.module) params.set('module', state.module)
  if (state.tab && state.tab !== 'overview') params.set('tab', state.tab)
  if (state.q) params.set('q', state.q)
  if (state.status) params.set('status', state.status)
  if (state.priority) params.set('priority', state.priority)
  if (state.dimension) params.set('dimension', state.dimension)
  if (state.sort && state.sort !== 'updatedAt') params.set('sort', state.sort)
  if (state.page) params.set('page', String(state.page))
  if (state.id) params.set('id', state.id)
  const next = '#rwa-qa' + (params.toString() ? '?' + params.toString() : '')
  if (window.location.hash !== next) window.history.replaceState(null, '', next)
}

function statusTone(value) {
  return STATUS_COLORS[value] || 'idle'
}

function Status({ value }) {
  return <span className={'rqa-status rqa-' + statusTone(value)}>{labelOf(value)}</span>
}

function Empty({ children }) {
  return <div className="rqa-empty">{children || '没有数据'}</div>
}

function Loading() {
  return <div className="rqa-empty">正在读取 QA 数据…</div>
}

function Section({ title, children }) {
  if (!children) return null
  return (
    <section className="rqa-section">
      <h4>{title}</h4>
      {children}
    </section>
  )
}

function KeyValue({ label, children }) {
  return (
    <div className="rqa-kv">
      <span>{label}</span>
      <div>{children == null || children === '' ? '—' : children}</div>
    </div>
  )
}

function Chips({ values, onPick }) {
  const list = Array.isArray(values) ? values : []
  if (!list.length) return <span className="rqa-muted">—</span>
  return (
    <span className="rqa-chips">
      {list.map((item) => (
        <button type="button" className="rqa-chip" key={item} onClick={() => onPick && onPick(item)}>
          {item}
        </button>
      ))}
    </span>
  )
}

function entityTypeFromId(id) {
  if (/-TC-|-\SC-/.test(id)) return 'case'
  if (/-TP-/.test(id)) return 'testpoint'
  if (/-BR-|-FR-|-TR-|-NFR-/.test(id)) return 'requirement'
  return ''
}

function Kpi({ label, value, tone }) {
  return (
    <div className="rqa-kpi">
      <div className="rqa-kpi-value" style={tone ? { color: 'var(--dsw-alias-' + tone + ')' } : undefined}>{value}</div>
      <div className="rqa-kpi-label">{label}</div>
    </div>
  )
}

function Progress({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0
  return (
    <div className="rqa-progress" title={done + '/' + total}>
      <div style={{ width: pct + '%' }} />
      <span>{done}/{total}</span>
    </div>
  )
}

function FilterBar({
  tab, q, setQ, status, setStatus, priority, setPriority, dimension, setDimension,
  sort, setSort, total, page, setPage,
}) {
  const showStatus = ['requirements', 'testpoints', 'cases'].includes(tab)
  const showPriority = ['requirements', 'testpoints', 'cases'].includes(tab)
  const showDimension = tab === 'testpoints'
  return (
    <div className="rqa-filter">
      <input
        className="rqa-input"
        value={q}
        onChange={(event) => { setQ(event.target.value); setPage(0) }}
        placeholder="搜索 ID / 标题 / 目标"
      />
      {showStatus ? (
        <select className="rqa-select" value={status} onChange={(event) => { setStatus(event.target.value); setPage(0) }}>
          <option value="">全部状态</option>
          {STATUS_OPTIONS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      ) : null}
      {showPriority ? (
        <select className="rqa-select" value={priority} onChange={(event) => { setPriority(event.target.value); setPage(0) }}>
          <option value="">全部优先级</option>
          {PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      ) : null}
      {showDimension ? (
        <select className="rqa-select" value={dimension} onChange={(event) => { setDimension(event.target.value); setPage(0) }}>
          <option value="">全部维度</option>
          {DIMENSIONS.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      ) : null}
      <select className="rqa-select" value={sort} onChange={(event) => { setSort(event.target.value); setPage(0) }}>
        <option value="updatedAt">按更新时间</option>
        <option value="priority">按优先级</option>
        <option value="id">按 ID</option>
      </select>
      <span className="rqa-muted">{total} 条</span>
      <span className="rqa-spacer" />
      <button type="button" className="rqa-btn" disabled={page <= 0} onClick={() => setPage(Math.max(0, page - 1))}>上一页</button>
      <span className="rqa-muted">第 {page + 1} 页</span>
      <button type="button" className="rqa-btn" disabled={(page + 1) * PAGE_SIZE >= total} onClick={() => setPage(page + 1)}>下一页</button>
    </div>
  )
}

function linesFrom(value) {
  return Array.isArray(value) ? value.join('\n') : ''
}

function csvFrom(value) {
  return Array.isArray(value) ? value.join(', ') : ''
}

function parseLines(value) {
  return String(value || '').split('\n').map((item) => item.trim()).filter(Boolean)
}

function parseCsv(value) {
  return String(value || '').split(/[,\s]+/).map((item) => item.trim()).filter(Boolean)
}

function parseJsonArray(value, label) {
  try {
    const parsed = JSON.parse(String(value || '[]'))
    if (!Array.isArray(parsed)) throw new Error('not array')
    return parsed
  } catch {
    throw new Error(label + ' 必须是 JSON 数组')
  }
}

function valueText(value) {
  if (value == null) return '—'
  const textValue = typeof value === 'string' ? value : JSON.stringify(value)
  return textValue.length > 120 ? textValue.slice(0, 117) + '…' : textValue
}

function EditDrawer({ detail, onClose, onSaved }) {
  const item = detail.entity || {}
  const [form, setForm] = useState({
    title: item.title || '',
    priority: item.priority || 'P1',
    riskLevel: item.riskLevel || '',
    type: item.type || 'BR',
    description: item.description || '',
    businessReason: item.businessReason || '',
    acceptanceCriteria: linesFrom(item.acceptanceCriteria),
    objective: item.objective || '',
    scenario: item.scenario || '',
    dimension: item.dimension || '',
    sourceEvidence: linesFrom(item.sourceEvidence),
    expectedCoverage: item.expectedCoverage || '',
    preconditions: linesFrom(item.preconditions),
    testData: JSON.stringify(Array.isArray(item.testData) ? item.testData : [], null, 2),
    steps: JSON.stringify(Array.isArray(item.steps) ? item.steps : [], null, 2),
    expectedResults: linesFrom(item.expectedResults),
    assertions: JSON.stringify(Array.isArray(item.assertions) ? item.assertions : [], null, 2),
    testLayers: csvFrom(item.testLayers),
    evidenceRequirements: linesFrom(item.evidenceRequirements),
    businessReferences: linesFrom(item.businessReferences),
    testpointIds: csvFrom(item.testpointIds),
    requirementIds: csvFrom(item.requirementIds),
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  const save = async () => {
    setError('')
    if (!form.title.trim()) { setError('标题不能为空'); return }
    setSaving(true)
    try {
      const patch = { title: form.title.trim(), priority: form.priority }
      if (detail.type !== 'requirement' && form.riskLevel) patch.riskLevel = form.riskLevel
      if (detail.type === 'requirement') {
        patch.type = form.type
        patch.description = form.description
        patch.businessReason = form.businessReason
        patch.acceptanceCriteria = parseLines(form.acceptanceCriteria)
      }
      if (detail.type === 'testpoint') {
        patch.objective = form.objective
        patch.scenario = form.scenario
        if (form.dimension) patch.dimension = form.dimension
        patch.sourceEvidence = parseLines(form.sourceEvidence)
        patch.expectedCoverage = form.expectedCoverage
        if (form.requirementIds.trim()) patch.requirementIds = parseCsv(form.requirementIds)
      }
      if (detail.type === 'case') {
        patch.objective = form.objective
        patch.preconditions = parseLines(form.preconditions)
        patch.testData = parseJsonArray(form.testData, '测试数据')
        patch.steps = parseJsonArray(form.steps, '测试步骤')
        patch.expectedResults = parseLines(form.expectedResults)
        patch.assertions = parseJsonArray(form.assertions, '断言')
        patch.testLayers = parseCsv(form.testLayers)
        patch.evidenceRequirements = parseLines(form.evidenceRequirements)
        patch.businessReferences = parseLines(form.businessReferences)
        if (form.requirementIds.trim()) patch.requirementIds = parseCsv(form.requirementIds)
        if (form.testpointIds.trim()) patch.testpointIds = parseCsv(form.testpointIds)
      }
      const collection = detail.type === 'case' ? 'cases' : detail.type === 'testpoint' ? 'testpoints' : 'requirements'
      const data = await writeJson('/' + collection + '/' + item.id, 'PATCH', {
        patch,
        expectedVersion: item.version || 1,
        note: 'workbench edit',
      })
      onSaved(data, detail.type)
    } catch (err) {
      setError(err.code === 'QA_VERSION_CONFLICT'
        ? '内容已被其他操作更新，请关闭后刷新再改（不会覆盖别人的版本）'
        : err.message)
    } finally {
      setSaving(false)
    }
  }

  const field = (label, key, type = 'text', options = null) => (
    <label className="rqa-field" key={key}>
      <span>{label}</span>
      {type === 'textarea' ? (
        <textarea className="rqa-textarea" value={form[key]} onChange={(event) => set(key, event.target.value)} rows={3} />
      ) : type === 'select' ? (
        <select className="rqa-select" value={form[key]} onChange={(event) => set(key, event.target.value)}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : (
        <input className="rqa-input" value={form[key]} onChange={(event) => set(key, event.target.value)} />
      )}
    </label>
  )

  return (
    <div className="rqa-drawer-mask" onClick={onClose}>
      <aside className="rqa-drawer" onClick={(event) => event.stopPropagation()}>
        <header className="rqa-drawer-head">
          <div>
            <div className="rqa-mono rqa-muted">编辑 · {detail.type}</div>
            <h3>{item.id}</h3>
          </div>
          <button type="button" className="rqa-btn" onClick={onClose}>取消</button>
        </header>
        <div className="rqa-drawer-body">
          {error ? <div className="rqa-error">{error}</div> : null}
          <div className="rqa-form">
            {field('标题', 'title')}
            {field('优先级', 'priority', 'select', PRIORITIES.map((value) => ({ value, label: value })))}
            {detail.type !== 'requirement' ? field('风险等级', 'riskLevel', 'select', [{ value: '', label: '未设置' }, ...['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].map((value) => ({ value, label: value }))]) : null}
            {detail.type === 'requirement' ? (
              <>
                {field('需求类型', 'type', 'select', ['BR', 'FR', 'TR', 'NFR'].map((value) => ({ value, label: value })))}
                {field('需求描述', 'description', 'textarea')}
                {field('业务原因', 'businessReason', 'textarea')}
                {field('验收标准（一行一条）', 'acceptanceCriteria', 'textarea')}
              </>
            ) : null}
            {detail.type === 'testpoint' ? (
              <>
                {field('测试目标', 'objective', 'textarea')}
                {field('业务场景', 'scenario', 'textarea')}
                {field('测试维度', 'dimension', 'select', [{ value: '', label: '未设置' }, ...DIMENSIONS.map((value) => ({ value, label: value }))])}
                {field('来源证据（一行一条）', 'sourceEvidence', 'textarea')}
                {field('预期覆盖', 'expectedCoverage', 'textarea')}
                {field('关联需求（逗号分隔）', 'requirementIds')}
              </>
            ) : null}
            {detail.type === 'case' ? (
              <>
                {field('测试目标', 'objective', 'textarea')}
                {field('前置条件（一行一条）', 'preconditions', 'textarea')}
                {field('测试数据（JSON 数组）', 'testData', 'textarea')}
                {field('测试步骤（JSON 数组）', 'steps', 'textarea')}
                {field('预期结果（一行一条）', 'expectedResults', 'textarea')}
                {field('断言（JSON 数组）', 'assertions', 'textarea')}
                {field('测试层（逗号分隔，如 UI, API）', 'testLayers')}
                {field('证据要求（一行一条）', 'evidenceRequirements', 'textarea')}
                {field('业务依据（一行一条）', 'businessReferences', 'textarea')}
                {field('关联需求（逗号分隔）', 'requirementIds')}
                {field('关联测试点（逗号分隔）', 'testpointIds')}
              </>
            ) : null}
            <div className="rqa-form-actions">
              <button type="button" className="rqa-btn" onClick={save} disabled={saving}>{saving ? '保存中…' : '保存（不批准）'}</button>
              <span className="rqa-muted">保存只产生新版本/REVIEWED（如原为 APPROVED），不会写 APPROVED。</span>
            </div>
          </div>
        </div>
      </aside>
    </div>
  )
}

function ProposalsView({ proposals, onApply, onReject, onOpen, busy }) {
  if (!proposals || !proposals.length) {
    return <Empty>当前没有待处理建议。可在对话中让 Harness 生成修改建议，再回到这里逐条应用或拒绝。</Empty>
  }
  return (
    <div className="rqa-stack">
      <div className="rqa-hint">
        建议由 Harness 或人工生成；应用后只写入 REVIEWED，不会自动 APPROVED。逐条检查 Diff 再处理。
      </div>
      {proposals.map((proposal) => (
        <section className="rqa-card rqa-proposal" key={proposal.proposalId}>
          <div className="rqa-card-head">
            <div>
              <h3>{proposal.targetType} · {proposal.targetId}</h3>
              <div className="rqa-muted">{proposal.rationale || '无说明'} · 置信度 {proposal.confidence}</div>
            </div>
            <span className="rqa-status rqa-warn">{proposal.status}</span>
          </div>
          <table className="rqa-table">
            <thead><tr><th>字段</th><th>修改前</th><th>修改后</th></tr></thead>
            <tbody>
              {(proposal.diff || []).map((row) => (
                <tr key={row.field}>
                  <td className="rqa-mono">{row.field}</td>
                  <td className="rqa-mono">{valueText(row.before)}</td>
                  <td className="rqa-mono">{valueText(row.after)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="rqa-form-actions">
            <button type="button" className="rqa-btn" disabled={busy} onClick={() => onApply(proposal)}>应用建议</button>
            <button type="button" className="rqa-btn" disabled={busy} onClick={() => onReject(proposal)}>拒绝</button>
            <button type="button" className="rqa-link" onClick={() => onOpen(proposal.targetType, proposal.targetId)}>打开目标</button>
          </div>
        </section>
      ))}
    </div>
  )
}

function ConfirmDialog({ confirmation, note, setNote, onClose, onConfirm, busy }) {
  if (!confirmation) return null
  return (
    <div className="rqa-drawer-mask" onClick={onClose}>
      <aside className="rqa-drawer rqa-confirm" onClick={(event) => event.stopPropagation()}>
        <header className="rqa-drawer-head">
          <div>
            <div className="rqa-mono rqa-muted">本人确认 · {confirmation.targetType}</div>
            <h3>{confirmation.targetId}</h3>
          </div>
          <button type="button" className="rqa-btn" onClick={onClose}>取消</button>
        </header>
        <div className="rqa-drawer-body">
          <div className="rqa-hint">
            {confirmation.targetType === 'baseline'
              ? '确认后生成不可变的 Approved Baseline，并记录基线审批与审计；令牌一次有效，Agent 不能代替。'
              : '确认后写入 APPROVED，并记录确认账本；确认令牌一次有效，Agent 不能代替。'}
          </div>
          <div className="rqa-kv-grid">
            <KeyValue label="当前版本">{confirmation.version}</KeyValue>
            <KeyValue label="内容哈希"><span className="rqa-mono">{String(confirmation.hash || '').slice(0, 16)}…</span></KeyValue>
            <KeyValue label="有效期至">{confirmation.expiresAt}</KeyValue>
          </div>
          <label className="rqa-field">
            <span>确认备注（可选）</span>
            <textarea className="rqa-textarea" value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
          </label>
          <div className="rqa-form-actions">
            <button type="button" className="rqa-btn" onClick={onConfirm} disabled={busy}>{busy ? '确认中…' : '确认写入 APPROVED'}</button>
            <span className="rqa-muted">只有你本人点击后才会写入；不会自动批准。</span>
          </div>
        </div>
      </aside>
    </div>
  )
}

function Detail({ detail, tasks, onClose, onPick, onEdit, onReview, onConfirm, busy }) {
  if (!detail) return null
  const item = detail.entity || {}
  const linked = detail.linked || {}
  const steps = Array.isArray(item.steps) ? item.steps : []
  const assertions = Array.isArray(item.assertions) ? item.assertions : []
  const relatedTasks = (tasks || []).filter((task) => task.targetId === item.id)
  return (
    <div className="rqa-drawer-mask" onClick={onClose}>
      <aside className="rqa-drawer" onClick={(event) => event.stopPropagation()}>
        <header className="rqa-drawer-head">
          <div>
            <div className="rqa-mono rqa-muted">{detail.type} · {item.module || '—'}</div>
            <h3>{item.id} · {item.title || '未命名'}</h3>
          </div>
          <div className="rqa-actions">
            {onEdit ? <button type="button" className="rqa-btn" onClick={onEdit} disabled={busy}>编辑</button> : null}
            {onReview ? <button type="button" className="rqa-btn" onClick={onReview} disabled={busy}>提交复核</button> : null}
            {onConfirm ? <button type="button" className="rqa-btn" onClick={onConfirm} disabled={busy}>本人确认</button> : null}
            <button type="button" className="rqa-btn" onClick={onClose}>关闭</button>
          </div>
        </header>
        <div className="rqa-drawer-body">
          <Section title="治理状态">
            <div className="rqa-muted" style={{ marginBottom: 6 }}>
              缺失字段＝执行测试还缺的信息；未确认＝没有本人确认记录，不代表这条资产不能查看。
            </div>
            <div className="rqa-kv-grid">
              <KeyValue label="字段完整度">
                {(detail.missingFields || []).length
                  ? <span className="rqa-warn">缺：{fieldList(detail.missingFields)}</span>
                  : <span className="rqa-good">完整</span>}
              </KeyValue>
              <KeyValue label="本人确认">
                {detail.confirmed ? <span className="rqa-good">已确认</span> : <span className="rqa-warn">未确认（0.6.0 需要本人逐条确认）</span>}
              </KeyValue>
              <KeyValue label="关联任务">{relatedTasks.length} 条</KeyValue>
            </div>
            {relatedTasks.length ? (
              <ul className="rqa-list">
                {relatedTasks.map((task) => (
                  <li key={task.taskId}>
                    <b>{task.priority}</b> {task.label} · {task.action}
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>

          <Section title="基本信息">
            <div className="rqa-kv-grid">
              <KeyValue label="状态"><Status value={item.status} /></KeyValue>
              <KeyValue label="优先级">{item.priority || '—'}</KeyValue>
              <KeyValue label="风险">{item.riskLevel || '—'}</KeyValue>
              <KeyValue label="版本">{item.version || item.caseVersion || '—'}</KeyValue>
              <KeyValue label="更新时间">{item.updatedAt || item.createdAt || '—'}</KeyValue>
              {detail.type === 'testpoint' ? <KeyValue label="维度">{item.dimension || '—'}</KeyValue> : null}
              {detail.type === 'requirement' ? <KeyValue label="类型">{item.type || '—'}</KeyValue> : null}
            </div>
          </Section>

          {detail.type === 'requirement' ? (
            <>
              <Section title="需求描述">{item.description || '—'}</Section>
              <Section title="业务原因">{item.businessReason || '—'}</Section>
              <Section title="验收标准">
                {Array.isArray(item.acceptanceCriteria) && item.acceptanceCriteria.length
                  ? <ul>{item.acceptanceCriteria.map((line, index) => <li key={index}>{line}</li>)}</ul>
                  : <span className="rqa-warn">未填写</span>}
              </Section>
              <Section title="关联测试点">
                <Chips values={(linked.testpoints || []).map((entry) => entry.id)} onPick={(id) => onPick('testpoint', id)} />
              </Section>
              <Section title="关联案例">
                <Chips values={(linked.cases || []).map((entry) => entry.id)} onPick={(id) => onPick('case', id)} />
              </Section>
            </>
          ) : null}

          {detail.type === 'testpoint' ? (
            <>
              <Section title="测试目标">{item.objective || '—'}</Section>
              <Section title="业务场景">{item.scenario || '—'}</Section>
              <Section title="预期覆盖">{item.expectedCoverage || '—'}</Section>
              <Section title="来源证据"><Chips values={item.sourceEvidence} /></Section>
              <Section title="关联需求">
                <Chips values={(linked.requirements || []).map((entry) => entry.id)} onPick={(id) => onPick('requirement', id)} />
              </Section>
              <Section title="关联案例">
                <Chips values={(linked.cases || []).map((entry) => entry.id)} onPick={(id) => onPick('case', id)} />
              </Section>
            </>
          ) : null}

          {detail.type === 'case' ? (
            <>
              <Section title="测试目标">{item.objective || '—'}</Section>
              <Section title="前置条件">
                {Array.isArray(item.preconditions) && item.preconditions.length
                  ? <ul>{item.preconditions.map((line, index) => <li key={index}>{line}</li>)}</ul>
                  : <span className="rqa-warn">未填写</span>}
              </Section>
              <Section title="测试数据">
                {Array.isArray(item.testData) && item.testData.length
                  ? <pre className="rqa-pre">{JSON.stringify(item.testData, null, 2)}</pre>
                  : <span className="rqa-warn">未填写</span>}
              </Section>
              <Section title="步骤">
                {steps.length ? (
                  <table className="rqa-table rqa-inner-table">
                    <thead><tr><th>#</th><th>操作</th><th>预期</th></tr></thead>
                    <tbody>
                      {steps.map((step, index) => (
                        <tr key={index}>
                          <td>{step.n || index + 1}</td>
                          <td>{step.action || step.operation || '—'}</td>
                          <td>{step.expected || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : <span className="rqa-warn">未填写</span>}
              </Section>
              <Section title="预期结果">
                {Array.isArray(item.expectedResults) && item.expectedResults.length
                  ? <ul>{item.expectedResults.map((line, index) => <li key={index}>{line}</li>)}</ul>
                  : <span className="rqa-warn">未填写</span>}
              </Section>
              <Section title="断言">
                {assertions.length
                  ? <pre className="rqa-pre">{JSON.stringify(assertions, null, 2)}</pre>
                  : <span className="rqa-warn">未填写</span>}
              </Section>
              <Section title="证据要求"><Chips values={item.evidenceRequirements} /></Section>
              <Section title="测试层"><Chips values={item.testLayers} /></Section>
              <Section title="自动化">
                <KeyValue label="脚本">{item.automation || '未登记'}</KeyValue>
                <KeyValue label="脚本状态">{item.automationScriptStatus || '—'}</KeyValue>
                <KeyValue label="选择器">{item.automationSelector ? JSON.stringify(item.automationSelector) : '—'}</KeyValue>
              </Section>
              <Section title="本人确认">
                {item.approval
                  ? <pre className="rqa-pre">{JSON.stringify(item.approval, null, 2)}</pre>
                  : <span className="rqa-warn">未确认</span>}
              </Section>
              <Section title="关联需求">
                <Chips values={(linked.requirements || []).map((entry) => entry.id)} onPick={(id) => onPick('requirement', id)} />
              </Section>
              <Section title="关联测试点">
                <Chips values={(linked.testpoints || []).map((entry) => entry.id)} onPick={(id) => onPick('testpoint', id)} />
              </Section>
              <Section title="版本历史">
                {(detail.versions || []).length
                  ? <ul>{detail.versions.map((entry, index) => (
                    <li key={index}>v{entry.version || '—'} · {entry.at || ''} · {entry.status || ''} {entry.note || ''}</li>
                  ))}</ul>
                  : <span className="rqa-muted">无</span>}
              </Section>
            </>
          ) : null}

          <Section title="确认记录">
            {(detail.approvals || []).length
              ? <ul>{detail.approvals.map((entry) => (
                <li key={entry.id}>{entry.approvedBy} · {entry.at} · {entry.action} {entry.note || ''}</li>
              ))}</ul>
              : <span className="rqa-muted">无</span>}
          </Section>
        </div>
      </aside>
    </div>
  )
}

function ScheduleCard({ schedules }) {
  const modules = (schedules && schedules.modules) || []
  const runtime = (schedules && schedules.runtime) || null
  const label = !schedules ? '未加载' : (schedules.enabled ? '已启用' : '未启用')
  const interval = schedules
    ? (schedules.intervalMs >= 3600000
      ? Math.round(schedules.intervalMs / 3600000) + ' 小时'
      : Math.round(schedules.intervalMs / 60000) + ' 分钟')
    : ''
  return (
    <section className="rqa-card">
      <div className="rqa-card-head">
        <h3>定时扫描</h3>
        <span className="rqa-muted">{label}{interval ? ' · 每 ' + interval : ''}</span>
      </div>
      {modules.length ? (
        <table className="rqa-table">
          <thead><tr><th>模块</th><th>状态</th><th>上次扫描</th><th>下次计划</th></tr></thead>
          <tbody>
            {modules.map((item) => (
              <tr key={item.module}>
                <td className="rqa-mono">{item.module}</td>
                <td>{item.due
                  ? <span className="rqa-warn">待执行</span>
                  : <span className="rqa-good">已执行</span>}</td>
                <td className="rqa-muted">{item.lastRunAt || '—'}</td>
                <td className="rqa-muted">{item.nextRunAt || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty>没有配置定时扫描模块。</Empty>}
      {runtime && runtime.lastError ? <div className="rqa-hint">最近错误：{runtime.lastError}</div> : null}
      {runtime && runtime.lastTickAt ? <div className="rqa-hint">调度器最近检查：{runtime.lastTickAt}</div> : null}
    </section>
  )
}

function BatchPanel({ module, batch, batches, onCreate, onConfirm, onAction, onSelectBatch, busy }) {
  const [mode, setMode] = useState('FORMAL_BATCH')
  const [prompt, setPrompt] = useState('')
  const active = batch && ['PLANNED', 'QUEUED', 'RUNNING', 'PAUSED', 'INTERRUPTED'].includes(batch.status)
  const isDaily = batch && batch.mode === 'DAILY_BATCH'
  const running = (batch?.items || []).find((item) => item.status === 'RUNNING')
  return (
    <section className="rqa-card">
      <div className="rqa-card-head">
        <h3>自主测试批次</h3>
        <span className="rqa-muted">{module || 'M01'} · 串行执行 · 一次确认</span>
      </div>
      <div className="rqa-filter">
        <select className="rqa-select" value={mode} onChange={(event) => setMode(event.target.value)} disabled={busy || active}>
          <option value="FORMAL_BATCH">正式批次（只执行正式版本）</option>
          <option value="DAILY_BATCH">日常检查（非正式结论）</option>
        </select>
        <button type="button" className="rqa-btn" disabled={busy || active} onClick={() => onCreate(mode, prompt)}>生成测试计划</button>
        {(batches || []).length ? (
          <select className="rqa-select" value={batch?.requestId || ''} onChange={(event) => onSelectBatch(event.target.value)}>
            {(batches || []).map((item) => (
              <option key={item.requestId} value={item.requestId}>
                {item.mode === 'FORMAL_BATCH' ? '正式' : '日常'} · {labelOf(item.status)} · {item.requestId}
              </option>
            ))}
          </select>
        ) : null}
        <span className="rqa-muted">AI 选择案例；排除项必须说明原因。</span>
      </div>
      <div className="rqa-filter">
        <input className="rqa-input" value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="用一句话描述测试目标（可选）" disabled={busy || active} />
        <span className="rqa-muted">示例：全面测试 M01 监管规则配置模块</span>
      </div>
      {batch ? (
        <div className="rqa-batch">
          <div className="rqa-batch-head">
            <div>
              <b className="rqa-mono">{batch.requestId}</b>
              <span className={'rqa-status ' + (isDaily ? 'rqa-warn' : 'rqa-ok')}>{isDaily ? '日常检查 · 非正式' : '正式批次'}</span>
              <Status value={batch.status} />
            </div>
            <div className="rqa-muted">{batch.plan?.counts?.selected || 0} 选中 / {batch.plan?.counts?.excluded || 0} 排除</div>
          </div>
          <div className="rqa-progress">
            <div style={{ width: (batch.progress?.percent || 0) + '%' }} />
            <span>{batch.progress?.percent || 0}%</span>
          </div>
          <div className="rqa-muted">
            完成 {batch.progress?.done || 0}/{batch.progress?.total || 0} · 通过 {batch.progress?.passed || 0} · 未通过 {batch.progress?.failed || 0} · 暂时无法执行 {batch.progress?.blocked || 0}
          </div>
          <div className="rqa-muted">
            案例总数 {batch.plan?.counts?.total || 0} · 已确认 {batch.plan?.counts?.confirmed || 0} · 自动化 {batch.plan?.counts?.automated || 0} · 正式版本覆盖 {batch.plan?.counts?.formalCoverage || 0}
          </div>
          {batch.ai ? (
            <details className="rqa-batch-details" open>
              <summary>AI 测试任务说明（{batch.ai.status === 'READY' ? 'DSH AI 已生成' : '确定性兜底'}）</summary>
              <div className="rqa-hint">{batch.ai.summary}</div>
              {batch.ai.error ? <div className="rqa-muted">AI 状态：{batch.ai.error}</div> : null}
            </details>
          ) : null}
          {running ? <div className="rqa-hint">正在执行：{running.caseId} · {running.title}</div> : null}
          {batch.status === 'PLANNED' ? (
            <div className="rqa-task-actions">
              <button type="button" className="rqa-btn" disabled={busy || !batch.items.length} onClick={onConfirm}>确认并开始</button>
              <button type="button" className="rqa-btn" disabled={busy} onClick={() => onAction('cancel')}>取消</button>
            </div>
          ) : null}
          {['QUEUED', 'RUNNING'].includes(batch.status) ? (
            <div className="rqa-task-actions">
              <button type="button" className="rqa-btn" disabled={busy} onClick={() => onAction('pause')}>暂停</button>
              <button type="button" className="rqa-btn" disabled={busy} onClick={() => onAction('cancel')}>取消</button>
            </div>
          ) : null}
          {['PAUSED', 'INTERRUPTED'].includes(batch.status) ? (
            <div className="rqa-task-actions">
              <button type="button" className="rqa-btn" disabled={busy} onClick={() => onAction('resume')}>继续</button>
              <button type="button" className="rqa-btn" disabled={busy} onClick={() => onAction('cancel')}>取消</button>
            </div>
          ) : null}
          {['FAIL', 'PARTIAL', 'BLOCKED'].includes(batch.status) ? (
            <button type="button" className="rqa-btn" disabled={busy} onClick={() => onAction('retry-failed')}>重试失败项</button>
          ) : null}
          <details className="rqa-batch-details" open>
            <summary>测试计划（选中 {batch.plan?.selected?.length || 0} / 排除 {batch.plan?.excluded?.length || 0}）</summary>
            <div className="rqa-muted">正式版本：{batch.plan?.baselineId || '无'} · 模式：{isDaily ? '日常检查（非正式）' : '正式批次'}</div>
            <table className="rqa-table">
              <thead><tr><th>选中案例</th><th>标题</th><th>风险</th><th>正式</th></tr></thead>
              <tbody>
                {(batch.plan?.selected || []).map((item) => (
                  <tr key={item.caseId}>
                    <td className="rqa-mono">{item.caseId}</td>
                    <td>{item.title}</td>
                    <td>{item.riskLevel || '—'}</td>
                    <td>{item.formal ? '正式' : '日常'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <table className="rqa-table">
              <thead><tr><th>排除案例</th><th>标题</th><th>原因</th></tr></thead>
              <tbody>
                {(batch.plan?.excluded || []).map((item) => (
                  <tr key={item.caseId}>
                    <td className="rqa-mono">{item.caseId}</td>
                    <td>{item.title}</td>
                    <td className="rqa-muted">{item.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <details className="rqa-batch-details" open>
            <summary>执行结果（{batch.items?.length || 0} 个案例）</summary>
            <table className="rqa-table">
              <thead><tr><th>案例</th><th>状态</th><th>正式</th><th>runId</th><th>证据</th><th>说明</th></tr></thead>
              <tbody>
                {(batch.items || []).map((item) => (
                  <tr key={item.caseId}>
                    <td className="rqa-mono">{item.caseId}</td>
                    <td><Status value={item.status} /></td>
                    <td>{item.formal ? '正式' : '日常'}</td>
                    <td className="rqa-mono">{item.runId || '—'}</td>
                    <td className="rqa-mono rqa-muted">{item.evidence || '—'}</td>
                    <td className="rqa-muted">{item.note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
          <details className="rqa-batch-details">
            <summary>批次报告</summary>
            <div className="rqa-muted">
              报告口径：案例总数 {batch.report?.counts?.total ?? batch.plan?.counts?.total ?? 0} · 已确认 {batch.report?.counts?.confirmed ?? batch.plan?.counts?.confirmed ?? 0} · 自动化 {batch.report?.counts?.automated ?? batch.plan?.counts?.automated ?? 0} · 正式版本覆盖 {batch.report?.counts?.formalCoverage ?? batch.plan?.counts?.formalCoverage ?? 0} · 选中 {batch.report?.counts?.selected ?? batch.plan?.counts?.selected ?? 0} · 排除 {batch.report?.counts?.excluded ?? batch.plan?.counts?.excluded ?? 0}
            </div>
            {batch.plan?.excludedReasons && Object.keys(batch.plan.excludedReasons).length ? (
              <div className="rqa-muted">排除原因：{Object.entries(batch.plan.excludedReasons).map(([reason, count]) => reason + ' ' + count).join(' · ')}</div>
            ) : null}
            {batch.report?.failures?.length ? (
              <div className="rqa-hint">
                失败/阻塞：{batch.report.failures.map((item) => item.caseId + ' ' + labelOf(item.status)).join('、')}
              </div>
            ) : <div className="rqa-muted">没有失败/阻塞项。</div>}
          </details>
        </div>
      ) : <div className="rqa-muted">还没有测试批次。先生成计划，确认后自动执行。</div>}
    </section>
  )
}

function OpsView({ module, ops, onOpen, onGovernanceAction, onCreateBaseline, onApproveBaseline, onGoTasks, batch, batches, onCreateBatch, onConfirmBatch, onBatchAction, onSelectBatch, busy }) {
  if (!ops) return <Loading />
  const summary = ops.summary || {}
  const review = ops.review || []
  const tasks = ops.tasks || []
  const baseline = ops.latestBaseline
  return (
    <div className="rqa-stack">
      <BatchPanel module={module} batch={batch} batches={batches} onCreate={onCreateBatch} onConfirm={onConfirmBatch} onAction={onBatchAction} onSelectBatch={onSelectBatch} busy={busy} />
      <div className="rqa-kpis">
        <Kpi label="Agent 任务" value={summary.tasks || 0} />
        <Kpi label="Candidate 门禁" value={summary.candidateGates || 0} />
        <Kpi label="REVIEW 队列" value={summary.reviewGates || 0} tone="state-warn-primary" />
        <Kpi label="Candidate Baseline" value={summary.baselines || 0} />
        <Kpi label="治理任务" value={summary.governanceTasks || 0} tone="state-warn-primary" />
        <Kpi label="已转人工" value={summary.governanceTransferred || 0} />
      </div>

      <div className="rqa-ops-grid">
        <section className="rqa-card">
          <div className="rqa-card-head">
            <h3>Agent 任务</h3>
            <span className="rqa-muted">最近 {tasks.length} 条</span>
          </div>
          {tasks.length ? (
            <table className="rqa-table">
              <thead><tr><th>Agent</th><th>状态</th><th>事件</th><th>创建</th></tr></thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.taskId}>
                    <td><b>{task.agentType}</b><div className="rqa-muted rqa-mono">{task.taskId}</div></td>
                    <td><Status value={task.status} /></td>
                    <td className="rqa-mono">{task.eventId || '—'}</td>
                    <td className="rqa-muted">{task.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <Empty>还没有 Agent 任务。可通过 `rwa_qa_governance_scan` 启动一次。</Empty>}
        </section>

        <section className="rqa-card">
          <div className="rqa-card-head">
            <h3>Candidate Baseline</h3>
            <div className="rqa-actions">
              <span className="rqa-muted">{summary.hasApprovedBaseline ? '含 Approved' : '仅 Candidate'}</span>
              <button type="button" className="rqa-btn" disabled={busy || !summary.candidateGates} onClick={onCreateBaseline}>生成 Candidate</button>
              {baseline ? <button type="button" className="rqa-btn" disabled={busy || baseline.status !== 'CANDIDATE'} onClick={onApproveBaseline}>本人批准</button> : null}
            </div>
          </div>
          {baseline ? (
            <div className="rqa-ops-baseline">
              <div className="rqa-kv"><span>Baseline</span><div><b className="rqa-mono">{baseline.baselineId}</b></div></div>
              <div className="rqa-kv"><span>状态</span><div><Status value={baseline.status} /></div></div>
              <div className="rqa-kv"><span>模块</span><div>{baseline.module}</div></div>
              <div className="rqa-kv"><span>条目</span><div>{(ops.baselineItems || []).length}</div></div>
              <div className="rqa-kv"><span>Snapshot</span><div className="rqa-mono">{String(baseline.snapshotHash || '').slice(0, 20)}…</div></div>
              <ul className="rqa-list">
                {(ops.baselineItems || []).map((item) => (
                  <li key={item.baselineId + item.targetId}>
                    <button type="button" className="rqa-link rqa-mono" onClick={() => onOpen(item.targetType, item.targetId)}>{item.targetId}</button>
                    <span className="rqa-muted"> v{item.version} · {item.targetType}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : <Empty>还没有 Candidate Baseline。先跑 governance scan，再生成候选基线。</Empty>}
        </section>
      </div>

      <ScheduleCard schedules={ops.schedules} />

      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>治理任务</h3>
          <div className="rqa-actions">
            <span className="rqa-muted">
              OPEN {summary.governanceOpen || 0} · CLOSED {summary.governanceClosed || 0} · 转人工 {summary.governanceTransferred || 0}
            </span>
            <button type="button" className="rqa-btn" onClick={onGoTasks}>查看全部</button>
          </div>
        </div>
        {(ops.governanceTasks || []).length ? (
          <table className="rqa-table">
            <thead><tr><th>目标</th><th>原因</th><th>建议动作</th><th>优先级</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {(ops.governanceTasks || []).slice(0, 5).map((task) => (
                <tr key={task.taskId}>
                  <td>
                    <button type="button" className="rqa-link rqa-mono" onClick={() => onOpen(task.targetType, task.targetId)}>{task.targetId}</button>
                    <div className="rqa-muted">{task.title}</div>
                  </td>
                  <td className="rqa-muted">{task.reason}</td>
                  <td className="rqa-mono">{task.suggestedAction}</td>
                  <td>{task.priority}</td>
                  <td><Status value={task.status} /></td>
                  <td>
                    <div className="rqa-task-actions">
                      <button type="button" className="rqa-btn" disabled={busy || task.status === 'CLOSED' || task.status === 'TRANSFERRED'} onClick={() => onGovernanceAction(task, 'rescan')}>重扫</button>
                      <button type="button" className="rqa-btn" disabled={busy || task.status === 'CLOSED' || task.status === 'TRANSFERRED'} onClick={() => onGovernanceAction(task, 'close')}>关闭</button>
                      <button type="button" className="rqa-btn" disabled={busy || task.status === 'CLOSED' || task.status === 'TRANSFERRED'} onClick={() => onGovernanceAction(task, 'transfer')}>转人工</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>还没有治理任务。下一次定时扫描或 governance scan 会自动生成。</Empty>}
      </section>

      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>REVIEW 队列</h3>
          <span className="rqa-muted">{review.length} 个对象未通过 Candidate 门禁</span>
        </div>
        {review.length ? (
          <table className="rqa-table">
            <thead><tr><th>目标</th><th>模块</th><th>决策</th><th>强制失败</th><th>失败检查</th></tr></thead>
            <tbody>
              {review.slice(0, 10).map((item) => (
                <tr key={item.gateId} className="rqa-click" onClick={() => onOpen(item.targetType, item.targetId)}>
                  <td className="rqa-mono">{item.targetId}</td>
                  <td>{item.module || '—'}</td>
                  <td><Status value={item.decision} /></td>
                  <td>{item.failedMandatory}</td>
                  <td className="rqa-muted">{item.failed.join(', ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>没有 REVIEW 对象。</Empty>}
      </section>

      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>自主权策略</h3>
          <span className="rqa-muted">P1</span>
        </div>
        {ops.policy ? (
          <pre className="rqa-pre">{JSON.stringify(ops.policy, null, 2)}</pre>
        ) : (
          <div className="rqa-hint">
            还没有 P1 自主权策略。当前 Candidate Baseline 由确定性质量门禁生成；APPROVED 仍只能由本人令牌确认。
          </div>
        )}
      </section>
    </div>
  )
}

const SCOPE_FIELDS = {
  requirement: [
    ['businessPurpose', '业务目的'], ['users', '使用人员'], ['scenarios', '业务场景'],
    ['process', '操作流程'], ['inputs', '输入内容'], ['systemLogic', '系统处理逻辑'],
    ['rules', '业务规则'], ['outputs', '输出结果'], ['dataImpact', '数据影响'],
    ['exceptions', '异常情况'], ['relatedFunctions', '关联功能'], ['sourceRefs', '需求依据'],
    ['openQuestions', '待确认问题'], ['description', '需求说明'], ['acceptanceCriteria', '验收标准'],
  ],
  testpoint: [
    ['purpose', '检查目的'], ['background', '业务背景'], ['scope', '检查范围'],
    ['preconditions', '前置条件'], ['testData', '检查数据'], ['steps', '操作步骤'],
    ['expectedResults', '预期结果'], ['passCriteria', '通过标准'], ['failCriteria', '不通过标准'],
    ['exceptions', '异常场景'], ['basis', '检查依据'], ['method', '检查方式'],
    ['evidenceRequirements', '证据要求'], ['relatedIds', '关联检查点'],
  ],
}

function scopeValue(value) {
  if (Array.isArray(value)) {
    if (value.length && typeof value[0] === 'object') return JSON.stringify(value, null, 2)
    return value.join('\n')
  }
  if (value && typeof value === 'object') return JSON.stringify(value, null, 2)
  return value == null ? '' : String(value)
}

function ScopeWorkspace({ module }) {
  const [data, setData] = useState(null)
  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [draft, setDraft] = useState({})
  const [editing, setEditing] = useState(false)
  const [instruction, setInstruction] = useState('')
  const [suggestion, setSuggestion] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadList = useCallback(async () => {
    try {
      setData(await getJson('/scope' + moduleQuery(module)))
    } catch (err) { setError(err.message) }
  }, [module])

  const open = useCallback(async (type, id) => {
    setSelected({ type, id })
    setEditing(false)
    setSuggestion(null)
    setError('')
    try {
      const result = await getJson('/scope/' + type + '/' + encodeURIComponent(id))
      setDetail(result)
      setDraft({ ...result.entity })
    } catch (err) { setError(err.message) }
  }, [])

  useEffect(() => { loadList() }, [loadList])
  useEffect(() => {
    if (data && !selected) {
      const first = (data.requirements || [])[0]
      if (first) open('requirement', first.id)
    }
  }, [data, selected, open])

  const fields = selected ? SCOPE_FIELDS[selected.type] || [] : []
  const entity = detail && detail.entity ? detail.entity : null

  const save = async () => {
    if (!entity || !selected) return
    setBusy(true); setError(''); setNotice('')
    try {
      const patch = {}
      for (const [field] of fields) {
        const value = draft[field]
        if (value === undefined) continue
        let next = value
        if (typeof value === 'string') {
          const trimmed = value.trim()
          if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
            try { next = JSON.parse(trimmed) } catch { next = value }
          } else if (['steps', 'testData', 'preconditions', 'expectedResults', 'acceptanceCriteria', 'sourceRefs', 'openQuestions', 'relatedIds', 'relatedFunctions', 'evidenceRequirements', 'users', 'scenarios', 'rules'].includes(field)) {
            next = trimmed ? trimmed.split('\n').map((item) => item.trim()).filter(Boolean) : []
          }
        }
        patch[field] = next
      }
      await writeJson('/scope/' + selected.type + '/' + encodeURIComponent(selected.id), 'PATCH', { patch, expectedVersion: entity.version || 1, note: '业务人员直接编辑' })
      setEditing(false)
      setNotice('已保存；未确认内容不会自动进入正式检查版本')
      await open(selected.type, selected.id)
      await loadList()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const refine = async () => {
    if (!entity || !selected || !instruction.trim()) return
    setBusy(true); setError(''); setSuggestion(null); setNotice('')
    try {
      const result = await writeJson('/ai/refine', 'POST', { targetType: selected.type, targetId: selected.id, instruction })
      setSuggestion(result.suggestion)
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const applySuggestion = async () => {
    if (!suggestion || !selected) return
    setBusy(true); setError('')
    try {
      await writeJson('/scope/' + selected.type + '/' + encodeURIComponent(selected.id), 'PATCH', {
        patch: suggestion.patch,
        expectedVersion: entity.version || 1,
        note: 'AI 修改建议，经业务人员确认',
      })
      setSuggestion(null)
      setInstruction('')
      setNotice('AI 修改已确认保存；版本已更新')
      await open(selected.type, selected.id)
      await loadList()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  if (!data) return <Loading />
  return (
    <div className="rqa-scope">
      <aside className="rqa-scope-tree">
        <div className="rqa-card-head"><h3>需求与检查点</h3><button type="button" className="rqa-btn" onClick={loadList}>刷新</button></div>
        {(data.requirements || []).map((req) => (
          <div key={req.id} className="rqa-scope-group">
            <button type="button" className={'rqa-scope-item' + (selected && selected.type === 'requirement' && selected.id === req.id ? ' on' : '')} onClick={() => open('requirement', req.id)}>
              <span>{req.title}</span><span className="rqa-muted">{req.version}</span>
            </button>
            {(req.checkpoints || []).map((tp) => (
              <button key={tp.id} type="button" className={'rqa-scope-item rqa-scope-child' + (selected && selected.type === 'testpoint' && selected.id === tp.id ? ' on' : '')} onClick={() => open('testpoint', tp.id)}>
                <span>{tp.title}</span><Status value={tp.status} />
              </button>
            ))}
          </div>
        ))}
      </aside>
      <section className="rqa-scope-detail">
        {error ? <div className="rqa-error">{error}</div> : null}
        {notice ? <div className="rqa-hint">{notice}</div> : null}
        {entity ? (
          <>
            <div className="rqa-card-head">
              <div><h3>{entity.title}</h3><span className="rqa-mono">{entity.id}</span></div>
              <div className="rqa-actions">
                <Status value={entity.status} />
                <button type="button" className="rqa-btn" onClick={() => setEditing((v) => !v)}>{editing ? '取消编辑' : '编辑内容'}</button>
                {editing ? <button type="button" className="rqa-btn" disabled={busy} onClick={save}>保存新版本</button> : null}
              </div>
            </div>
            <div className="rqa-muted">版本 {entity.version || 1} · 来源 {entity.source || '未标注'} · 可信度 {entity.confidence || '待核实'}</div>
            <div className="rqa-scope-fields">
              {fields.map(([field, label]) => (
                <div className="rqa-scope-field" key={field}>
                  <div className="rqa-scope-label">{label}</div>
                  {editing ? (
                    <textarea className="rqa-textarea" rows={field === 'steps' ? 6 : 3} value={scopeValue(draft[field])} onChange={(event) => setDraft((current) => ({ ...current, [field]: event.target.value }))} />
                  ) : (
                    <div className="rqa-scope-value">{scopeValue(entity[field]) || <span className="rqa-muted">待完善</span>}</div>
                  )}
                </div>
              ))}
            </div>
            {(detail.versions || []).length ? (
              <details className="rqa-batch-details"><summary>版本历史（{detail.versions.length}）</summary>
                <table className="rqa-table"><thead><tr><th>版本</th><th>时间</th><th>原因</th></tr></thead><tbody>
                  {detail.versions.slice().reverse().map((v) => <tr key={v.version}><td>{v.version}</td><td className="rqa-muted">{v.at}</td><td>{v.reason}</td></tr>)}
                </tbody></table>
              </details>
            ) : null}
          </>
        ) : <Empty>从左侧选择需求或检查点。</Empty>}
      </section>
      <aside className="rqa-scope-ai">
        <div className="rqa-card-head"><h3>AI 协作</h3></div>
        <div className="rqa-muted">围绕当前选中的检查点修改，不会重写其他内容。</div>
        <textarea className="rqa-textarea" rows={4} value={instruction} onChange={(event) => setInstruction(event.target.value)} placeholder="例如：把这条检查点写得更详细，增加异常场景和字段级预期结果" />
        <button type="button" className="rqa-btn" disabled={busy || !entity || !instruction.trim()} onClick={refine}>请 AI 修改</button>
        {suggestion ? (
          <div className="rqa-suggestion">
            <div className="rqa-hint">{suggestion.summary || 'AI 修改建议'}</div>
            {(suggestion.questions || []).length ? <div className="rqa-muted">待确认：{suggestion.questions.join('；')}</div> : null}
            <table className="rqa-table"><thead><tr><th>字段</th><th>修改前</th><th>修改后</th></tr></thead><tbody>
              {(suggestion.diff || []).map((item) => <tr key={item.field}><td className="rqa-mono">{item.field}</td><td className="rqa-muted">{scopeValue(item.before)}</td><td>{scopeValue(item.after)}</td></tr>)}
            </tbody></table>
            <div className="rqa-task-actions">
              <button type="button" className="rqa-btn" disabled={busy} onClick={applySuggestion}>确认保存</button>
              <button type="button" className="rqa-btn" onClick={() => setSuggestion(null)}>拒绝</button>
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  )
}

function StartCheckPage({ module, batch, batches, onCreateBatch, onConfirmBatch, onBatchAction, onSelectBatch, busy }) {
  return (
    <div className="rqa-stack">
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>开始检查</h3><span className="rqa-muted">用一句话告诉 AI 要检查什么</span></div>
        <div className="rqa-hint">不需要输入案例编号、接口地址或数据库表名。AI 会先理解目标，再给出检查安排；确认后自动执行。</div>
      </section>
      <BatchPanel module={module} batch={batch} batches={batches} onCreate={onCreateBatch} onConfirm={onConfirmBatch} onAction={onBatchAction} onSelectBatch={onSelectBatch} busy={busy} />
    </div>
  )
}

function ReportsPage({ executions, quality, onApproveBaseline, onOpen, onRun, busy }) {
  return (
    <div className="rqa-stack">
      <ExecutionsPage executions={executions} onRun={onRun} busy={busy} />
      <QualityPage quality={quality} onApproveBaseline={onApproveBaseline} busy={busy} />
    </div>
  )
}

function IssuesPage() {
  return (
    <div className="rqa-stack">
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>问题跟踪</h3><span className="rqa-muted">P1 接入</span></div>
        <Empty>当前 P0 先完成检查闭环。问题跟踪将在 P1 接入，现有执行失败会保留证据和运行记录。</Empty>
      </section>
    </div>
  )
}

function SettingsPage() {
  return (
    <div className="rqa-stack">
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>系统设置</h3><span className="rqa-muted">只读</span></div>
        <table className="rqa-table"><tbody>
          <tr><td>运行宿主</td><td>DSH Desktop</td></tr>
          <tr><td>AI 调用</td><td>DSH 内部模型（已通过探针）</td></tr>
          <tr><td>测试环境</td><td>QA 隔离环境 rwa_qa</td></tr>
          <tr><td>正式版本</td><td>仍需本人确认令牌</td></tr>
          <tr><td>外部 Claude Code</td><td>不使用</td></tr>
        </tbody></table>
      </section>
    </div>
  )
}

function TasksPage({ ops, onGovernanceAction, onOpen, busy }) {
  const [segment, setSegment] = useState('OPEN')
  const tasks = (ops && ops.governanceTasks) || []
  const filtered = segment === 'ALL' ? tasks : tasks.filter((task) => task.status === segment)
  const counts = tasks.reduce((acc, task) => { acc[task.status] = (acc[task.status] || 0) + 1; return acc }, {})
  return (
    <div className="rqa-stack">
      <div className="rqa-hint">这里只放需要你参与的事项。AI 能自动处理的普通检查不会默认进入你的待办。</div>
      <div className="rqa-filter">
        {[['OPEN', '待处理'], ['REVIEW', '需要进一步检查'], ['TRANSFERRED', '需要人工处理'], ['CLOSED', '已处理'], ['ALL', '全部']].map(([key, label]) => (
          <button type="button" key={key} className={'rqa-btn' + (segment === key ? ' on' : '')} onClick={() => setSegment(key)}>
            {label} ({key === 'ALL' ? tasks.length : (counts[key] || 0)})
          </button>
        ))}
      </div>
      {filtered.length ? (
        <table className="rqa-table">
          <thead><tr><th>事项</th><th>原因</th><th>建议动作</th><th>优先级</th><th>状态</th><th>操作</th></tr></thead>
          <tbody>
            {filtered.map((task) => (
              <tr key={task.taskId}>
                <td>
                  <button type="button" className="rqa-link rqa-mono" onClick={() => onOpen(task.targetType, task.targetId)}>{task.targetId}</button>
                  <div className="rqa-muted">{task.title}</div>
                </td>
                <td className="rqa-muted">{task.reason}</td>
                <td className="rqa-mono">{task.suggestedAction}</td>
                <td>{task.priority}</td>
                <td><Status value={task.status} /></td>
                <td>
                  <div className="rqa-task-actions">
                    <button type="button" className="rqa-btn" disabled={busy || ['CLOSED', 'TRANSFERRED'].includes(task.status)} onClick={() => onGovernanceAction(task, 'rescan')}>重新检查</button>
                    <button type="button" className="rqa-btn" disabled={busy || ['CLOSED', 'TRANSFERRED'].includes(task.status)} onClick={() => onGovernanceAction(task, 'close')}>完成处理</button>
                    <button type="button" className="rqa-btn" disabled={busy || ['CLOSED', 'TRANSFERRED'].includes(task.status)} onClick={() => onGovernanceAction(task, 'transfer')}>转人工</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <Empty>当前没有需要你处理的事项，AI 将继续自动完成日常检查。</Empty>}
    </div>
  )
}

function ChangesPage({ changes, proposals, onApply, onReject, onOpen, onScan, busy }) {
  const [selected, setSelected] = useState(null)
  const changeProposals = (proposals || []).filter((proposal) => proposal.source === 'change-impact')
  return (
    <div className="rqa-stack">
      <div className="rqa-hint">变更影响分析会说明代码、规则或需求变化影响哪些测试内容；建议需你确认后才进入测试资料。</div>
      <div className="rqa-filter">
        <button type="button" className="rqa-btn" disabled={busy} onClick={onScan}>分析最新提交</button>
        <span className="rqa-muted">只扫描已知 M01 路径，不会自动修改测试资料。</span>
      </div>
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>最近发现的变化</h3><span className="rqa-muted">{(changes || []).length} 条</span></div>
        {(changes || []).length ? (
          <table className="rqa-table">
            <thead><tr><th>变化</th><th>来源</th><th>影响模块</th><th>影响测试点</th><th>建议</th></tr></thead>
            <tbody>
              {(changes || []).map((change) => (
                <tr key={change.changeId} className="rqa-click" onClick={() => setSelected(change)}>
                  <td><b className="rqa-mono">{change.changeId}</b><div className="rqa-muted">{change.commit || change.file}</div></td>
                  <td>{change.source === 'git' ? '代码变更' : (change.source || '—')}</td>
                  <td>{(change.impactedModules || []).join('、') || '—'}</td>
                  <td>{(change.impactedTestpoints || []).join('、') || '—'}</td>
                  <td>{(change.proposalIds || []).length} 条建议</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>还没有变更分析记录。代码或规则变化后，AI 会在这里生成影响分析。</Empty>}
      </section>
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>测试建议</h3><span className="rqa-muted">{changeProposals.length} 条待确认</span></div>
        {changeProposals.length ? (
          <table className="rqa-table">
            <thead><tr><th>目标</th><th>原因</th><th>建议动作</th><th>置信度</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              {changeProposals.map((proposal) => (
                <tr key={proposal.proposalId}>
                  <td><button type="button" className="rqa-link rqa-mono" onClick={() => onOpen(proposal.targetType, proposal.targetId)}>{proposal.targetId}</button></td>
                  <td className="rqa-muted">{proposal.rationale}</td>
                  <td className="rqa-mono">查看差异</td>
                  <td>{proposal.confidence}</td>
                  <td><Status value={proposal.status} /></td>
                  <td>
                    <div className="rqa-task-actions">
                      <button type="button" className="rqa-btn" disabled={busy || proposal.status !== 'PROPOSED'} onClick={() => onApply(proposal)}>应用建议</button>
                      <button type="button" className="rqa-btn" disabled={busy || proposal.status !== 'PROPOSED'} onClick={() => onReject(proposal)}>拒绝</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>当前没有需要确认的变更测试建议。</Empty>}
      </section>
      {selected ? (
        <section className="rqa-card">
          <div className="rqa-card-head"><h3>变更详情</h3><button type="button" className="rqa-btn" onClick={() => setSelected(null)}>关闭</button></div>
          <div className="rqa-muted">{selected.rationale || selected.commit || selected.changeId}</div>
          <div className="rqa-muted">影响模块：{(selected.impactedModules || []).join('、') || '—'} · 影响测试点：{(selected.impactedTestpoints || []).join('、') || '—'}</div>
          <pre className="rqa-pre">{String(selected.diff || '该记录没有保存差异内容').slice(0, 12000)}</pre>
        </section>
      ) : null}
    </div>
  )
}

function ExecutionsPage({ executions, onRun, busy }) {
  const runs = (executions && executions.items) || []
  const [caseId, setCaseId] = useState('M01-TC-02')
  return (
    <div className="rqa-stack">
      <div className="rqa-hint">正式测试必须绑定正式版本；未绑定正式版本的执行只能作为日常检查，不能作为正式结论。</div>
      <div className="rqa-filter">
        <input className="rqa-input" value={caseId} onChange={(event) => setCaseId(event.target.value)} placeholder="案例 ID" />
        <button type="button" className="rqa-btn" disabled={busy || !caseId.trim()} onClick={() => onRun(caseId.trim())}>运行正式案例</button>
        <span className="rqa-muted">执行器会校验正式版本；QA 栈未启动时会记录“暂时无法执行”。</span>
      </div>
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>最近测试</h3><span className="rqa-muted">{runs.length} 条</span></div>
        {runs.length ? (
          <table className="rqa-table">
            <thead><tr><th>执行</th><th>案例</th><th>正式版本</th><th>结果</th><th>时间</th><th>证据</th></tr></thead>
            <tbody>
              {runs.map((run) => (
                <tr key={run.runId}>
                  <td className="rqa-mono">{run.runId}</td>
                  <td>{run.caseId || '—'}</td>
                  <td>{run.baselineId ? <span className="rqa-good">已绑定</span> : <span className="rqa-warn">日常检查</span>}</td>
                  <td><Status value={run.status} /></td>
                  <td className="rqa-muted">{run.recordedAt || run.startedAt}</td>
                  <td className="rqa-mono rqa-muted">{run.evidence || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <Empty>还没有执行记录。正式测试需要在“质量与版本管理”中先批准正式版本。</Empty>}
      </section>
    </div>
  )
}

function QualityPage({ quality, onApproveBaseline, busy }) {
  if (!quality) return <Loading />
  const baselines = quality.baselines || []
  return (
    <div className="rqa-stack">
      <div className="rqa-kpis">
        <Kpi label="检查通过" value={quality.candidate || 0} />
        <Kpi label="需要完善" value={quality.review || 0} tone="state-warn-primary" />
        <Kpi label="待确认版本" value={quality.candidateBaselines || 0} />
        <Kpi label="正式版本" value={quality.approvedBaselines || 0} />
        <Kpi label="测试执行" value={quality.runs || 0} />
      </div>
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>待完善问题</h3><span className="rqa-muted">按检查项统计</span></div>
        <table className="rqa-table">
          <thead><tr><th>问题</th><th>数量</th></tr></thead>
          <tbody>
            {Object.entries(quality.issues || {}).map(([key, value]) => (
              <tr key={key}><td className="rqa-mono">{key}</td><td>{value}</td></tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="rqa-card">
        <div className="rqa-card-head"><h3>版本管理</h3><span className="rqa-muted">待确认版本与正式版本</span></div>
        <table className="rqa-table">
          <thead><tr><th>版本</th><th>状态</th><th>条目</th><th>批准人</th><th>操作</th></tr></thead>
          <tbody>
            {baselines.map((baseline) => (
              <tr key={baseline.baselineId}>
                <td><b className="rqa-mono">{baseline.baselineId}</b><div className="rqa-muted">{baseline.label}</div></td>
                <td><Status value={baseline.status} /></td>
                <td>{baseline.itemCount}</td>
                <td>{baseline.approvedBy || '—'}</td>
                <td>
                  <div className="rqa-task-actions">
                    {baseline.status === 'CANDIDATE' ? <button type="button" className="rqa-btn" disabled={busy} onClick={() => onApproveBaseline(baseline)}>本人批准</button> : null}
                    <span className="rqa-muted">{baseline.itemCount} 项</span>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  )
}

function AssistantPanel({ open, setOpen, prompt, setPrompt, requests, onSubmit, onExecute, busy }) {
  if (!open) return (
    <button type="button" className="rqa-assistant-toggle" onClick={() => setOpen(true)}>智能测试助手</button>
  )
  return (
    <aside className="rqa-assistant">
      <div className="rqa-card-head">
        <h3>智能测试助手</h3>
        <button type="button" className="rqa-btn" onClick={() => setOpen(false)}>收起</button>
      </div>
      <div className="rqa-assistant-body">
        <div className="rqa-muted">用一句话描述要测试的页面、功能或规则；AI 先给出测试目标和方案，不会自动批准正式版本。</div>
        <textarea className="rqa-textarea" value={prompt} onChange={(event) => setPrompt(event.target.value)} rows={3} placeholder="例如：测试资本充足率计算界面" />
        <div className="rqa-form-actions">
          <button type="button" className="rqa-btn" disabled={busy || !prompt.trim()} onClick={onSubmit}>生成测试方案</button>
        </div>
        {(requests || []).slice(0, 5).map((request) => (
          <div className="rqa-assistant-request" key={request.requestId}>
            <div><b>{request.prompt}</b></div>
            <div className="rqa-muted">识别模块：{request.module} · 方案：{request.plan?.goal || '待生成'}</div>
            <div className="rqa-muted">状态：<Status value={request.status} /> · 执行：{labelOf(request.executionStatus)}</div>
            {request.executionNote ? <div className="rqa-muted">{request.executionNote}</div> : null}
            {(request.executionResults || []).length ? (
              <div className="rqa-muted">
                {request.executionResults.map((item) => item.caseId + ' ' + labelOf(item.status)).join(' · ')}
              </div>
            ) : null}
            {request.status === 'PLAN_READY' && (request.plan?.scope?.selectedCases || []).length ? (
              <button type="button" className="rqa-btn" disabled={busy} onClick={() => onExecute(request)}>执行测试</button>
            ) : null}
          </div>
        ))}
      </div>
    </aside>
  )
}

function Overview({ snapshot, governance, onModule }) {
  const counts = snapshot.counts || {}
  const modules = snapshot.modules || []
  const approvedCases = counts.casesByStatus ? (counts.casesByStatus.APPROVED || 0) + (counts.casesByStatus.AUTOMATED || 0) : 0
  const workload = governance && governance.fullWorkload ? governance.fullWorkload : null
  return (
    <div className="rqa-stack">
      <div className="rqa-kpis">
        <Kpi label="已批准需求" value={(counts.requirementsByStatus && counts.requirementsByStatus.APPROVED) || 0} />
        <Kpi label="已批准测试点" value={(counts.testpointsByStatus && counts.testpointsByStatus.APPROVED) || 0} />
        <Kpi label="已批准案例" value={approvedCases} />
        <Kpi label="自动化案例" value={modules.reduce((sum, item) => sum + item.automatedCases, 0)} />
        <Kpi label="治理任务" value={(governance && governance.summary && governance.summary.tasks) || 0} tone="state-warn-primary" />
      </div>

      {workload ? (
        <section className="rqa-card">
          <div className="rqa-card-head">
            <h3>真实治理工作量</h3>
            <span className="rqa-muted">缺口统计只覆盖已批准实体；这里展示全量</span>
          </div>
          <div className="rqa-kpis">
            <Kpi label="案例字段待补" value={workload.casesMissingFields} tone="state-warn-primary" />
            <Kpi label="案例待关联 TP" value={workload.casesWithoutTestpoint} tone="state-warn-primary" />
            <Kpi label="测试点字段待补" value={workload.testpointsMissingFields} tone="state-warn-primary" />
            <Kpi label="测试点无案例" value={workload.testpointsWithoutCase} tone="state-warn-primary" />
            <Kpi label="需求缺验收标准" value={workload.requirementsWithoutAcceptance} tone="state-warn-primary" />
          </div>
        </section>
      ) : null}

      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>模块进度</h3>
          <span className="rqa-muted">M01–M10 · 点击进入模块</span>
        </div>
        <table className="rqa-table">
          <thead>
            <tr><th>模块</th><th>需求</th><th>测试点</th><th>案例</th><th>自动化</th><th>缺口</th></tr>
          </thead>
          <tbody>
            {modules.map((item) => (
              <tr key={item.id} className="rqa-click" onClick={() => onModule(item.id)}>
                <td><b>{item.id}</b> {item.name}</td>
                <td>{item.approvedRequirements}/{item.requirements}</td>
                <td>{item.approvedTestpoints}/{item.testpoints}</td>
                <td>{item.approvedCases}/{item.cases}</td>
                <td>{item.automatedCases}</td>
                <td><span className={item.gaps ? 'rqa-bad' : 'rqa-good'}>{item.gaps}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rqa-card">
        <div className="rqa-card-head"><h3>下一步建议</h3></div>
        <ul className="rqa-list">
          {modules.filter((item) => item.gaps > 0).slice(0, 6).map((item) => (
            <li key={item.id}>
              <b>{item.id}</b> {item.name} 有 <b>{item.gaps}</b> 条状态缺口；
              <button type="button" className="rqa-link" onClick={() => onModule(item.id)}>查看</button>
            </li>
          ))}
          {modules.every((item) => item.gaps === 0) ? <li>当前没有状态缺口。</li> : null}
        </ul>
      </section>
    </div>
  )
}

function RequirementsTable({ items, onOpen }) {
  return (
    <table className="rqa-table">
      <thead><tr><th>ID</th><th>类型</th><th>标题</th><th>优先级</th><th>状态</th><th>版本</th><th>更新</th></tr></thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className="rqa-click" onClick={() => onOpen('requirement', item.id)}>
            <td className="rqa-mono">{item.id}</td>
            <td>{item.type || '—'}</td>
            <td>{item.title}</td>
            <td>{item.priority || '—'}</td>
            <td><Status value={item.status} /></td>
            <td>{item.version || '—'}</td>
            <td className="rqa-muted">{item.updatedAt || item.createdAt || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TestpointsTable({ items, onOpen }) {
  return (
    <table className="rqa-table">
      <thead><tr><th>ID</th><th>标题</th><th>维度</th><th>优先级</th><th>风险</th><th>状态</th><th>需求</th><th>案例</th></tr></thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className="rqa-click" onClick={() => onOpen('testpoint', item.id)}>
            <td className="rqa-mono">{item.id}</td>
            <td>{item.title}</td>
            <td>{item.dimension || '—'}</td>
            <td>{item.priority || '—'}</td>
            <td>{item.riskLevel || '—'}</td>
            <td><Status value={item.status} /></td>
            <td>{(item.requirementIds || []).length}</td>
            <td>{(item.caseIds || []).length || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function CasesTable({ items, onOpen }) {
  return (
    <table className="rqa-table">
      <thead><tr><th>ID</th><th>标题</th><th>优先级</th><th>风险</th><th>状态</th><th>层</th><th>测试点</th><th>自动化</th><th>更新</th></tr></thead>
      <tbody>
        {items.map((item) => (
          <tr key={item.id} className="rqa-click" onClick={() => onOpen('case', item.id)}>
            <td className="rqa-mono">{item.id}</td>
            <td>{item.title}</td>
            <td>{item.priority || '—'}</td>
            <td>{item.riskLevel || '—'}</td>
            <td><Status value={item.status} /></td>
            <td>{(item.testLayers || []).join('/') || '—'}</td>
            <td>{(item.testpointIds || []).length}</td>
            <td className="rqa-mono">{item.automation ? '已登记' : '未登记'}</td>
            <td className="rqa-muted">{item.updatedAt || item.createdAt || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function TraceTable({ trace, onOpen }) {
  const rows = (trace && trace.rows) || []
  return (
    <table className="rqa-table">
      <thead><tr><th>需求</th><th>状态</th><th>测试点</th><th>案例</th><th>自动化</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.requirementId}>
            <td><b className="rqa-mono">{row.requirementId}</b> {row.requirementTitle}</td>
            <td><Status value={row.requirementStatus} /></td>
            <td><Chips values={row.testpointIds} onPick={(id) => onOpen('testpoint', id)} /></td>
            <td><Chips values={row.caseIds} onPick={(id) => onOpen('case', id)} /></td>
            <td>{row.automatedCaseIds.length}/{row.caseIds.length}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GapsView({ governance, onOpen }) {
  const gaps = (governance && governance.gaps) || []
  const grouped = gaps.reduce((acc, item) => {
    acc[item.rootCause] = acc[item.rootCause] || []
    acc[item.rootCause].push(item)
    return acc
  }, {})
  if (!gaps.length) return <Empty>当前没有状态缺口。</Empty>
  return (
    <div className="rqa-stack">
      {Object.entries(grouped).map(([rootCause, rows]) => (
        <section className="rqa-card" key={rootCause}>
          <div className="rqa-card-head">
            <h3>{rootCause}</h3>
            <span className="rqa-muted">{rows.length} 条</span>
          </div>
          <table className="rqa-table">
            <thead><tr><th>目标</th><th>缺口</th><th>建议动作</th><th>优先级</th><th>详情</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.kind + row.targetId} className={row.targetType === 'module' ? '' : 'rqa-click'} onClick={() => row.targetType !== 'module' && onOpen(row.targetType, row.targetId)}>
                  <td className="rqa-mono">{row.targetId}</td>
                  <td>{row.label}</td>
                  <td className="rqa-mono">{row.action}</td>
                  <td>{row.priority}</td>
                  <td className="rqa-muted">{row.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  )
}

function GovernanceView({ governance, onOpen }) {
  const [taskQuery, setTaskQuery] = useState('')
  const [taskPriority, setTaskPriority] = useState('')
  const [taskRoot, setTaskRoot] = useState('')
  const summary = (governance && governance.summary) || {}
  const tasks = (governance && governance.tasks) || []
  const roots = Object.keys(summary.byRootCause || {})
  const filtered = tasks.filter((task) => (
    (!taskQuery || String(task.targetId + ' ' + task.title + ' ' + task.label).toLowerCase().includes(taskQuery.toLowerCase()))
    && (!taskPriority || task.priority === taskPriority)
    && (!taskRoot || task.rootCause === taskRoot)
  ))
  return (
    <div className="rqa-stack">
      <div className="rqa-kpis">
        <Kpi label="治理任务" value={summary.tasks || 0} />
        <Kpi label="P0" value={(summary.byPriority && summary.byPriority.P0) || 0} tone="state-warn-primary" />
        <Kpi label="P1" value={(summary.byPriority && summary.byPriority.P1) || 0} />
        <Kpi label="需业务决策" value={summary.needsDecision || 0} tone="state-warn-primary" />
        <Kpi label="可自动补关联" value={summary.autoFixable || 0} />
      </div>

      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>根因分布</h3>
          <span className="rqa-muted">缺口只覆盖已批准实体；任务列表已补全全量字段检查</span>
        </div>
        <table className="rqa-table">
          <thead><tr><th>根因</th><th>任务数</th></tr></thead>
          <tbody>
            {Object.entries(summary.byRootCause || {}).map(([root, count]) => (
              <tr key={root}><td className="rqa-mono">{root}</td><td>{count}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>治理任务</h3>
          <span className="rqa-muted">{filtered.length}/{tasks.length}</span>
        </div>
        <div className="rqa-filter">
          <input className="rqa-input" value={taskQuery} onChange={(event) => setTaskQuery(event.target.value)} placeholder="搜索任务/目标" />
          <select className="rqa-select" value={taskPriority} onChange={(event) => setTaskPriority(event.target.value)}>
            <option value="">全部优先级</option>
            {PRIORITIES.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
          <select className="rqa-select" value={taskRoot} onChange={(event) => setTaskRoot(event.target.value)}>
            <option value="">全部根因</option>
            {roots.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </div>
        <table className="rqa-table">
          <thead><tr><th>模块</th><th>目标</th><th>任务</th><th>根因</th><th>动作</th><th>优先级</th><th>状态</th></tr></thead>
          <tbody>
            {filtered.slice(0, 200).map((task) => (
              <tr key={task.taskId} className={task.targetType === 'module' ? '' : 'rqa-click'} onClick={() => task.targetType !== 'module' && onOpen(task.targetType, task.targetId)}>
                <td>{task.module || '—'}</td>
                <td className="rqa-mono">{task.targetId}</td>
                <td>{task.label}<div className="rqa-muted">{task.detail}</div></td>
                <td className="rqa-mono">{task.rootCause}</td>
                <td className="rqa-mono">{task.action}</td>
                <td>{task.priority}</td>
                <td>{task.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length > 200 ? <div className="rqa-muted">仅显示前 200 条；请用筛选缩小范围。</div> : null}
      </section>
    </div>
  )
}

function M01Group({ group, onOpen }) {
  const [open, setOpen] = useState(group.remaining > 0)
  return (
    <details
      className="rqa-m01-group"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span>{group.title}</span>
        <Progress done={group.done} total={group.total} />
      </summary>
      <div className="rqa-muted" style={{ padding: '0 14px 6px' }}>{M01_GROUP_HELP[group.id] || ''}</div>
      <ul className="rqa-list">
        {group.items.map((item) => {
          const missingNewTestpoint = item.targetType === 'testpoint'
            && /^M01-TP-(19|20|21|22)$/.test(item.id)
            && !item.done
          const canOpen = item.targetType !== 'decision' && item.targetType !== 'module' && !missingNewTestpoint
          return (
            <li key={item.id + item.detail}>
              <span className={item.done ? 'rqa-good' : 'rqa-warn'}>{item.done ? '✓' : '○'}</span>
              {canOpen ? (
                <button type="button" className="rqa-link rqa-mono" onClick={() => onOpen(item.targetType, item.targetId)}>{item.id}</button>
              ) : (
                <span className="rqa-mono">{item.id}</span>
              )}
              <span> {item.label}</span>
              <span className="rqa-muted"> · {item.detail}</span>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

function M01View({ checklist, onOpen }) {
  if (!checklist) return <Loading />
  return (
    <div className="rqa-stack">
      <section className="rqa-card">
        <div className="rqa-card-head">
          <h3>M01 治理清单</h3>
          <span className="rqa-muted">完成 {checklist.totals.done}/{checklist.totals.tasks}，剩余 {checklist.totals.remaining}</span>
        </div>
        <div className="rqa-muted" style={{ padding: '10px 14px 0' }}>
          “2/17”表示 17 个案例里只有 2 个已关联测试点，不是通过率；括号内是已完成/总数。
        </div>
        <div className="rqa-m01-groups">
          {checklist.groups.map((group) => (
            <M01Group key={group.id} group={group} onOpen={onOpen} />
          ))}
        </div>
      </section>
    </div>
  )
}

function ReportView({ report }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report || '')
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }
  return (
    <section className="rqa-card">
      <div className="rqa-card-head">
        <h3>模块质量报告</h3>
        <button type="button" className="rqa-btn" onClick={copy}>{copied ? '已复制' : '复制 Markdown'}</button>
      </div>
      <pre className="rqa-pre rqa-report">{report || '没有报告内容'}</pre>
    </section>
  )
}

export function RwaQaIcon({ size = 16 }) {
  return (
    <svg
      data-dsh-panel-entry="rwa-qa"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M5 6.2l1.2 1.2L8 5.4M5 10.2l1.2 1.2L8 9.4M9.2 6.4h2.2M9.2 10.4h2.2" />
    </svg>
  )
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props)
    this.state = { error: null }
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rqa-root">
          <div className="rqa-error" style={{ margin: 20 }}>
            工作台渲染失败：{this.state.error.message}
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function Workbench() {
  const initial = useMemo(() => readHash(), [])
  const [snapshot, setSnapshot] = useState(null)
  const [module, setModule] = useState(initial.module || '')
  const [tab, setTab] = useState(normalizeTab(initial.tab))
  const [q, setQ] = useState(initial.q || '')
  const [status, setStatus] = useState(initial.status || '')
  const [priority, setPriority] = useState(initial.priority || '')
  const [dimension, setDimension] = useState(initial.dimension || '')
  const [sort, setSort] = useState(initial.sort || 'updatedAt')
  const [page, setPage] = useState(initial.page || 0)
  const [data, setData] = useState({ items: [], total: 0 })
  const [trace, setTrace] = useState(null)
  const [ops, setOps] = useState(null)
  const [batch, setBatch] = useState(null)
  const [batches, setBatches] = useState([])
  const [assetTab, setAssetTab] = useState(ASSET_TABS.some(([key]) => key === initial.tab) ? initial.tab : 'cases')
  const [changes, setChanges] = useState({ items: [] })
  const [executions, setExecutions] = useState({ items: [] })
  const [quality, setQuality] = useState(null)
  const [assistantOpen, setAssistantOpen] = useState(false)
  const [assistantPrompt, setAssistantPrompt] = useState('')
  const [assistantBusy, setAssistantBusy] = useState(false)
  const [assistantRequests, setAssistantRequests] = useState([])
  const [governance, setGovernance] = useState(null)
  const [checklist, setChecklist] = useState(null)
  const [report, setReport] = useState('')
  const [detail, setDetail] = useState(null)
  const [editing, setEditing] = useState(false)
  const [proposals, setProposals] = useState([])
  const [confirmation, setConfirmation] = useState(null)
  const [confirmNote, setConfirmNote] = useState('')
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [writeBusy, setWriteBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  const openDetail = useCallback(async (type, id) => {
    if (!type || type === 'module' || type === 'decision' || !id) return
    setEditing(false)
    try {
      setDetail(await getJson('/entity?type=' + encodeURIComponent(type) + '&id=' + encodeURIComponent(id)))
    } catch (err) {
      setError(err.message)
    }
  }, [])

  const loadSnapshot = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setSnapshot(await getJson('/snapshot' + moduleQuery(module)))
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [module])

  const loadGovernance = useCallback(async () => {
    try {
      setGovernance(await getJson('/governance' + moduleQuery(module)))
    } catch (err) {
      setError(err.message)
    }
  }, [module])

  const loadTab = useCallback(async () => {
    setError('')
    try {
      if (['requirements', 'testpoints', 'cases'].includes(tab)) {
        const path = tab === 'requirements' ? '/requirements' : tab === 'testpoints' ? '/testpoints' : '/cases'
        const result = await getJson(path + listQuery({ module, q, status, priority, dimension, sort, page }))
        setData({ items: result.items || [], total: result.total || 0 })
      }
      if (tab === 'ops' || tab === 'tasks' || tab === 'start') {
        setOps(await getJson('/ops'))
        const batchData = await getJson('/assistant/test-batches')
        setBatches(batchData.items || [])
        setBatch((batchData.items || [])[0] || null)
      }
      if (tab === 'reports') {
        setExecutions(await getJson('/executions'))
        setQuality(await getJson('/quality'))
      }
      if (tab === 'changes') {
        setChanges(await getJson('/changes'))
        setProposals((await getJson('/proposals?status=PROPOSED')).items || [])
      }
      if (tab === 'executions') setExecutions(await getJson('/executions'))
      if (tab === 'quality') setQuality(await getJson('/quality'))
      if (tab === 'trace') setTrace(await getJson('/trace' + moduleQuery(module)))
      if (tab === 'gaps' || tab === 'governance') {
        if (!governance) await loadGovernance()
      }
      if (tab === 'm01') setChecklist(await getJson('/m01-checklist'))
      if (tab === 'proposals') setProposals((await getJson('/proposals?status=PROPOSED')).items || [])
      if (tab === 'report') setReport((await getJson('/report' + moduleQuery(module))).markdown || '')
    } catch (err) {
      setError(err.message)
    }
  }, [tab, module, q, status, priority, dimension, sort, page, governance, loadGovernance])

  useEffect(() => { loadSnapshot() }, [loadSnapshot])
  useEffect(() => { loadGovernance() }, [loadGovernance])
  useEffect(() => { loadTab() }, [loadTab])
  useEffect(() => {
    if (!batch || !['QUEUED', 'RUNNING', 'PAUSED', 'INTERRUPTED'].includes(batch.status)) return undefined
    const timer = window.setInterval(async () => {
      try {
        const data = await getJson('/assistant/test-batches/' + batch.requestId)
        setBatch(data.batch)
      } catch {
        // Keep the last known batch state.
      }
    }, 2000)
    return () => window.clearInterval(timer)
  }, [batch && batch.requestId, batch && batch.status])
  useEffect(() => {
    if (initial.id) {
      const type = entityTypeFromId(initial.id)
      if (type) openDetail(type, initial.id)
    }
  }, [initial.id, openDetail])
  useEffect(() => {
    writeHash({
      module, tab, q, status, priority, dimension, sort, page,
      id: detail && detail.entity ? detail.entity.id : '',
    })
  }, [module, tab, q, status, priority, dimension, sort, page, detail])

  const refreshAfterWrite = useCallback(async (type, id, message) => {
    setNotice(message || '已保存')
    setEditing(false)
    await loadSnapshot()
    await loadGovernance()
    if (type && id) await openDetail(type, id)
    if (tab === 'proposals') {
      try { setProposals((await getJson('/proposals?status=PROPOSED')).items || []) } catch { /* ignore */ }
    }
    await loadTab()
  }, [loadSnapshot, loadGovernance, openDetail, tab, loadTab])

  const handleSaved = useCallback(async (data, type) => {
    const entity = data.case || data.testpoint || data.requirement
    if (entity) await refreshAfterWrite(type, entity.id, '已保存为 ' + entity.status + '（未批准）')
  }, [refreshAfterWrite])

  const handleReview = useCallback(async () => {
    if (!detail || !detail.entity) return
    const type = detail.type
    if (!['testpoint', 'case'].includes(type)) return
    setWriteBusy(true)
    setNotice('')
    try {
      const collection = type === 'case' ? 'cases' : 'testpoints'
      await writeJson('/' + collection + '/' + detail.entity.id + '/review', 'POST', {
        expectedVersion: detail.entity.version || 1,
        note: 'workbench review',
      })
      await refreshAfterWrite(type, detail.entity.id, '已提交复核（REVIEWED）')
    } catch (err) {
      setNotice(err.code === 'QA_CASE_INCOMPLETE' || err.code === 'QA_TESTPOINT_INCOMPLETE'
        ? '字段还不完整，不能提交复核：' + err.message
        : err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [detail, refreshAfterWrite])

  const openConfirm = useCallback(async () => {
    if (!detail || !detail.entity) return
    setNotice('')
    try {
      const data = await writeJson('/confirmations/issue', 'POST', {
        targetType: detail.type,
        targetId: detail.entity.id,
        version: detail.entity.version || 1,
      })
      setConfirmation(data.confirmation)
      setConfirmNote('')
    } catch (err) {
      setNotice(err.message)
    }
  }, [detail])

  const doConfirm = useCallback(async () => {
    if (!confirmation) return
    setConfirmBusy(true)
    setNotice('')
    try {
      await writeJson('/confirmations/confirm', 'POST', {
        token: confirmation.token,
        note: confirmNote,
      })
      if (confirmation.targetType === 'baseline') {
        setConfirmation(null)
        await loadTab()
        await loadSnapshot()
        setNotice('已本人批准，生成不可变 Approved Baseline')
      } else {
        const type = detail ? detail.type : confirmation.targetType
        const id = detail && detail.entity ? detail.entity.id : confirmation.targetId
        setConfirmation(null)
        await refreshAfterWrite(type, id, '已本人确认并写入 APPROVED')
      }
    } catch (err) {
      setNotice(err.code === 'QA_CONFIRMATION_STALE'
        ? '内容或版本已变化，令牌失效；请重新发起确认'
        : err.message)
    } finally {
      setConfirmBusy(false)
    }
  }, [confirmation, confirmNote, detail, refreshAfterWrite])

  const handleApproveBaseline = useCallback(async (baselineArg) => {
    const baseline = baselineArg || (ops && ops.latestBaseline)
    if (!baseline) return
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/confirmations/issue', 'POST', {
        targetType: 'baseline',
        targetId: baseline.baselineId,
        version: baseline.version || 1,
      })
      setConfirmation(data.confirmation)
      setConfirmNote('')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [ops])

  const handleScanChanges = useCallback(async () => {
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/changes/scan', 'POST', {})
      await loadTab()
      setNotice('变更分析完成：新增 ' + ((data.created || []).length) + ' 条记录')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [loadTab])

  const handleSelectBatch = useCallback(async (id) => {
    if (!id) return
    try {
      const data = await getJson('/assistant/test-batches/' + id)
      setBatch(data.batch)
    } catch (err) {
      setNotice(err.message)
    }
  }, [])

  const handleCreateBatch = useCallback(async (mode, prompt) => {
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/ai/test-tasks', 'POST', { module: module || 'M01', mode, prompt: prompt || '' })
      setBatch(data.batch)
      setBatches((current) => [data.batch, ...current.filter((item) => item.requestId !== data.batch.requestId)])
      setNotice('测试计划已生成，请确认后开始')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [module])

  const handleConfirmBatch = useCallback(async () => {
    if (!batch) return
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/assistant/test-batches/' + batch.requestId + '/confirm', 'POST', {})
      setBatch(data.batch)
      setBatches((current) => current.map((item) => item.requestId === data.batch.requestId ? data.batch : item))
      setNotice('批次已确认，将自动执行全部选中案例')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [batch])

  const handleBatchAction = useCallback(async (action) => {
    if (!batch) return
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/assistant/test-batches/' + batch.requestId + '/' + action, 'POST', {})
      setBatch(data.batch)
      setNotice(action === 'pause' ? '已请求暂停' : action === 'resume' ? '已继续执行' : action === 'cancel' ? '已取消' : '已重试失败项')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [batch])

  const handleRunExecution = useCallback(async (caseId) => {
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/executions/run', 'POST', { caseId })
      await loadTab()
      await loadSnapshot()
      const run = data.execution && data.execution.run
      if (run) {
        setNotice(run.status === 'PASS'
          ? ('执行通过：' + run.runId)
          : (run.status === 'BLOCKED' ? ('暂时无法执行：' + (run.note || '环境不满足')) : ('执行完成：' + labelOf(run.status) + ' · ' + run.runId)))
      } else {
        setNotice('执行已返回，请刷新查看结果')
      }
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [loadTab, loadSnapshot])

  const executeAssistantRequest = useCallback(async (request) => {
    setAssistantBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/assistant/test-requests/' + request.requestId + '/execute', 'POST', {})
      setAssistantRequests((current) => current.map((item) => item.requestId === request.requestId ? data.request : item))
      await loadTab()
      await loadSnapshot()
      setNotice('助手执行完成：' + labelOf(data.request.executionStatus))
    } catch (err) {
      setNotice(err.message)
    } finally {
      setAssistantBusy(false)
    }
  }, [loadTab, loadSnapshot])

  const submitAssistant = useCallback(async () => {
    if (!assistantPrompt.trim()) return
    setAssistantBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/assistant/test-requests', 'POST', {
        prompt: assistantPrompt,
        module: module || undefined,
      })
      setAssistantRequests((current) => [data.request, ...current])
      setAssistantPrompt('')
      setNotice('AI 已生成测试方案；执行前会检查正式版本和环境条件。')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setAssistantBusy(false)
    }
  }, [assistantPrompt, module])

  const handleCreateBaseline = useCallback(async () => {
    setWriteBusy(true)
    setNotice('')
    try {
      const data = await writeJson('/baselines/candidate', 'POST', {
        module: module || 'M01',
        label: (module || 'M01') + ' candidate baseline',
      })
      await loadTab()
      await loadSnapshot()
      setNotice('已生成 Candidate Baseline：' + data.baseline.baselineId + '（仍未批准）')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [module, loadTab, loadSnapshot])

  const handleGovernanceAction = useCallback(async (task, action) => {
    setWriteBusy(true)
    setNotice('')
    try {
      await writeJson('/governance-tasks/' + task.taskId + '/' + action, 'POST', {
        expectedVersion: task.version,
        note: action === 'transfer' ? '转人工处理' : 'AI Ops 治理操作',
      })
      await loadTab()
      await loadSnapshot()
      setNotice(action === 'close' ? '治理任务已关闭；关闭前质量门禁已通过' : (action === 'transfer' ? '已转人工处理' : '已重扫'))
    } catch (err) {
      setNotice(err.code === 'QA_GOVERNANCE_GATE_FAILED'
        ? '关闭前质量门禁未通过，任务仍保持在 REVIEW'
        : err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [loadTab, loadSnapshot])

  const handleProposal = useCallback(async (proposal, action) => {
    setWriteBusy(true)
    setNotice('')
    try {
      await writeJson('/proposals/' + proposal.proposalId + '/' + action, 'POST', { note: 'workbench ' + action })
      await refreshAfterWrite('', '', action === 'apply' ? '建议已应用（未批准；如需复核请点“提交复核”）' : '建议已拒绝')
    } catch (err) {
      setNotice(err.message)
    } finally {
      setWriteBusy(false)
    }
  }, [refreshAfterWrite])

  const modules = (snapshot && snapshot.modules) || []
  const title = module ? (modules.find((item) => item.id === module) || {}).name || module : '全部模块'
  const tasks = (governance && governance.tasks) || []

  const activeSection = sectionOfTab(tab)
  const goSection = (key) => {
    if (key === 'home') setTab('ops')
    else if (key === 'start') setTab('start')
    else if (key === 'changes') setTab('changes')
    else if (key === 'scope') setTab('scope')
    else if (key === 'issues') setTab('issues')
    else if (key === 'reports') setTab('reports')
    else if (key === 'settings') setTab('settings')
    else setTab(key)
    setPage(0)
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="rqa-root">
      <style>{CSS}</style>
      <header className="rqa-head">
        <div>
          <div className="rqa-kicker">RWA INTELLIGENT QA MANAGER · AI SUPERVISED</div>
          <h2>AI 智能测试工作台 <span className="rqa-muted">{title}</span></h2>
        </div>
        <div className="rqa-actions">
          <input
            className="rqa-input"
            value={q}
            onChange={(event) => { setQ(event.target.value); setPage(0) }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && q.trim()) {
                setStatus('')
                setPriority('')
                setDimension('')
                setTab('cases')
                setAssetTab('cases')
                setPage(0)
              }
            }}
            placeholder="搜索 ID/标题，Enter 查案例"
          />
          <select className="rqa-select" value={module} onChange={(event) => { setModule(event.target.value); setPage(0) }}>
            <option value="">全部模块</option>
            {modules.map((item) => <option key={item.id} value={item.id}>{item.id} {item.name}</option>)}
          </select>
          <button type="button" className="rqa-btn" onClick={copyLink}>{copied ? '已复制' : '复制链接'}</button>
          <button type="button" className="rqa-btn" onClick={() => { setQ(''); setStatus(''); setPriority(''); setDimension(''); setModule(''); setPage(0) }}>清空筛选</button>
          <button type="button" className="rqa-btn" onClick={() => { loadSnapshot(); loadGovernance(); loadTab() }}>刷新</button>
          <span className="rqa-badge">只读</span>
        </div>
      </header>

      <nav className="rqa-tabs">
        {SECTIONS.map(([key, label]) => (
          <button
            type="button"
            key={key}
            className={'rqa-tab' + (activeSection === key ? ' on' : '')}
            onClick={() => goSection(key)}
          >
            {label}
          </button>
        ))}
      </nav>
      {activeSection === 'assets' ? (
        <nav className="rqa-subtabs">
          {ASSET_TABS.map(([key, label]) => (
            <button
              type="button"
              key={key}
              className={'rqa-subtab' + (tab === key ? ' on' : '')}
              onClick={() => { setAssetTab(key); setTab(key); setPage(0) }}
            >
              {label}
            </button>
          ))}
        </nav>
      ) : null}

      <div className="rqa-body">
        {error ? <div className="rqa-error">{error}</div> : null}
        {notice ? <div className="rqa-hint">{notice}</div> : null}
        {q.trim() && !['requirements', 'testpoints', 'cases'].includes(tab) ? (
          <div className="rqa-hint">
            搜索只作用于需求/测试点/案例列表。按 Enter 跳到「案例」，或先点上方列表页签；当前只看“{SECTIONS.find(([key]) => key === activeSection)?.[1]}”。
          </div>
        ) : null}
        {loading ? <Loading /> : null}
        {!loading && snapshot ? (
          <>
            {['requirements', 'testpoints', 'cases'].includes(tab) ? (
              <FilterBar
                tab={tab}
                q={q} setQ={setQ}
                status={status} setStatus={setStatus}
                priority={priority} setPriority={setPriority}
                dimension={dimension} setDimension={setDimension}
                sort={sort} setSort={setSort}
                total={data.total} page={page} setPage={setPage}
              />
            ) : null}
            {tab === 'ops' ? <OpsView module={module} ops={ops} onOpen={openDetail} onGovernanceAction={handleGovernanceAction} onCreateBaseline={handleCreateBaseline} onApproveBaseline={() => handleApproveBaseline()} onGoTasks={() => goSection('tasks')} batch={batch} batches={batches} onCreateBatch={handleCreateBatch} onConfirmBatch={handleConfirmBatch} onBatchAction={handleBatchAction} onSelectBatch={handleSelectBatch} busy={writeBusy} /> : null}
            {tab === 'start' ? <StartCheckPage module={module} batch={batch} batches={batches} onCreateBatch={handleCreateBatch} onConfirmBatch={handleConfirmBatch} onBatchAction={handleBatchAction} onSelectBatch={handleSelectBatch} busy={writeBusy} /> : null}
            {tab === 'scope' ? <ScopeWorkspace module={module} /> : null}
            {tab === 'issues' ? <IssuesPage /> : null}
            {tab === 'reports' ? <ReportsPage executions={executions} quality={quality} onApproveBaseline={handleApproveBaseline} onOpen={openDetail} onRun={handleRunExecution} busy={writeBusy} /> : null}
            {tab === 'settings' ? <SettingsPage /> : null}
            {tab === 'tasks' ? <TasksPage ops={ops} onGovernanceAction={handleGovernanceAction} onOpen={openDetail} busy={writeBusy} /> : null}
            {tab === 'changes' ? <ChangesPage changes={changes.items || []} proposals={proposals} onApply={(proposal) => handleProposal(proposal, 'apply')} onReject={(proposal) => handleProposal(proposal, 'reject')} onOpen={openDetail} onScan={handleScanChanges} busy={writeBusy} /> : null}
            {tab === 'executions' ? <ExecutionsPage executions={executions} onRun={handleRunExecution} busy={writeBusy} /> : null}
            {tab === 'quality' ? <QualityPage quality={quality} onApproveBaseline={handleApproveBaseline} onOpen={openDetail} busy={writeBusy} /> : null}
            {tab === 'overview' ? <Overview snapshot={snapshot} governance={governance} onModule={(id) => { setModule(id); setTab('overview') }} /> : null}
            {tab === 'requirements' ? <RequirementsTable items={data.items} onOpen={openDetail} /> : null}
            {tab === 'testpoints' ? <TestpointsTable items={data.items} onOpen={openDetail} /> : null}
            {tab === 'cases' ? <CasesTable items={data.items} onOpen={openDetail} /> : null}
            {tab === 'trace' ? <TraceTable trace={trace} onOpen={openDetail} /> : null}
            {tab === 'gaps' ? <GapsView governance={governance} onOpen={openDetail} /> : null}
            {tab === 'governance' ? <GovernanceView governance={governance} onOpen={openDetail} /> : null}
            {tab === 'm01' ? <M01View checklist={checklist} onOpen={openDetail} /> : null}
            {tab === 'proposals' ? (
              <ProposalsView
                proposals={proposals}
                onApply={(proposal) => handleProposal(proposal, 'apply')}
                onReject={(proposal) => handleProposal(proposal, 'reject')}
                onOpen={openDetail}
                busy={writeBusy}
              />
            ) : null}
            {tab === 'report' ? <ReportView report={report} /> : null}
            {['requirements', 'testpoints', 'cases'].includes(tab) && !data.items.length
              ? <Empty>当前筛选没有数据。</Empty>
              : null}
          </>
        ) : null}
      </div>

      <Detail
        detail={detail}
        tasks={tasks}
        onClose={() => setDetail(null)}
        onPick={openDetail}
        onEdit={detail ? () => setEditing(true) : null}
        onReview={detail && ['testpoint', 'case'].includes(detail.type)
          && ['PROPOSED', 'REVIEWED'].includes(detail.entity.status)
          ? handleReview
          : null}
        onConfirm={detail && (
          detail.entity.status === 'REVIEWED'
          || (['APPROVED', 'AUTOMATED'].includes(detail.entity.status) && detail.entity.confirmationStatus !== 'CONFIRMED')
        ) ? openConfirm : null}
        busy={writeBusy}
      />
      {editing && detail ? (
        <EditDrawer detail={detail} onClose={() => setEditing(false)} onSaved={handleSaved} />
      ) : null}
      <AssistantPanel
        open={assistantOpen}
        setOpen={setAssistantOpen}
        prompt={assistantPrompt}
        setPrompt={setAssistantPrompt}
        requests={assistantRequests}
        onSubmit={submitAssistant}
        onExecute={executeAssistantRequest}
        busy={assistantBusy}
      />
      <ConfirmDialog
        confirmation={confirmation}
        note={confirmNote}
        setNote={setConfirmNote}
        onClose={() => setConfirmation(null)}
        onConfirm={doConfirm}
        busy={confirmBusy}
      />
    </div>
  )
}

export function RwaQaWorkbench() {
  return (
    <ErrorBoundary>
      <Workbench />
    </ErrorBoundary>
  )
}

const CSS = `
.rqa-root { display:flex; flex-direction:column; height:100%; min-height:0; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); }
.rqa-head { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; padding:18px 22px 12px; border-bottom:1px solid var(--dsw-alias-border-l1); flex-wrap:wrap; }
.rqa-kicker { font-size:10px; letter-spacing:.12em; color:var(--dsw-alias-label-secondary); }
.rqa-head h2 { margin:4px 0 0; font-size:18px; font-weight:600; }
.rqa-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.rqa-select, .rqa-btn, .rqa-input { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l1); border-radius:7px; padding:6px 10px; font-size:12px; }
.rqa-input { min-width:220px; }
.rqa-btn { cursor:pointer; }
.rqa-btn:hover { border-color:var(--dsw-alias-border-l2); }
.rqa-btn:disabled { opacity:.45; cursor:default; }
.rqa-badge { font-size:11px; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; padding:3px 8px; color:var(--dsw-alias-label-secondary); }
.rqa-tabs { display:flex; gap:2px; padding:0 18px; border-bottom:1px solid var(--dsw-alias-border-l1); overflow-x:auto; }
.rqa-subtabs { display:flex; gap:4px; padding:8px 22px 0; border-bottom:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base); }
.rqa-subtab { border:0; background:transparent; color:var(--dsw-alias-label-secondary); padding:6px 10px; font-size:12px; cursor:pointer; border-bottom:2px solid transparent; }
.rqa-subtab.on { color:var(--dsw-alias-brand-primary); border-bottom-color:var(--dsw-alias-brand-primary); }
.rqa-btn.on { color:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); }
.rqa-assistant-toggle { position:fixed; right:22px; bottom:18px; z-index:60; border:1px solid var(--dsw-alias-brand-primary); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-brand-primary); border-radius:999px; padding:8px 14px; font-size:12px; cursor:pointer; box-shadow:0 4px 16px rgba(0,0,0,.15); }
.rqa-assistant { position:fixed; right:20px; bottom:18px; z-index:60; width:min(420px,92vw); max-height:70vh; display:flex; flex-direction:column; background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:12px; box-shadow:0 10px 36px rgba(0,0,0,.22); overflow:hidden; }
.rqa-assistant-body { padding:12px 14px; overflow:auto; display:flex; flex-direction:column; gap:8px; }
.rqa-assistant-request { border-top:1px solid var(--dsw-alias-border-l1); padding-top:8px; font-size:12px; line-height:1.5; }
.rqa-scope { display:grid; grid-template-columns:260px minmax(0,1fr) 340px; gap:14px; align-items:start; }
.rqa-scope-tree, .rqa-scope-detail, .rqa-scope-ai { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:12px; padding:12px 14px; min-width:0; }
.rqa-scope-tree { max-height:calc(100vh - 210px); overflow:auto; }
.rqa-scope-ai { max-height:calc(100vh - 210px); overflow:auto; display:flex; flex-direction:column; gap:8px; }
.rqa-scope-group { display:flex; flex-direction:column; gap:2px; margin-bottom:8px; }
.rqa-scope-item { display:flex; justify-content:space-between; align-items:center; gap:8px; border:0; background:transparent; color:var(--dsw-alias-label-primary); padding:7px 8px; border-radius:7px; text-align:left; font-size:12px; cursor:pointer; }
.rqa-scope-item:hover { background:var(--dsw-alias-bg-layer-2); }
.rqa-scope-item.on { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-brand-primary); }
.rqa-scope-child { padding-left:20px; font-size:11px; color:var(--dsw-alias-label-secondary); }
.rqa-scope-fields { display:flex; flex-direction:column; gap:2px; margin-top:10px; }
.rqa-scope-field { display:grid; grid-template-columns:110px minmax(0,1fr); gap:10px; padding:7px 0; border-top:1px solid var(--dsw-alias-border-l1); }
.rqa-scope-label { font-size:12px; color:var(--dsw-alias-label-secondary); }
.rqa-scope-value { font-size:12px; line-height:1.6; white-space:pre-wrap; word-break:break-word; }
.rqa-suggestion { display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:8px; }
@media (max-width:1200px){ .rqa-scope{grid-template-columns:1fr} .rqa-scope-tree,.rqa-scope-ai{max-height:none} }
.rqa-tab { border:0; background:transparent; color:var(--dsw-alias-label-secondary); padding:10px 12px; font-size:12.5px; cursor:pointer; border-bottom:2px solid transparent; white-space:nowrap; }
.rqa-tab.on { color:var(--dsw-alias-brand-primary); border-bottom-color:var(--dsw-alias-brand-primary); }
.rqa-body { flex:1; min-height:0; overflow:auto; padding:16px 22px 28px; }
.rqa-stack { display:flex; flex-direction:column; gap:14px; }
.rqa-kpis { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }
.rqa-ops-grid { display:grid; grid-template-columns:1.2fr 1fr; gap:14px; }
.rqa-ops-baseline { padding:12px 14px; }
.rqa-task-actions { display:flex; gap:6px; flex-wrap:wrap; }
.rqa-batch { margin-top:10px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; display:flex; flex-direction:column; gap:8px; }
.rqa-batch-head { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }
.rqa-batch-head .rqa-status { margin-left:6px; }
.rqa-batch-details { margin-top:8px; border-top:1px dashed var(--dsw-alias-border-l1); padding-top:6px; }
.rqa-batch-details summary { cursor:pointer; font-size:12px; font-weight:600; color:var(--dsw-alias-label-primary); padding:4px 0; }
.rqa-batch-details .rqa-table { margin-top:6px; }
.rqa-kpi { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:10px; padding:12px 14px; }
.rqa-kpi-value { font-size:24px; font-weight:650; line-height:1.1; }
.rqa-kpi-label { margin-top:5px; font-size:11.5px; color:var(--dsw-alias-label-secondary); }
.rqa-card { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:10px; overflow:hidden; }
.rqa-card-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.rqa-card-head h3 { margin:0; font-size:13px; font-weight:600; }
.rqa-table { width:100%; border-collapse:collapse; font-size:12px; }
.rqa-table th { text-align:left; color:var(--dsw-alias-label-secondary); font-weight:500; padding:8px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); position:sticky; top:0; z-index:1; }
.rqa-table td { padding:8px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); vertical-align:top; }
.rqa-table tr:last-child td { border-bottom:0; }
.rqa-click { cursor:pointer; }
.rqa-click:hover td { background:var(--dsw-alias-bg-layer-2); }
.rqa-inner-table { border:1px solid var(--dsw-alias-border-l1); border-radius:8px; }
.rqa-mono { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:11.5px; }
.rqa-muted { color:var(--dsw-alias-label-secondary); font-size:12px; }
.rqa-good { color:var(--dsw-alias-state-success-primary); font-weight:600; }
.rqa-bad, .rqa-warn { color:var(--dsw-alias-state-warn-primary); font-weight:600; }
.rqa-status { display:inline-block; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; padding:1px 7px; font-size:10.5px; white-space:nowrap; }
.rqa-status.rqa-ok { color:var(--dsw-alias-state-success-primary); border-color:var(--dsw-alias-state-success-primary); }
.rqa-status.rqa-warn { color:var(--dsw-alias-state-warn-primary); border-color:var(--dsw-alias-state-warn-primary); }
.rqa-status.rqa-err { color:var(--dsw-alias-state-error-primary); border-color:var(--dsw-alias-state-error-primary); }
.rqa-status.rqa-accent { color:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); }
.rqa-status.rqa-idle { color:var(--dsw-alias-state-idle-primary); }
.rqa-chips { display:inline-flex; flex-wrap:wrap; gap:4px; }
.rqa-chip { border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); border-radius:5px; padding:1px 6px; font-size:10.5px; cursor:pointer; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
.rqa-chip:hover { border-color:var(--dsw-alias-brand-primary); }
.rqa-link { border:0; background:transparent; color:var(--dsw-alias-brand-primary); cursor:pointer; padding:0 3px; font-size:12px; }
.rqa-list { margin:0; padding:10px 14px 12px 30px; font-size:12px; line-height:1.7; }
.rqa-list li { margin:2px 0; }
.rqa-empty { padding:34px 16px; text-align:center; color:var(--dsw-alias-label-secondary); font-size:12.5px; }
.rqa-error { margin-bottom:12px; border:1px solid var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); background:var(--dsw-alias-bg-layer-1); border-radius:8px; padding:9px 12px; font-size:12px; }
.rqa-hint { margin-bottom:12px; border:1px solid var(--dsw-alias-state-warn-primary); color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1); border-radius:8px; padding:9px 12px; font-size:12px; line-height:1.6; }
.rqa-pre { margin:0; padding:10px 12px; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; font-size:11px; line-height:1.55; overflow:auto; white-space:pre-wrap; }
.rqa-form { display:flex; flex-direction:column; gap:10px; padding-bottom:20px; }
.rqa-field { display:flex; flex-direction:column; gap:5px; font-size:12px; }
.rqa-field > span { color:var(--dsw-alias-label-secondary); }
.rqa-field .rqa-input, .rqa-field .rqa-select, .rqa-field .rqa-textarea { width:100%; box-sizing:border-box; }
.rqa-textarea { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l1); border-radius:7px; padding:8px 10px; font-size:12px; line-height:1.55; resize:vertical; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
.rqa-form-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:12px 0; }
.rqa-proposal .rqa-form-actions { padding:10px 14px; }
.rqa-proposal .rqa-card-head { align-items:flex-start; }
.rqa-confirm { width:min(560px,92vw); }
.rqa-report { max-height:calc(100vh - 260px); }
.rqa-filter { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 0 12px; }
.rqa-filter .rqa-input { min-width:240px; }
.rqa-spacer { flex:1; }
.rqa-progress { position:relative; height:16px; min-width:120px; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); border-radius:999px; overflow:hidden; }
.rqa-progress > div { height:100%; background:var(--dsw-alias-brand-primary); opacity:.55; }
.rqa-progress > span { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:10px; color:var(--dsw-alias-label-primary); }
.rqa-m01-groups { display:flex; flex-direction:column; }
.rqa-m01-group { border-bottom:1px solid var(--dsw-alias-border-l1); }
.rqa-m01-group:last-child { border-bottom:0; }
.rqa-m01-group > summary { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:10px 14px; cursor:pointer; font-size:12.5px; }
.rqa-m01-group > summary::-webkit-details-marker { display:none; }
.rqa-drawer-mask { position:fixed; inset:0; z-index:80; background:rgba(0,0,0,.28); display:flex; justify-content:flex-end; }
.rqa-drawer { width:min(720px,92vw); height:100%; background:var(--dsw-alias-bg-overlay); border-left:1px solid var(--dsw-alias-border-l1); display:flex; flex-direction:column; box-shadow:-12px 0 32px rgba(0,0,0,.18); }
.rqa-drawer-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:16px 18px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.rqa-drawer-head h3 { margin:4px 0 0; font-size:15px; }
.rqa-drawer-body { flex:1; min-height:0; overflow:auto; padding:14px 18px 24px; }
.rqa-section { padding:10px 0 12px; border-bottom:1px solid var(--dsw-alias-border-l1); font-size:12.5px; line-height:1.6; }
.rqa-section:last-child { border-bottom:0; }
.rqa-section h4 { margin:0 0 7px; font-size:12px; color:var(--dsw-alias-label-secondary); font-weight:600; }
.rqa-kv { display:grid; grid-template-columns:110px 1fr; gap:8px; padding:2px 0; }
.rqa-kv > span { color:var(--dsw-alias-label-secondary); }
.rqa-kv-grid { display:grid; grid-template-columns:1fr 1fr; gap:4px 16px; }
.rqa-section ul { margin:0; padding-left:18px; }
@media (max-width:1100px){ .rqa-kpis{grid-template-columns:repeat(2,minmax(0,1fr))} .rqa-kv-grid{grid-template-columns:1fr} .rqa-input{min-width:160px} .rqa-ops-grid{grid-template-columns:1fr} }
`

export function apply(ctx) {
  const slots = ctx.slots
  if (!slots || typeof slots.inject !== 'function' || typeof slots.register !== 'function') return
  const disposers = []
  disposers.push(slots.inject('sidebar.panellist', () => slots.register({
    name: 'sidebar.panellist',
    id: 'rwa-qa',
    order: 30,
    label: () => 'RWA QA',
  }, RwaQaIcon)))
  disposers.push(slots.inject('main', () => slots.register({
    name: 'main',
    key: 'rwa-qa',
  }, RwaQaWorkbench)))
  const dispose = () => {
    for (const fn of disposers.splice(0)) {
      try { fn() } catch { /* ignore unload errors */ }
    }
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => dispose)
  return dispose
}
