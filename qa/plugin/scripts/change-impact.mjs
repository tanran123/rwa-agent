import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { analyzeM01Change, createM01ChangeProposal } from '../src/change-impact.mjs'
import { mutateStore } from '../src/store.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

function args() {
  const out = { commit: 'df15c29', file: 'client/src/view/config/ExposureOverviewPage.vue', apply: true }
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--commit') out.commit = argv[++i]
    else if (argv[i] === '--file') out.file = argv[++i]
    else if (argv[i] === '--dry-run') out.apply = false
  }
  return out
}

const options = args()
const analysis = analyzeM01Change({ cwd: root, commit: options.commit, file: options.file })
console.log(JSON.stringify({
  changeId: analysis.changeId,
  commit: analysis.commit,
  file: analysis.file,
  functions: analysis.functions,
  impactedModules: analysis.impactedModules,
  impactedTestpoints: analysis.impactedTestpoints,
  impactedCases: analysis.impactedCases,
  confidence: analysis.confidence,
}, null, 2))
if (options.apply) {
  const result = await mutateStore(root, (store) => createM01ChangeProposal(store, analysis), {
    source: 'agent',
    actor: 'agent',
    action: 'm01_change_impact_proposal',
  })
  console.log(JSON.stringify({ proposalId: result.proposal.proposalId, target: result.proposal.targetId, status: result.proposal.status }, null, 2))
} else {
  console.log('dry-run: no store write')
}
