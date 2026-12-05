/**
 * Compat facade. Existing code may keep importing `../domain.mjs`; new
 * domain modules should be added here and re-exported while the legacy file is
 * split gradually.
 */
export * from '../domain.mjs'
export * from './asset-tier.mjs'
