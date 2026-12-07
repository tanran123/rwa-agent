import { appKnowledge, knowledgeSummary } from '../knowledge/app-knowledge.mjs'

export function buildAiPlanPrompt(batch, knowledge) {
  const selected = (batch.plan.selected || []).map((item) => item.caseId + ' ' + item.title).slice(0, 20)
  const excluded = (batch.plan.excluded || []).map((item) => item.caseId + '：' + item.reason).slice(0, 30)
  return [
    '你是 RWA 银行监管计量系统的测试规划助手。',
    '请用中文输出一段简洁的测试任务说明，必须包含：',
    '1. 测试目标与范围；',
    '2. 已确认的应用知识；',
    '3. 当前计划选中的案例；',
    '4. 排除案例的主要原因；',
    '5. 风险与待验证项；',
    '6. 建议的下一步。',
    '严格约束：不要改变已确定的计划；不要声称测试已经执行；不要编造页面、API、数据表或监管规则；没有依据的内容写“待验证”。',
    '',
    '应用知识：',
    knowledgeSummary(knowledge),
    '',
    '批次模式：' + (batch.mode === 'FORMAL_BATCH' ? '正式批次' : '日常检查批次'),
    '选中案例：' + (selected.join('；') || '无'),
    '排除案例：' + (excluded.join('；') || '无'),
    '计划计数：' + JSON.stringify(batch.plan.counts),
  ].join('\n')
}

export function attachAiResult(batch, result, prompt) {
  batch.taskType = 'AI_MODULE'
  batch.prompt = prompt
  batch.ai = result
    ? {
      status: 'READY',
      provider: result.provider || '',
      model: result.model || '',
      summary: String(result.text || '').slice(0, 6000),
      generatedAt: new Date().toISOString(),
    }
    : {
      status: 'FALLBACK',
      provider: '',
      model: '',
      summary: 'DSH AI 当前不可用；已保留确定性测试计划，可继续确认执行。',
      generatedAt: new Date().toISOString(),
    }
  return batch
}
