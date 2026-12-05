export const ASSET_TIERS = ['DRAFT', 'CANDIDATE', 'APPROVED_BASELINE']

export const RISK_CLASSES = ['R1', 'R2', 'R3', 'R4']

/**
 * Derive a tier for existing assets without writing anything. This is a
 * compatibility mapping, not a status transition.
 */
export function assetTierOf(item) {
  if (!item) return 'DRAFT'
  if (ASSET_TIERS.includes(item.assetTier)) return item.assetTier
  if (item.status === 'APPROVED' && item.confirmationStatus === 'CONFIRMED') return 'APPROVED_BASELINE'
  if (item.status === 'REVIEWED') return 'CANDIDATE'
  return 'DRAFT'
}

/**
 * Deterministic risk class from explicit metadata. The model may advise, but
 * this function is the policy input; it never infers from free text.
 */
export function riskClassOf(item) {
  const tags = Array.isArray(item && item.tags) ? item.tags : []
  if (tags.includes('regulatory') || tags.includes('regulatory-reference')) return 'R4'
  const level = String((item && item.riskLevel) || '').toUpperCase()
  if (level === 'CRITICAL') return 'R4'
  if (level === 'HIGH') return 'R3'
  if (level === 'MEDIUM') return 'R2'
  if (level === 'LOW') return 'R1'
  return 'R2'
}

/**
 * Promotion rules for P1. A candidate needs a passed quality gate; a baseline
 * needs a human confirmation token/record. Agents cannot bypass either.
 */
export function canPromote(item, targetTier, options = {}) {
  const current = assetTierOf(item)
  if (!ASSET_TIERS.includes(targetTier)) {
    return { ok: false, reason: 'unknown target tier: ' + targetTier }
  }
  if (current === targetTier) return { ok: true, reason: 'already ' + targetTier }
  if (current === 'APPROVED_BASELINE') {
    return { ok: false, reason: 'approved baseline is immutable' }
  }
  if (current === 'DRAFT' && targetTier === 'CANDIDATE') {
    return options.qualityGatePassed
      ? { ok: true, reason: 'quality gate passed' }
      : { ok: false, reason: 'quality gate must pass before CANDIDATE' }
  }
  if (current === 'CANDIDATE' && targetTier === 'APPROVED_BASELINE') {
    return options.confirmed
      ? { ok: true, reason: 'confirmed by user' }
      : { ok: false, reason: 'user confirmation is required for APPROVED_BASELINE' }
  }
  return { ok: false, reason: 'illegal promotion: ' + current + ' -> ' + targetTier }
}
