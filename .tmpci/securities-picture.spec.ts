import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import JSZip from 'jszip'
import { closeAndSaveVideo, launchShell, waitForPageWithUrl } from './helpers'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const RELATIONS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml'
const text = (r: string, v: string) => `<c r="${r}" t="inlineStr"><is><t>${v}</t></is></c>`
const num = (r: string, v: number, s: number) => `<c r="${r}" s="${s}"><v>${v}</v></c>`
async function workbook(): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    `<Override PartName="/xl/workbook.xml" ContentType="${TYPE}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${TYPE}.styles+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${TYPE}.worksheet+xml"/></Types>`)
  zip.file('_rels/.rels', `<Relationships xmlns="${RELATIONS}"><Relationship Id="rId1" Type="${OFFICE}/officeDocument" Target="xl/workbook.xml"/></Relationships>`)
  zip.file('xl/workbook.xml', `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Loan" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  zip.file('xl/_rels/workbook.xml.rels', `<Relationships xmlns="${RELATIONS}"><Relationship Id="rId1" Type="${OFFICE}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${OFFICE}/styles" Target="styles.xml"/></Relationships>`)
  const xf = (id: number) => `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`
  zip.file('xl/styles.xml', `<styleSheet xmlns="${MAIN}"><numFmts count="2"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/><numFmt numFmtId="165" formatCode="0.000%"/></numFmts>` +
    '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs>' +
    `<cellXfs count="5">${xf(0)}${xf(164)}${xf(4)}${xf(165)}${xf(0)}</cellXfs></styleSheet>`)
  zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}"><cols><col min="1" max="1" width="34" customWidth="1"/><col min="2" max="2" width="14" customWidth="1"/></cols><sheetData>` +
    `<row r="1">${text('A1', 'Start')}${num('B1', 44927, 1)}</row><row r="2">${text('A2', 'End, one year later')}${num('B2', 45292, 1)}</row>` +
    `<row r="3">${text('A3', 'Lent')}${num('B3', 10000, 2)}</row><row r="4">${text('A4', 'Paid back')}${num('B4', 10500, 2)}</row>` +
    `<row r="6">${text('A6', 'Years (YEARFRAC)')}<c r="B6" s="0"/></row><row r="7">${text('A7', 'Interest rate (INTRATE)')}<c r="B7" s="3"/></row><row r="8">${text('A8', 'Interest at 5% (ACCRINTM)')}<c r="B8" s="2"/></row></sheetData></worksheet>`)
  return zip.generateAsync({ type: 'nodebuffer' })
}
test('picture', async () => {
  const path = join(await mkdtemp(join(tmpdir(), 'genoffice-loan-')), 'loan.xlsx')
  await writeFile(path, await workbook())
  const launched = await launchShell({ onboardingSeen: true, videoDir: 'loan', openFile: path, env: { GENOFFICE_DEBUG_HOOKS: '1' } })
  try {
    const sheets = await waitForPageWithUrl(launched.app, '://sheets/')
    const value = (cell: string): Promise<unknown> => sheets.evaluate((c) => (window as any).__genofficeDebug?.univerAPI.getActiveWorkbook()?.getActiveSheet().getRange(c).getValue(), cell)
    await expect.poll(() => value('B4'), { timeout: 30_000 }).toBe(10500)
    const grid = await sheets.evaluate(() => { for (const c of document.querySelectorAll('canvas')) { const r = c.getBoundingClientRect(); if (r.width > 500 && r.height > 300) return { x: r.x, y: r.y } } return null })
    if (!grid) throw new Error('no grid')
    const cells: [string, string][] = [['B6', '=YEARFRAC(B1,B2,1)'], ['B7', '=INTRATE(B1,B2,B3,B4,1)'], ['B8', '=ACCRINTM(B1,B2,5%,B3,1)']]
    const box = sheets.locator('[data-u-comp="defined-name"] input')
    for (const [cell, formula] of cells) {
      await box.click(); await box.fill(cell); await box.press('Enter')
      await expect(box).toHaveValue(cell)
      await sheets.waitForTimeout(400)
      await sheets.keyboard.type(formula, { delay: 40 })
      await sheets.keyboard.press('Enter')
      await sheets.waitForTimeout(1000)
    }
    await expect.poll(() => value('B8'), { timeout: 15_000 }).toBeGreaterThan(400)
    await box.click(); await box.fill('B7'); await box.press('Enter')
    await sheets.waitForTimeout(1500)
    for (const c of ['B6', 'B7', 'B8']) console.log('APP', process.env.PIC, c, await value(c))
    await sheets.screenshot({ path: `${process.env.PIC_DIR}/${process.env.PIC}.png` })
    await launched.app.evaluate(({ webContents }) => { webContents.getAllWebContents().find((w) => w.getURL().includes('://sheets/'))?.send('menu:action', 'save') })
    await sheets.waitForTimeout(6000)
    const xml = await (await JSZip.loadAsync(await readFile(path))).file('xl/worksheets/sheet1.xml')!.async('string')
    console.log('SAVED', process.env.PIC, (xml.match(/<c r="B[678]".*?<\/c>/g) ?? []).join(' '))
  } finally { await closeAndSaveVideo(launched, 'loan') }
})
