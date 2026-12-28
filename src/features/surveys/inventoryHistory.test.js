import test from 'node:test';
import assert from 'node:assert/strict';
import { signedDifference, withInventoryHistory } from './inventoryHistory.js';
import { createSurveyInventoryWorkbook, INVENTORY_EXPORT_FIELDS } from './surveyInventoryExcel.js';
import { getInventoryPdfFields } from './surveyPdfSelection.js';

const survey = { id: 's', title: 'جرد', schedule: { type: 'weekly', startDate: '2025-01-01' } };
const response = { surveyId: 's', branchId: 'b', occurrenceDate: '2027-01-02', inventoryAnswers: {
  a: { productName: 'A' }, b: { productName: 'B' }, c: { productName: 'C' }, d: { productName: 'D' },
} };
const prior = { ...response, status: 'submitted', occurrenceDate: '2026-12-26',
  inventoryAnswers: { a: { difference: -3 }, b: { difference: 2.5 }, c: { difference: 0 } } };
const fields = ['previousWeekDifference', 'weeklyDamaged', 'weeklyFreeIncrease'];

test('weekly report spans the year boundary and keeps branch, product and submission scope', async () => {
  const wrong = { ...prior, inventoryAnswers: { a: { difference: 99 } } };
  const result = await withInventoryHistory(survey, response, [
    { ...wrong, branchId: 'other' }, { ...wrong, surveyId: 'other' }, { ...wrong, status: 'draft' },
    { ...wrong, occurrenceDate: '2026-12-25' }, prior,
  ], async (...args) => {
    assert.deepEqual(args, ['b', '5', '2026-12-26', '2027-01-02']);
    return [{ productId: 'a', dameged: '2', freeIncrease: 3 }, { productId: 'a', damaged: 1, freeIncrease: 4 },
      { productId: 'b', dameged: 5, freeIncrease: 1 }];
  });
  assert.deepEqual(Object.values(result.inventoryAnswers).map((row) => fields.map((key) => row[key])),
    [[-3, 3, 7], [2.5, 5, 1], [0, 0, 0], [null, 0, 0]]);
  assert.deepEqual(Object.values(result.inventoryAnswers).map((row) => signedDifference(row.previousWeekDifference)),
    ['-3', '+2.5', '0', '—']);
  assert.equal(response.inventoryAnswers.a.weeklyDamaged, undefined);
  assert.equal(await withInventoryHistory(survey, result, [], assert.fail), result);
});

test('difference-only PDF skips daily reads and keeps the ten selectable fields', async () => {
  const result = await withInventoryHistory(survey, response, [prior], assert.fail, [fields[0]]);
  assert.equal(INVENTORY_EXPORT_FIELDS.length, 10);
  assert.deepEqual(getInventoryPdfFields(fields).map((field) => field.id), fields);
  assert.equal(getInventoryPdfFields([fields[0]])[0].value(result.inventoryAnswers.a), -3);
});

for (const pageType of ['fields', 'branches']) {
  test(`Excel preserves signed numbers and distinguishes missing from zero in ${pageType}`, async () => {
    const result = await withInventoryHistory(survey, response, [prior], async () => []);
    const book = await createSurveyInventoryWorkbook({ survey, date: response.occurrenceDate,
      branches: [{ id: 'b' }], responses: [result], selectedColumnIds: fields, pageType });
    const { default: ExcelJS } = await import('exceljs');
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(await book.xlsx.writeBuffer());
    const sheet = reopened.worksheets[0];
    assert.deepEqual([5, 6, 7, 8].map((row) => sheet.getCell(row, 2).value), [-3, 2.5, 0, '—']);
    assert.match(sheet.getCell(6, 2).numFmt, /[+]/);
  });
}
