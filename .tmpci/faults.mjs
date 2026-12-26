import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const file = 'src/renderer/yearfrac-function.ts'
const good = readFileSync(file, 'utf8')
const F = 'FUNCTION_NAMES_FINANCIAL.'
const drop = (n) => [`leave out ${n}`, new RegExp(`  \\[FUNCTION_NAMES_FINANCIAL\\.${n}, .*\\],\\n`), '']
const faults = [
  ...['ACCRINTM', 'DISC', 'INTRATE', 'PRICEDISC', 'RECEIVED', 'YIELDDISC'].map(drop),
  ['rate argument not scaled', 'rate * scale', 'rate'],
  ['result not scaled', 'Number(value.getValue()) / scale', 'Number(value.getValue())'],
  ['result scaled the wrong way', 'Number(value.getValue()) / scale', 'Number(value.getValue()) * scale'],
  ['RECEIVED scales the amount', `[${F}RECEIVED, 3]`, `[${F}RECEIVED, 2]`],
  ['PRICEDISC scales the price', `[${F}PRICEDISC, 2]`, `[${F}PRICEDISC, null]`],
  ['ACCRINTM scales the result', `[${F}ACCRINTM, 2]`, `[${F}ACCRINTM, null]`],
  ['every basis corrected', 'Number(scalar(basis).getValue())) === 1', 'Number(scalar(basis).getValue())) >= 0'],
  ['basis not cut to a whole number', 'Math.floor(Number(scalar(basis).getValue()))', 'Number(scalar(basis).getValue())'],
  ['longer spans corrected too', 'if (yearDays === null) return result\n\n', 'if (yearDays === null) return super.calculate(...args.slice(0, 4), NumberValueObject.create(3)) as BaseValueObject\n\n'],
  ['leap day ignored', 'return hasLeapDay ? 366 : 365', 'return 365'],
  ['error check left out', 'if (!basis || result.isError() || !isActualActual(basis)) return result\n        const', 'if (!basis || !isActualActual(basis)) return result\n        const'],
  ['securities not installed', '[yearfrac, ...createSecurityExecutors()]', '[yearfrac]'],
  ['securities not put back', 'for (const original of originals)', 'for (const original of originals.slice(0, 1))'],
]
let missed = 0
for (const [name, from, to] of faults) {
  const bad = good.replace(from, to)
  if (bad === good) { console.log('FAULT NOT APPLIED', name); missed++; continue }
  writeFileSync(file, bad)
  const run = spawnSync('npx', ['vitest', 'run', 'tests/yearfrac-function.test.ts'], { encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } })
  const summary = /Tests .*/.exec(run.stdout + run.stderr)?.[0] ?? 'no summary'
  console.log(run.status === 0 ? 'FAULT MISSED' : 'FAULT CAUGHT', '|', name, '|', summary)
  if (run.status === 0) missed++
}
writeFileSync(file, good)
process.exit(missed ? 1 : 0)
