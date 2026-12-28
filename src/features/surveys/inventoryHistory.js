import { getScheduleForOccurrence } from './surveySchedule.js';

export const signedDifference = (value) => value == null ? '—' : value > 0 ? `+${value}` : String(value);

/**
 * Fill missing weekly fields for an older response without overwriting saved snapshots.
 * 1. Skip other schedules and fields already available for all products.
 * 2. Match the submitted response exactly seven days earlier and load only needed reports.
 * 3. Sum each product separately and preserve signed differences, including zero.
 */
export async function withInventoryHistory(survey, response, responses, loadReports, selectedIds) {
  // STEP 1: A saved null difference means there was no prior answer.
  const date = response.occurrenceDate;
  const entries = Object.entries(response.inventoryAnswers || {});
  if (!date || getScheduleForOccurrence(survey, date).type !== 'weekly' || !entries.length) return response;
  const missing = (key) => (!selectedIds || selectedIds.includes(key)) && entries.some(([, answer]) => answer[key] === undefined);
  const needsDaily = missing('weeklyDamaged') || missing('weeklyFreeIncrease');
  if (!needsDaily && !missing('previousWeekDifference')) return response;

  // STEP 2: Use calendar keys across month and year boundaries.
  const previous = new Date(Date.parse(date) - 7 * 86400000).toISOString().slice(0, 10);
  const prior = responses.find((item) => item.surveyId === response.surveyId && item.branchId === response.branchId &&
    item.status === 'submitted' && item.occurrenceDate === previous);
  const reports = needsDaily ? await loadReports(response.branchId, survey.inventory?.typeId ?? '5', previous, date) : [];

  // STEP 3: Historical reports may use either spelling of the damage field.
  const totals = new Map();
  for (const report of reports) {
    const row = totals.get(report.productId) || { weeklyDamaged: 0, weeklyFreeIncrease: 0 };
    const loss = Number(report.dameged ?? report.damaged);
    const compensation = Number(report.freeIncrease);
    if (Number.isFinite(loss)) row.weeklyDamaged += loss;
    if (Number.isFinite(compensation)) row.weeklyFreeIncrease += compensation;
    totals.set(report.productId, row);
  }
  const inventoryAnswers = Object.fromEntries(entries.map(([id, answer]) => [id, {
    previousWeekDifference: prior?.inventoryAnswers?.[id]?.difference ?? null,
    ...(needsDaily ? totals.get(id) || { weeklyDamaged: 0, weeklyFreeIncrease: 0 } : {}),
    ...answer,
  }]));
  return { ...response, inventoryAnswers };
}
