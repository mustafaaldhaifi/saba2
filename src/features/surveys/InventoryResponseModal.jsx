import { signedDifference, withInventoryHistory } from './inventoryHistory.js';
import { useEffect, useRef, useState } from 'react';
import { auth } from '../../config/firebase';
import { loadInventoryWeek, changeInventoryProductAnswer, deleteDuplicateInventoryRecord, transferInventoryDifference } from './surveyService';
import { deleteDuplicateOpeningStock, getDuplicateOpeningStocks } from './openingStockDuplicates';
import { canTransferInventoryDifference } from './inventoryTransferMath';

const duplicateRecordTime = (millis) => millis
  ? new Intl.DateTimeFormat('ar-SA', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(millis))
  : 'غير مسجل';

const InventoryResponseModal = ({ response, branch, survey, responses, onClose, onUpdated }) => {
  const [editingId, setEditingId] = useState('');
  const [actual, setActual] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [loadingOpeningDuplicates, setLoadingOpeningDuplicates] = useState(false);
  const [openingLoadError, setOpeningLoadError] = useState('');
  const menuRef = useRef(null);
  const [history, setHistory] = useState(null);
  useEffect(() => {
    let active = true;
    withInventoryHistory(survey, response, responses, loadInventoryWeek)
      .then((result) => { if (active) setHistory(result.inventoryAnswers); })
      .catch(() => { if (active) setError('تعذر تحميل بيانات الأسبوع السابق.'); });
    return () => { active = false; };
  }, [survey, response, responses]);
  const entries = Object.entries(response.inventoryAnswers || {});
  const [selectedIds, setSelectedIds] = useState([]);
  const [targetField, setTargetField] = useState('add');
  const [transferRun, setTransferRun] = useState(null);
  const [duplicateCase, setDuplicateCase] = useState(null);
  const [openingDuplicates, setOpeningDuplicates] = useState(null);
  const [openingMessage, setOpeningMessage] = useState('');
  const [openingMessageError, setOpeningMessageError] = useState(false);
  const [duplicateMessage, setDuplicateMessage] = useState('');
  const [duplicateMessageError, setDuplicateMessageError] = useState(false);
  const [deletingDuplicateId, setDeletingDuplicateId] = useState('');
  const transferableIds = entries.filter(([, answer]) => canTransferInventoryDifference(answer))
    .map(([productId]) => productId);
  const selectedTransferable = selectedIds.filter((id) => transferableIds.includes(id));

  useEffect(() => {
    if (!menuOpen) return undefined;
    const closeOnOutside = (event) => {
      if (!menuRef.current?.contains(event.target) && !loadingOpeningDuplicates) setMenuOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape' && !loadingOpeningDuplicates) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [menuOpen, loadingOpeningDuplicates]);

  const showOpeningDuplicates = async () => {
    if (busy) return;
    setBusy(true);
    setLoadingOpeningDuplicates(true);
    setOpeningLoadError('');
    setOpeningMessage('');
    setOpeningMessageError(false);
    try {
      setOpeningDuplicates(await getDuplicateOpeningStocks({ branchId: branch.id, userId: auth.currentUser?.uid }));
      setMenuOpen(false);
    } catch (loadError) {
      setOpeningLoadError(loadError.message || 'تعذر تحميل الأرصدة الافتتاحية.');
    } finally {
      setLoadingOpeningDuplicates(false);
      setBusy(false);
    }
  };

  const removeOpeningDuplicate = async (productGroup, record) => {
    const keeper = productGroup.records.find((item) => item.id !== record.id);
    if (!keeper || !openingDuplicates || !window.confirm(
      `تأكيد حذف الرصيد الافتتاحي للصنف «${productGroup.productName}»؟\n` +
      `سيُحذف السجل ${record.id} (الرصيد: ${record.openingStockQnt ?? 'غير محدد'}).\n` +
      `سيبقى السجل ${keeper.id} (الرصيد: ${keeper.openingStockQnt ?? 'غير محدد'}). لا يمكن التراجع عن الحذف من هذه الشاشة.`
    )) return;
    setBusy(true);
    setDeletingDuplicateId(record.id);
    setOpeningMessage('');
    setOpeningMessageError(false);
    try {
      await deleteDuplicateOpeningStock({
        branchId: branch.id, productId: productGroup.productId,
        documentId: record.id, keeperId: keeper.id, userId: auth.currentUser?.uid,
        expectedOpeningStock: record.openingStockQnt, expectedUpdatedAt: record.updatedAt,
        expectedKeeperOpeningStock: keeper.openingStockQnt, expectedKeeperUpdatedAt: keeper.updatedAt,
      });
      setOpeningDuplicates((current) => ({ ...current, groups: current.groups.map((group) =>
        group.productId === productGroup.productId
          ? { ...group, records: group.records.filter((item) => item.id !== record.id) }
          : group).filter((group) => group.records.length > 1) }));
      setOpeningMessage('حُذف السجل المحدد مع الاحتفاظ بنسخة في سجل المراجعات.');
    } catch (deleteError) {
      setOpeningMessage(deleteError.message || 'تعذر حذف السجل. حدّث القائمة وحاول مجددًا.');
      setOpeningMessageError(true);
    } finally {
      setDeletingDuplicateId('');
      setBusy(false);
    }
  };

  /**
   * Transfers selected answers one at a time so each item has an independent result.
   * 1. Freeze the selected product IDs and show the current item.
   * 2. Save each product adjustment and refresh the response after success.
   * 3. Retain failed products for retry and show the overall outcome.
   */
  const transferSelected = async () => {
    // STEP 1: Only currently outstanding answers are included in this run.
    const ids = [...selectedTransferable];
    const selectedField = targetField;
    if (!ids.length || busy || editingId) return;
    setBusy(true);
    setError('');
    setTransferRun({ total: ids.length, finished: 0, succeeded: 0, statuses: {}, done: false });
    let currentResponse = response;
    let succeeded = 0;
    let firstDuplicate = null;
    for (const [index, productId] of ids.entries()) {
      setTransferRun((current) => ({ ...current, statuses: { ...current.statuses, [productId]: { state: 'working' } } }));
      try {
        // STEP 2: Each atomic transaction settles one product; later products use the refreshed response.
        const { inventoryAnswers, targetDate } = await transferInventoryDifference({
          responseId: response.id, productId,
          expectedDifference: currentResponse.inventoryAnswers[productId].difference,
          targetField: selectedField,
          userId: auth.currentUser?.uid || null,
        });
        currentResponse = { ...currentResponse, inventoryAnswers };
        onUpdated(currentResponse, '');
        setSelectedIds((current) => current.filter((id) => id !== productId));
        succeeded += 1;
        setTransferRun((current) => ({
          ...current, finished: index + 1, succeeded,
          statuses: { ...current.statuses, [productId]: { state: 'success', targetDate } },
        }));
      } catch (transferError) {
        // STEP 3: Leave this difference intact and continue with other selected products.
        if (transferError.duplicateInventory && !firstDuplicate) firstDuplicate = transferError.duplicateInventory;
        setTransferRun((current) => ({
          ...current, finished: index + 1,
          statuses: { ...current.statuses, [productId]: {
            state: 'failed', message: transferError.message || 'تعذر ترحيل الصنف.',
            duplicateInventory: transferError.duplicateInventory || null,
          } },
        }));
      }
    }
    setTransferRun((current) => ({ ...current, done: true }));
    setBusy(false);
    if (firstDuplicate) {
      setDuplicateCase(firstDuplicate);
      setDuplicateMessage('');
      setDuplicateMessageError(false);
    }
  };

  /**
   * Removes one chosen duplicate without deleting the final record in its group.
   * 1. Confirm the document identity and choose another record to retain.
   * 2. Delete through the scoped service transaction.
   * 3. Refresh the duplicate list and leave the item ready for a new transfer attempt.
   */
  const removeDuplicate = async (group, record) => {
    // STEP 1: The user chooses the exact document after reviewing its displayed values.
    const keeper = group.records.find((item) => item.id !== record.id);
    if (!keeper || !duplicateCase || !window.confirm(`حذف السجل ${record.id}؟ سيبقى السجل ${keeper.id}، وستُحفظ نسخة من المحذوف في سجل التعديلات.`)) return;
    setBusy(true);
    setDeletingDuplicateId(record.id);
    setDuplicateMessage('');
    setDuplicateMessageError(false);
    try {
      // STEP 2: The service rechecks the latest day, duplicate count, and surviving record.
      await deleteDuplicateInventoryRecord({
        responseId: response.id, productId: duplicateCase.productId,
        targetDate: duplicateCase.targetDate, collectionName: group.collectionName,
        documentId: record.id, keeperId: keeper.id, userId: auth.currentUser?.uid || null,
      });
      // STEP 3: Removing the final duplicate group makes the item eligible for a fresh check.
      setDuplicateCase((current) => ({ ...current, groups: current.groups.map((item) => item.collectionName === group.collectionName
        ? { ...item, records: item.records.filter((entry) => entry.id !== record.id) } : item)
        .filter((item) => item.records.length > 1) }));
      setTransferRun((current) => current ? ({ ...current, statuses: Object.fromEntries(
        Object.entries(current.statuses).map(([id, status]) => [id, status.duplicateInventory
          ? { state: 'failed', message: 'تغيرت السجلات المكررة. أعد محاولة ترحيل الصنف.' } : status])
      ) }) : current);
      setDuplicateMessage('تم حذف السجل المحدد وحفظ نسخة في سجل التعديلات. أعد محاولة ترحيل الصنف بعد إغلاق النافذة.');
    } catch (deleteError) {
      setDuplicateMessage(deleteError.message || 'تعذر حذف السجل المكرر.');
      setDuplicateMessageError(true);
    } finally {
      setDeletingDuplicateId('');
      setBusy(false);
    }
  };

  /**
   * Applies one product correction or deletion.
   * 1. Confirm a deletion when requested.
   * 2. Save the scoped change and audit record.
   * 3. Replace the response in the parent view.
   */
  const applyChange = async (productId, remove = false) => {
    // STEP 1: Confirm removal of this product answer only.
    if (remove && !window.confirm('حذف إجابة هذا الصنف لهذا الفرع؟')) return;
    try {
      setBusy(true);
      setError('');
      // STEP 2: Save and record the change atomically.
      const inventoryAnswers = await changeInventoryProductAnswer({
        responseId: response.id, productId, actualQuantity: actual, reason,
        remove, userId: auth.currentUser?.uid || null,
      });
      // STEP 3: Show the updated answer without another collection read.
      onUpdated({ ...response, inventoryAnswers }, 'تم تحديث إجابة الصنف وحفظ سجل التعديل.');
      setEditingId('');
    } catch (changeError) {
      setError(changeError.message || 'تعذر تعديل إجابة الصنف.');
    } finally {
      setBusy(false);
    }
  };

  return <div className="survey-modal-backdrop" role="presentation" onMouseDown={busy ? undefined : onClose}>
    <section className="survey-modal survey-response-details" role="dialog" aria-modal="true" aria-label="إجابات جرد الأصناف" onMouseDown={(event) => event.stopPropagation()}>
      <div className="survey-modal-header"><div><h2>إجابات جرد الأصناف</h2><p>{branch.name || branch.id} · {response.occurrenceDate || response.month}</p></div>
        <div className="survey-modal-header-actions">
          <div className="survey-more-wrap" ref={menuRef}>
            <button type="button" className="survey-more-button" aria-label="المزيد من الإجراءات" aria-haspopup="true" aria-expanded={menuOpen}
              aria-busy={loadingOpeningDuplicates} disabled={busy} onClick={() => setMenuOpen((open) => !open)}>
              {loadingOpeningDuplicates ? <span className="survey-loading-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>}
            </button>
            {menuOpen && <div className="survey-more-menu">
              <button type="button" disabled={busy} onClick={showOpeningDuplicates}>
                {loadingOpeningDuplicates && <span className="survey-loading-spinner" aria-hidden="true" />}
                {loadingOpeningDuplicates ? 'جارٍ جلب الأرصدة الافتتاحية...' : 'تصحيح الأرصدة الافتتاحية'}
              </button>
              {openingLoadError && <p role="alert">{openingLoadError}</p>}
            </div>}
          </div>
          <button type="button" className="survey-close" disabled={busy} onClick={onClose}>×</button>
        </div>
      </div>
      <div className="survey-transfer-toolbar">
        <div className="survey-transfer-selection">
          <label className="survey-inline-check"><input type="checkbox" disabled={busy || !transferableIds.length}
            checked={transferableIds.length > 0 && transferableIds.every((id) => selectedTransferable.includes(id))}
            onChange={(event) => setSelectedIds(event.target.checked ? transferableIds : [])} />تحديد الكل / إلغاء تحديد الكل</label>
          <span>المحدد: {selectedTransferable.length}</span>
        </div>
        <div className="survey-transfer-actions">
          <label className="survey-transfer-target">العمود في آخر يوم جرد
            <select className="input-field" value={targetField} disabled={busy} onChange={(event) => setTargetField(event.target.value)}>
              <option value="add">الجرد</option><option value="staffMeal">وجبة موظف</option>
              <option value="freeIncrease">تعويض زبون</option><option value="damaged">تالف</option>
              <option value="transfer">تحويل</option>
            </select>
          </label>
          <button type="button" className="survey-transfer-button" title="ترحيل المحدد" aria-label="ترحيل المحدد إلى العمود المختار في آخر يوم جرد" disabled={busy || !!editingId || !selectedTransferable.length} onClick={transferSelected}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" /></svg>
          </button>
        </div>
      </div>
      {transferRun && <div className={transferRun.done && transferRun.succeeded === transferRun.total ? 'survey-success' : 'survey-transfer-progress'} role="status" aria-live="polite">
        {transferRun.done ? transferRun.succeeded === transferRun.total ? 'اكتمل ترحيل جميع الأصناف المحددة.' : 'اكتملت المحاولة؛ راجع الأصناف التي تعذر ترحيلها.' : 'جارٍ ترحيل الأصناف...'}
        {' '}{transferRun.finished} من {transferRun.total}، نجح {transferRun.succeeded}
        <progress value={transferRun.finished} max={transferRun.total} aria-label="تقدم ترحيل الأصناف" />
      </div>}
      <div className="survey-table-wrap"><table className="survey-monitor-table"><thead><tr><th>تحديد</th><th>الصنف</th><th>رصيد الجرد</th><th>الكميات الفائضة اليومية</th><th>الموجود الفعلي</th><th>الفارق</th><th>الفائض المضاف للجرد</th><th>السبب</th><th>تاريخ الجرد</th><th>فارق الأسبوع السابق</th><th>الكميات التالفة اليومية</th><th>كميات تعويض زبون اليومية</th><th>الترحيل</th><th>الإجراء</th></tr></thead><tbody>
        {entries.map(([productId, answer]) => <tr key={productId}>
          <td><input type="checkbox" aria-label={`تحديد ${answer.productName}`} disabled={busy || !transferableIds.includes(productId)}
            checked={selectedTransferable.includes(productId)} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, productId] : current.filter((id) => id !== productId))} /></td>
          <td>{answer.productName}</td><td>{answer.expectedQuantity}</td><td>{answer.weeklyDailyExcess ?? 0}</td>
          <td>{editingId === productId ? <input className="input-field" type="number" min="0" step="any" value={actual} onChange={(event) => setActual(event.target.value)} /> : answer.actualQuantity ?? '—'}</td>
          <td>{editingId === productId && actual !== '' ? Number(actual) - Number(answer.expectedQuantity) - Number(answer.settledDifference ?? answer.appliedSurplus ?? 0) : answer.difference ?? '—'}</td><td>{answer.appliedSurplus ?? 0}</td>
          <td>{editingId === productId ? Number(actual) - Number(answer.expectedQuantity) - Number(answer.settledDifference ?? answer.appliedSurplus ?? 0) !== 0 && <input className="input-field" value={reason} onChange={(event) => setReason(event.target.value)} placeholder={Number(actual) - Number(answer.expectedQuantity) - Number(answer.settledDifference ?? answer.appliedSurplus ?? 0) < 0 ? 'سبب النقص' : 'سبب الزيادة'} /> : answer.reason || '—'}</td>
          <td>{answer.referenceDate || '—'}</td>
          <td dir="ltr">{signedDifference((history?.[productId] ?? answer).previousWeekDifference)}</td>
          <td>{(history?.[productId] ?? answer).weeklyDamaged ?? '—'}</td>
          <td>{(history?.[productId] ?? answer).weeklyFreeIncrease ?? '—'}</td>
          <td>{transferRun?.statuses[productId]?.state === 'working' ? 'جارٍ الترحيل...' :
            transferRun?.statuses[productId]?.state === 'success' ? `اكتمل · ${transferRun.statuses[productId].targetDate}` :
            transferRun?.statuses[productId]?.state === 'failed' ? <span className="survey-transfer-failed">تعذر: {transferRun.statuses[productId].message}
              {transferRun.statuses[productId].duplicateInventory && <button type="button" className="survey-text-button" onClick={() => {
                setDuplicateCase(transferRun.statuses[productId].duplicateInventory); setDuplicateMessage(''); setDuplicateMessageError(false);
              }}>عرض السجلات المكررة</button>}</span> :
            answer.settledAt && Number(answer.difference) === 0 ? `تم الترحيل · ${answer.settledOnDate || ''}` :
            Number(answer.difference) > 0 && answer.settledDifference === undefined &&
              Number(answer.difference) === Number(answer.appliedSurplus || 0) ? 'أضيف الفائض للجرد عند الإرسال' : '—'}</td>
          <td><div className="survey-row-actions">{editingId === productId ? <><button type="button" className="survey-icon-button survey-icon-save" title="حفظ" aria-label={`حفظ تعديل ${answer.productName}`} disabled={busy || actual === ''} onClick={() => applyChange(productId)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg></button><button type="button" className="survey-icon-button" title="إلغاء" aria-label={`إلغاء تعديل ${answer.productName}`} disabled={busy} onClick={() => setEditingId('')}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg></button></> : <><button type="button" className="survey-icon-button" title="تعديل" aria-label={`تعديل ${answer.productName}`} disabled={busy} onClick={() => { setEditingId(productId); setActual(String(answer.actualQuantity ?? '')); setReason(answer.reason || ''); }}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z" /></svg></button><button type="button" className="survey-icon-button survey-icon-delete" title="حذف" aria-label={`حذف ${answer.productName}`} disabled={busy} onClick={() => applyChange(productId, true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7" /></svg></button></>}</div></td>
        </tr>)}
      </tbody></table>{!entries.length && <p>لا توجد إجابات أصناف لهذا الفرع.</p>}</div>
      {error && <p className="survey-error">{error}</p>}
      {openingDuplicates && <div className="survey-duplicate-backdrop" role="presentation">
        <section className="survey-duplicate-dialog" role="dialog" aria-modal="true" aria-label="تصحيح الأرصدة الافتتاحية">
          <div className="survey-modal-header"><div><h3>تصحيح الأرصدة الافتتاحية</h3><p>{branch.name || branch.id}</p></div>
            <button type="button" className="survey-close" aria-label="إغلاق" disabled={busy} onClick={() => setOpeningDuplicates(null)}>×</button></div>
          <p>اختر السجل المراد حذفه لكل صنف بعد مراجعة الرصيد ومعرّف السجل. سيبقى سجل آخر للصنف.</p>
          {openingDuplicates.groups.length ? openingDuplicates.groups.map((productGroup) =>
            <div className="survey-duplicate-group" key={productGroup.productId}>
              <h4>{productGroup.productName} ({productGroup.records.length} أرصدة افتتاحية)</h4>
              {productGroup.records.map((record) => <div className="survey-duplicate-record" key={record.id}>
                <div><strong>الرصيد: {record.openingStockQnt ?? 'غير محدد'}</strong>
                  <span>المعرّف: <bdi>{record.id}</bdi></span>
                  <span>الإنشاء: {duplicateRecordTime(record.createdAt)} · آخر تعديل: {duplicateRecordTime(record.updatedAt)}</span>
                </div>
                <button type="button" className="btn survey-danger" disabled={busy || productGroup.records.length <= 1}
                  onClick={() => removeOpeningDuplicate(productGroup, record)}>{deletingDuplicateId === record.id ? 'جارٍ الحذف...' : 'حذف هذا السجل'}</button>
              </div>)}
            </div>) : <p className="survey-success">لا توجد أرصدة افتتاحية متكررة حاليًا لهذا الفرع.</p>}
          {openingMessage && <p className={openingMessageError ? 'survey-error' : 'survey-success'} role="status">{openingMessage}</p>}
        </section>
      </div>}
      {duplicateCase && <div className="survey-duplicate-backdrop" role="presentation">
        <section className="survey-duplicate-dialog" role="dialog" aria-modal="true" aria-label="السجلات المكررة">
          <div className="survey-modal-header"><div><h3>سجلات مكررة: {duplicateCase.productName}</h3><p>{branch.name || branch.id} · آخر يوم جرد {duplicateCase.targetDate}</p></div>
            <button type="button" className="survey-close" disabled={busy} onClick={() => setDuplicateCase(null)}>×</button></div>
          <p>راجع المعرف والرصيد والتوقيت قبل اختيار السجل المراد حذفه. لا يمكن حذف آخر سجل من كل مجموعة.</p>
          {duplicateCase.groups.map((group) => <div className="survey-duplicate-group" key={group.collectionName}>
            <h4>{group.title} ({group.records.length})</h4>
            {group.records.map((record) => <div className="survey-duplicate-record" key={record.id}>
              <div><strong>المعرف: {record.id}</strong>
                {record.closeStock != null && <span>الرصيد الختامي: {record.closeStock}</span>}
                {record.openingStockQnt != null && <span>الرصيد الافتتاحي الحالي: {record.openingStockQnt}</span>}
                {record.add != null && <span>الجرد: {record.add}</span>}
                <span>الإنشاء: {duplicateRecordTime(record.createdAt)} · آخر تعديل: {duplicateRecordTime(record.updatedAt)}</span>
                {record.matchesSummary && <small>{group.collectionName === 'dailyReportsUpdates'
                  ? 'أحدث علامة تحديث في المجموعة' : 'مطابق لرصيد الملخص المحفوظ'}</small>}
              </div>
              <button type="button" className="btn survey-danger" disabled={busy || group.records.length <= 1}
                onClick={() => removeDuplicate(group, record)}>{deletingDuplicateId === record.id ? 'جارٍ الحذف...' : 'حذف السجل'}</button>
            </div>)}
          </div>)}
          {duplicateMessage && <p className={duplicateMessageError ? 'survey-error' : 'survey-success'} role="status">{duplicateMessage}</p>}
          {!duplicateCase.groups.length && <button type="button" className="btn btn-primary" onClick={() => setDuplicateCase(null)}>إغلاق وإعادة المحاولة</button>}
        </section>
      </div>}
    </section>
  </div>;
};

export default InventoryResponseModal;
