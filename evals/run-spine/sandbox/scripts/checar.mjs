// O "typecheck" deste repositório: confere a sintaxe de cada arquivo de src/.
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'

for (const arquivo of readdirSync('src').filter((a) => a.endsWith('.mjs'))) {
  execFileSync(process.execPath, ['--check', `src/${arquivo}`], { stdio: 'inherit' })
}
