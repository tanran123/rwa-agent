import fs from 'node:fs'
import path from 'node:path'
import { qaDir, repoRoot } from './paths.mjs'

const DEFAULT_POLICY = {
  levels: {
    A0: { requiresApproval: false, formalConclusion: false, allowsWriteTests: false },
    A1: { requiresApproval: 'RUN', formalConclusion: false, allowsWriteTests: false },
    A2: { requiresApproval: 'RUN', formalConclusion: false, allowsWriteTests: true },
    A3: { requiresApproval: ['RUN', 'FORMAL_CONCLUSION'], formalConclusion: true, allowsWriteTests: false },
  },
  budget: { maxUsdPerTask: 5, hardCapUsd: 20, timeoutMinutes: 45, heartbeatMinutes: 10 },
}

export function loadPolicy(root = repoRoot()) {
  const file = path.join(qaDir(root), 'claude', 'policy.json')
  try {
    const policy = JSON.parse(fs.readFileSync(file, 'utf8'))
    return { ...DEFAULT_POLICY, ...policy, levels: { ...DEFAULT_POLICY.levels, ...(policy.levels || {}) }, budget: { ...DEFAULT_POLICY.budget, ...(policy.budget || {}) } }
  } catch {
    return DEFAULT_POLICY
  }
}

export function resolveLevel(policy, value) {
  const level = String(value || 'A0').toUpperCase()
  return policy.levels[level] ? level : 'A0'
}

export function requiresApproval(policy, level, scope) {
  const rule = policy.levels[resolveLevel(policy, level)]
  if (!rule) return true
  const required = rule.requiresApproval
  if (required === true) return true
  if (required === false || required === undefined || required === null) return false
  if (Array.isArray(required)) return required.includes(scope)
  return required === scope
}
