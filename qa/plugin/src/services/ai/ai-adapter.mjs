function textOf(message) {
  return { role: 'user', content: [{ type: 'text', text: String(message || '') }] }
}

export function aiSelection(ctx) {
  try {
    const selection = ctx.agentDefaultModel && ctx.agentDefaultModel.currentSelection
      ? ctx.agentDefaultModel.currentSelection()
      : null
    return selection || null
  } catch {
    return null
  }
}

export async function aiGenerate(ctx, { system = '', prompt = '', maxTokens = 900, sessionId = 'rwa-qa-manager', signal } = {}) {
  if (!ctx.llm || typeof ctx.llm.stream !== 'function') {
    throw new Error('DSH LLM 服务不可用')
  }
  const selection = aiSelection(ctx)
  if (!selection || !selection.provider || !selection.model) {
    throw new Error('DSH 默认模型未配置')
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 30000)
  const onAbort = () => controller.abort()
  if (signal) signal.addEventListener('abort', onAbort, { once: true })
  try {
    let text = ''
    const events = []
    const stream = ctx.llm.stream({
      provider: selection.provider,
      model: selection.model,
      messages: [textOf(prompt)],
      system: system || undefined,
      maxTokens,
      sessionId,
      signal: controller.signal,
    })
    for await (const chunk of stream) {
      if (!chunk) continue
      if (events.length < 20) events.push(chunk.type)
      if (chunk.type === 'text-delta') text += chunk.text || ''
      if (chunk.type === 'block-end' && chunk.block && chunk.block.type === 'text') text += chunk.block.text || ''
    }
    return { text: text.trim(), provider: selection.provider, model: selection.model, events }
  } finally {
    clearTimeout(timer)
    if (signal) signal.removeEventListener('abort', onAbort)
  }
}
