let lastResolvedCwd = ''

export function rememberCwd(cwd) {
  if (typeof cwd === 'string' && cwd.trim()) lastResolvedCwd = cwd
}

export function rememberedCwd() {
  return lastResolvedCwd
}
