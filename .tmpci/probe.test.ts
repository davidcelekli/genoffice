import { LocaleType, LogLevel, Univer, UniverInstanceType } from '@univerjs/core'
import { FUniver } from '@univerjs/core/facade'
import { UniverFormulaEnginePlugin } from '@univerjs/engine-formula'
import { UniverSheetsPlugin } from '@univerjs/sheets'
import '@univerjs/sheets/facade'
import { UniverSheetsFormulaPlugin } from '@univerjs/sheets-formula'
import '@univerjs/sheets-formula/facade'
import { it } from 'vitest'
import { installYearfracFix } from '../src/renderer/yearfrac-function'
const Y = 'DATE(2023,1,1),DATE(2024,1,1)'
const L = 'DATE(2023,7,1),DATE(2024,3,1)'
const F = [
  `=INTRATE(${Y},10000,10500,1)`, `=DISC(${Y},95,100,1)`, `=YIELDDISC(${Y},95,100,1)`,
  `=ACCRINTM(${Y},5%,10000,1)`, `=PRICEDISC(${Y},5%,100,1)`, `=RECEIVED(${Y},9500,5%,1)`,
  `=INTRATE(${L},10000,10500,1)`, `=ACCRINTM(${L},5%,10000,1)`, `=PRICEDISC(${L},5%,100,1)`,
  `=RECEIVED(${Y},9500,100%,1)`, `=RECEIVED(${Y},9500,100%,3)`,
  '=ACCRINT(DATE(2023,7,1),DATE(2024,1,1),DATE(2024,1,1),5%,10000,2,1)',
  '=ACCRINT(DATE(2023,7,1),DATE(2024,1,1),DATE(2024,1,1),5%,10000,2,3)',
  '=ACCRINT(DATE(2023,7,1),DATE(2024,1,1),DATE(2023,10,1),5%,10000,2,1)',
]
it('probe', async () => {
  const univer = new Univer({ locale: LocaleType.EN_US, locales: {}, logLevel: LogLevel.ERROR })
  univer.registerPlugin(UniverFormulaEnginePlugin)
  univer.registerPlugin(UniverSheetsPlugin)
  univer.registerPlugin(UniverSheetsFormulaPlugin)
  univer.createUnit(UniverInstanceType.UNIVER_SHEET, { id: 'wb', sheetOrder: ['s1'], sheets: { s1: { id: 's1', name: 'Sheet1', rowCount: 60, columnCount: 10, cellData: {} } } })
  installYearfracFix({ univer } as never)
  await new Promise((r) => setTimeout(r, 0))
  const sheet = FUniver.newAPI(univer).getActiveWorkbook()!.getActiveSheet()
  F.forEach((f, i) => sheet.getRange(i, 5).setFormula(f))
  await new Promise((r) => setTimeout(r, 1500))
  F.forEach((f, i) => console.log('PROBE', f, '=>', String(sheet.getRange(i, 5).getValue())))
  univer.dispose()
}, 30000)
