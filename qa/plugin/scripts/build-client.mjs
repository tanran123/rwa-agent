import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../../../client/node_modules/esbuild/lib/main.js'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const entry = path.join(root, 'src/client/index.jsx')
const outCjs = path.join(root, 'lib/client.cjs.js')
const out = path.join(root, 'lib/client.js')

await build({
  entryPoints: [entry],
  outfile: outCjs,
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  jsx: 'transform',
  external: ['react'],
  logLevel: 'info',
})

const code = fs.readFileSync(outCjs, 'utf8')
const wrapped = `window.__ModuleLoader__.load({
\tid: "dsh-plugin-rwa-qa-manager",
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;
\t\tObject.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
${code}
\t\treturn module.exports;
\t}
});
`
fs.writeFileSync(out, wrapped, 'utf8')
fs.rmSync(outCjs, { force: true })
console.log('client bundle:', out, fs.statSync(out).size, 'bytes')
