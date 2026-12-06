/** Calculates the stock change still owed after the survey's initial surplus posting. */
export const calculateInventoryTransfer = (answer, report, field = 'add') => {
  if (!['add', 'staffMeal', 'freeIncrease', 'damaged', 'transfer'].includes(field)) throw new Error('عمود الترحيل غير صالح.');
  const actual = Number(answer.actualQuantity);
  const expected = Number(answer.expectedQuantity);
  const difference = Number(answer.difference);
  const settled = answer.settledDifference === undefined ? 0 : Number(answer.settledDifference);
  const appliedSurplus = answer.settledDifference === undefined ? Number(answer.appliedSurplus || 0) : 0;
  const add = Number(report.add || 0);
  const closing = Number(report.closeStock);
  if (answer.actualQuantity == null || ![actual, expected, difference, settled, appliedSurplus, add, closing]
    .every(Number.isFinite) || Math.abs(difference - (actual - expected - settled)) > 1e-9 || appliedSurplus < 0) {
    throw new Error('قيمة الفارق أو رصيد الجرد غير صالح.');
  }
  const pending = difference - appliedSurplus;
  if (field === 'add') return { rawDifference: actual - expected, pending, nextAdd: add + pending, nextClosing: closing + pending };
  if (pending > 0) throw new Error('لا يمكن ترحيل عكس الفارق إلى هذا العمود بالموجب؛ اختر الجرد.');
  const fieldKey = field === 'damaged' && report.dameged !== undefined ? 'dameged' : field;
  const oldValue = Number(report[fieldKey] || 0);
  if (!Number.isFinite(oldValue)) throw new Error('قيمة العمود المختار غير صالحة.');
  const amount = -pending;
  return { rawDifference: actual - expected, pending, fieldKey,
    nextValue: oldValue + amount,
    nextClosing: closing + (field === 'freeIncrease' ? amount : -amount) };
};

/** Excludes unchanged surplus that was fully posted when the survey was submitted. */
export const canTransferInventoryDifference = (answer) => {
  const difference = Number(answer?.difference);
  return Number.isFinite(difference) && difference !== 0 &&
    !(answer.settledDifference === undefined && difference > 0 &&
      difference === Number(answer.appliedSurplus || 0));
};
