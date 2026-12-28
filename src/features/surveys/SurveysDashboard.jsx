import { flushSync } from 'react-dom';
import { withInventoryHistory } from './inventoryHistory.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DashboardLayout from '../../layouts/DashboardLayout';
import { RESPONSE_STATUS, SURVEY_STATUS, formatMonth, getCurrentMonth } from './surveyConstants';
import { loadInventoryWeek, createSurvey, deleteSurveyMonth, deleteSurveyPermanently, getBranches, getResponsesForSurvey, getSurveyAccessOverrides, getSurveys, resetBranchSurveyResponse, updateSurvey, updateSurveyStatus } from './surveyService';
import { auth } from '../../config/firebase';
import SurveyEditor from './SurveyEditor';
import SurveyResponseDetailsModal from './SurveyResponseDetailsModal';
import InventoryResponseModal from './InventoryResponseModal';
import SurveyPdfDocument from './SurveyPdfDocument';
import SurveyFieldPdfDocument from './SurveyFieldPdfDocument';
import { createSurveyFieldsWorkbook } from './surveyFieldExcel';
import { createSurveyInventoryWorkbook, INVENTORY_EXPORT_FIELDS } from './surveyInventoryExcel';
import { saveAs } from 'file-saver';
import { getExpiredOccurrences, getLatestDueOccurrence, getResponseMonth, getSurveyMonitoringMonths, getSurveySchedule, listDueOccurrencesInMonth, occurrenceDateOfResponse } from './surveySchedule';
import './survey.css';

const statusLabel = { active: 'نشط', paused: 'موقوف', archived: 'مؤرشف' };

/**
 * Manages survey definitions, responses, and missed deadlines.
 * 1. Load surveys and branch answers.
 * 2. Show missed occurrences while general attempts are managed with branches.
 * 3. Review answers and export selected branches, dates, and inventory columns.
 */
const SurveysDashboard = () => {
  const [surveys, setSurveys] = useState([]);
  const [branches, setBranches] = useState([]);
  const [responses, setResponses] = useState([]);
  const [selectedSurveyId, setSelectedSurveyId] = useState('');
  const [editorSurvey, setEditorSurvey] = useState(undefined);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [responsesLoading, setResponsesLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [inventoryPdf, setInventoryPdf] = useState(null);
  const [selectedResponse, setSelectedResponse] = useState(null);
  const [selectedCell, setSelectedCell] = useState(null);
  const [exportMonth, setExportMonth] = useState(getCurrentMonth());
  const [exportBranchIds, setExportBranchIds] = useState([]);
  const [exportQuestionIds, setExportQuestionIds] = useState([]);
  const [exportInventoryColumnIds, setExportInventoryColumnIds] = useState(() => INVENTORY_EXPORT_FIELDS.map((field) => field.id));
  const [exportFormat, setExportFormat] = useState('pdf');
  const [exportPageType, setExportPageType] = useState('fields');
  const [exportDate, setExportDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const [resettingResponseId, setResettingResponseId] = useState('');
  const [deletingSurveyId, setDeletingSurveyId] = useState('');
  const [accessOverrides, setAccessOverrides] = useState([]);
  const [statusTick, setStatusTick] = useState(0);
  const statusNow = new Date();
  const pdfRef = useRef(null);
  const fieldPdfRefs = useRef(new Map());

  const selectedSurvey = surveys.find((survey) => survey.id === selectedSurveyId) || null;
  const months = getSurveyMonitoringMonths(selectedSurvey, responses, statusNow);
  // NOTE: The previously selected export month may not belong to a newly selected survey.
  const selectedExportMonth = months.includes(exportMonth) ? exportMonth : months[0] || '';
  const visibleBranches = useMemo(() => selectedSurvey ? branches.filter((branch) =>
    selectedSurvey.targetBranchIds?.includes(branch.id) || responses.some((response) => response.branchId === branch.id)) : [], [branches, responses, selectedSurvey]);
  const exportQuestions = useMemo(() => {
    const currentQuestions = selectedSurvey?.questions || [];
    const currentIds = new Set(currentQuestions.map((question) => question.id));
    const previousQuestions = responses
      .filter((response) => getResponseMonth(response) === selectedExportMonth)
      .flatMap((response) => response.surveySnapshot?.questions || [])
      .filter((question, index, questions) => !currentIds.has(question.id) && questions.findIndex((item) => item.id === question.id) === index);
    return [...currentQuestions, ...previousQuestions.map((question) => ({ ...question, previous: true }))];
  }, [selectedSurvey, responses, selectedExportMonth]);
  const selectedExportQuestions = exportQuestions.filter((question) => exportQuestionIds.includes(question.id));
  const exportDates = selectedSurvey && selectedExportMonth ? [...new Set([
    ...listDueOccurrencesInMonth(selectedSurvey, selectedExportMonth),
    ...responses.filter((response) => getResponseMonth(response) === selectedExportMonth).map(occurrenceDateOfResponse).filter(Boolean),
  ])].sort().reverse() : [];
  const selectedExportDate = exportDates.includes(exportDate) ? exportDate : exportDates[0] || '';

  const loadSurveys = useCallback(async () => {
    try {
      setIsLoading(true);
      const [surveyList, branchList] = await Promise.all([getSurveys(), getBranches()]);
      setSurveys(surveyList);
      setBranches(branchList);
      setSelectedSurveyId((current) => surveyList.some((survey) => survey.id === current) ? current : surveyList[0]?.id || '');
    } catch (error) { setMessage('تعذر تحميل الاستبيانات والفروع.'); console.error(error); }
    finally { setIsLoading(false); }
  }, []);

  useEffect(() => { loadSurveys(); }, [loadSurveys]);
  useEffect(() => {
    if (!selectedSurveyId) { setResponses([]); return undefined; }
    let live = true;
    setResponsesLoading(true);
    getResponsesForSurvey(selectedSurveyId)
      .then((items) => { if (live) setResponses(items); })
      .catch((error) => { if (live) setMessage('تعذر تحميل إجابات الاستبيان.'); console.error(error); })
      .finally(() => { if (live) setResponsesLoading(false); });
    return () => { live = false; };
  }, [selectedSurveyId, statusTick]);
  useEffect(() => { setExportBranchIds(selectedSurvey?.targetBranchIds || []); }, [selectedSurveyId, selectedSurvey?.targetBranchIds]);
  useEffect(() => {
    setExportQuestionIds([]);
    setExportInventoryColumnIds(INVENTORY_EXPORT_FIELDS.map((field) => field.id));
    fieldPdfRefs.current.clear();
  }, [selectedSurveyId]);
  useEffect(() => {
    const timer = window.setInterval(() => setStatusTick((current) => current + 1), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!selectedSurveyId) { setAccessOverrides([]); return undefined; }
    let active = true;
    getSurveyAccessOverrides(selectedSurveyId).then((items) => { if (active) setAccessOverrides(items); })
      .catch((error) => { console.error(error); if (active) setMessage('تعذر تحميل حالات فتح التقييد.'); });
    return () => { active = false; };
  }, [selectedSurveyId, statusTick]);

  const restrictedBranches = selectedSurvey ? branches.flatMap((branch) => {
    if (!selectedSurvey.targetBranchIds?.includes(branch.id) || selectedSurvey.excludedBranchIds?.includes(branch.id)) return [];
    const missed = getExpiredOccurrences(selectedSurvey, responses.filter((response) => response.branchId === branch.id), statusNow);
    if (!missed.length) return [];
    const occurrenceDate = missed[0];
    const grant = accessOverrides.find((item) => item.branchId === branch.id && item.occurrenceDate === occurrenceDate && !item.cancelledAt);
    return [{ branch, occurrenceDate, reopened: branch.ban == null && !!grant?.expiresAt?.toDate && grant.expiresAt.toDate() > statusNow }];
  }) : [];

  const saveSurvey = async (form) => {
    try {
      setIsSaving(true);
      if (editorSurvey) await updateSurvey(editorSurvey, form);
      else await createSurvey(form);
      setEditorSurvey(undefined);
      setMessage(editorSurvey ? 'تم تعديل الاستبيان.' : 'تم إنشاء الاستبيان.');
      await loadSurveys();
    } catch (error) { setMessage('تعذر حفظ الاستبيان.'); console.error(error); }
    finally { setIsSaving(false); }
  };

  const changeStatus = async (survey, status) => {
    try {
      await updateSurveyStatus(survey.id, status);
      setSurveys((current) => current.map((item) => item.id === survey.id ? { ...item, status } : item));
      setMessage(status === SURVEY_STATUS.ARCHIVED ? 'تمت الأرشفة، وبقيت الإجابات محفوظة.' : 'تم تغيير حالة الاستبيان.');
    } catch (error) { setMessage('تعذر تغيير الحالة.'); console.error(error); }
  };

  /**
   * Deletes a survey and its saved answers after confirming the full scope.
   * 1. Count linked answers and explain any retained inventory adjustments.
   * 2. Delete the survey, answers, and answer revisions.
   * 3. Reload the list and clear the selected response.
   */
  const removeSurvey = async (survey) => {
    try {
      // STEP 1: Show the exact scope before the irreversible action.
      setDeletingSurveyId(survey.id);
      const linkedResponses = await getResponsesForSurvey(survey.id);
      const monthsCount = new Set(linkedResponses.map(getResponseMonth).filter(Boolean)).size;
      const inventoryNote = survey.kind === 'inventory' ? '\nالأرصدة التي طُبّق عليها فائض سابقًا لن تعود تلقائيًا؛ فهي جزء من الجرد اليومي.' : '';
      if (!window.confirm(`حذف نهائي لاستبيان «${survey.title}» و${linkedResponses.length} إجابة من ${monthsCount} شهر، مع سجلات تصحيح الإجابات؟ لا يمكن التراجع.${inventoryNote}`)) return;
      // STEP 2: Remove the survey's own documents.
      const count = await deleteSurveyPermanently(survey.id);
      setMessage(`تم حذف الاستبيان و${count} إجابة وسجلات تصحيحها.`);
      // STEP 3: Drop stale details and load the remaining surveys.
      setResponses([]);
      setSelectedResponse(null);
      setSelectedCell(null);
      await loadSurveys();
    } catch (error) { setMessage('تعذر إكمال الحذف. تحقق من صلاحيات Firestore وأعد المحاولة.'); console.error(error); }
    finally { setDeletingSurveyId(''); }
  };

  const removeMonth = async () => {
    if (!selectedSurvey || !selectedExportMonth || selectedExportMonth === getCurrentMonth()) return;
    const count = responses.filter((response) => getResponseMonth(response) === selectedExportMonth).length;
    if (!count) return;
    if (!window.confirm(`حذف ${count} إجابة لاستبيان «${selectedSurvey.title}» في ${formatMonth(selectedExportMonth)} نهائياً؟`)) return;
    try {
      await deleteSurveyMonth(selectedSurvey.id, selectedExportMonth);
      setResponses((current) => current.filter((response) => getResponseMonth(response) !== selectedExportMonth));
      setMessage(`تم حذف إجابات ${formatMonth(selectedExportMonth)} وسجلات تصحيحها.`);
    } catch (error) { setMessage('تعذر حذف إجابات الشهر.'); console.error(error); }
  };

  /**
   * Reopens one current branch occurrence for a fresh answer.
   * 1. Confirm the scope and explain retained stock adjustments.
   * 2. Reset the response with an audit entry.
   * 3. Update the monitoring view without another collection read.
   */
  const resetBranchResponse = async (response, branch) => {
    // STEP 1: Require explicit confirmation for this branch and date.
    const date = occurrenceDateOfResponse(response);
    const notice = selectedSurvey?.kind === 'inventory'
      ? '\nالفائض الذي أضيف سابقًا إلى الجرد سيبقى في رصيده، وستبدأ إعادة التعبئة من الرصيد الحالي.' : '';
    if (!window.confirm(`مسح إجابة «${branch.name || branch.id}» لموعد ${date} ليعبئها الفرع من جديد؟${notice}`)) return;
    try {
      setResettingResponseId(response.id);
      // STEP 2: Reset only this response and retain its prior values in the revision log.
      await resetBranchSurveyResponse({
        responseId: response.id, surveyId: response.surveyId,
        branchId: branch.id, userId: auth.currentUser?.uid || null,
      });
      // STEP 3: Show the occurrence as pending immediately.
      setResponses((current) => current.filter((item) => item.id !== response.id));
      setSelectedResponse(null);
      setMessage(`تم مسح إجابة ${branch.name || branch.id} لموعد ${date}. يمكن للفرع تعبئتها من جديد.`);
    } catch (error) {
      setMessage(error.message || 'تعذر مسح إجابة الفرع.');
      console.error(error);
    } finally {
      setResettingResponseId('');
    }
  };

  const prepareInventoryExport = () => {
    const ids = new Set(exportBranches.map((branch) => branch.id));
    return Promise.all(responses
      .filter((item) => item.occurrenceDate === selectedExportDate && ids.has(item.branchId))
      .map((item) => withInventoryHistory(selectedSurvey, item, responses, loadInventoryWeek, exportInventoryColumnIds)));
  };

  /**
   * Exports the selected inventory date and fields in one PDF.
   * 1. Validate the selection and fill missing weekly fields for selected branches.
   * 2. Render the prepared single-date PDF and save it with the date in its name.
   */
  const exportInventoryPdf = async () => {
    // STEP 1: Prepare only the chosen occurrence and selected columns.
    if (!selectedSurvey || selectedSurvey.kind !== 'inventory' || !selectedExportDate ||
        !exportBranches.length || !exportInventoryColumnIds.length) return;
    try {
      setExporting(true);
      const { default: html2pdf } = await import('html2pdf.js');
      const prepared = await prepareInventoryExport();
      // STEP 2: Commit the selected snapshot before html2pdf reads the DOM.
      flushSync(() => setInventoryPdf({ survey: selectedSurvey, month: selectedExportMonth, date: selectedExportDate,
        branches: exportBranches, responses: prepared, inventoryFieldIds: exportInventoryColumnIds }));
      const filename = `جرد_${selectedSurvey.title}_${selectedExportDate}.pdf`.replace(/[\\/:*?"<>|]/g, '_');
      await html2pdf().set({
        margin: [8, 8, 8, 8], filename,
        image: { type: 'jpeg', quality: 0.97 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 760 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
        pagebreak: { mode: ['css'] },
      }).from(pdfRef.current).save();
      setMessage(`تم تصدير ${exportBranches.length} فرع في ملف PDF لموعد ${selectedExportDate}.`);
    } catch (error) { setMessage('تعذر إنشاء ملف PDF.'); console.error(error); }
    finally { setInventoryPdf(null); setExporting(false); }
  };

  /**
   * Export the selected inventory date with worksheets grouped by field or branch.
   * 1. Validate the selection and build the workbook with weekly history.
   * 2. Save the workbook or report an export error.
   */
  const exportInventoryExcel = async () => {
    // STEP 1: Load missing history only for selected branches and fields.
    if (!selectedSurvey || !selectedExportDate || !exportBranches.length || !exportInventoryColumnIds.length) return;
    try {
      setExporting(true);
      const workbook = await createSurveyInventoryWorkbook({
        survey: selectedSurvey, date: selectedExportDate, branches: exportBranches, responses: await prepareInventoryExport(),
        selectedColumnIds: exportInventoryColumnIds, pageType: exportPageType,
      });
      // STEP 2: Save one Excel file containing the selected worksheet arrangement.
      const buffer = await workbook.xlsx.writeBuffer();
      const filename = `جرد_${selectedSurvey.title}_${selectedExportDate}.xlsx`.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
      saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
      setMessage('تم تصدير إجابات جرد الأصناف إلى Excel.');
    } catch (error) { setMessage('تعذر تصدير جرد الأصناف.'); console.error(error); }
    finally { setExporting(false); }
  };

  const exportSelectedFields = async () => {
    if (!selectedSurvey || !selectedExportDate || !exportBranches.length || !selectedExportQuestions.length) return;
    let completed = 0;
    try {
      setExporting(true);
      if (exportFormat === 'excel') {
        const workbook = await createSurveyFieldsWorkbook({ survey: selectedSurvey, questions: selectedExportQuestions, date: selectedExportDate, branches: exportBranches, responses });
        const buffer = await workbook.xlsx.writeBuffer();
        const filename = `استبيان_${selectedSurvey.title}_${selectedExportDate}.xlsx`.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
        saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
        completed = selectedExportQuestions.length;
        setMessage(`تم تجهيز ملف Excel واحد يحتوي ${completed} ${completed === 1 ? 'تبويب' : 'تبويبات'}، تبويب لكل حقل.`);
      } else {
        const { default: html2pdf } = await import('html2pdf.js');
        for (const [index, question] of selectedExportQuestions.entries()) {
          const filename = `استبيان_${selectedSurvey.title}_${question.label}_${selectedExportDate}_${index + 1}`.replace(/[\\/:*?"<>|]/g, '_').slice(0, 120);
          const element = fieldPdfRefs.current.get(question.id);
          if (!element) throw new Error(`تعذر تجهيز تقرير ${question.label}`);
          const blob = await html2pdf().set({
            margin: [8, 8, 8, 8],
            image: { type: 'jpeg', quality: 0.97 },
            html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: question.type === 'health_documents' ? 1020 : 720 },
            jsPDF: { unit: 'mm', format: 'a4', orientation: question.type === 'health_documents' ? 'landscape' : 'portrait' },
            pagebreak: { mode: ['css', 'legacy'], avoid: ['tr'] },
          }).from(element).outputPdf('blob');
          saveAs(blob, `${filename}.pdf`);
          completed += 1;
        }
        setMessage(`تم تجهيز ${completed} ملفات PDF، ملف مستقل لكل حقل.`);
      }
    } catch (error) {
      setMessage(exportFormat === 'excel' ? 'تعذر إنشاء ملف Excel.' : `تعذر إكمال التصدير بعد تجهيز ${completed} من ${selectedExportQuestions.length} ملفات PDF.`);
      console.error(error);
    } finally { setExporting(false); }
  };

  const exportBranches = branches.filter((branch) => exportBranchIds.includes(branch.id));
  const selectedFieldCount = selectedSurvey?.kind === 'inventory' ? exportInventoryColumnIds.length : selectedExportQuestions.length;
  const getCellDates = (branchId, month) => [...new Set([
    ...listDueOccurrencesInMonth(selectedSurvey, month),
    ...responses.filter((response) => response.branchId === branchId && getResponseMonth(response) === month).map(occurrenceDateOfResponse).filter(Boolean),
  ])].sort().reverse();
  const getResponse = (branchId, date) => responses.find((response) => response.branchId === branchId && occurrenceDateOfResponse(response) === date);
  const latestDue = selectedSurvey ? getLatestDueOccurrence(selectedSurvey) : null;

  return <DashboardLayout title="إدارة الاستبيانات" role="admin">
    {message && <div className="survey-message" role="status">{message}</div>}
    {editorSurvey !== undefined && <SurveyEditor key={editorSurvey?.id || 'new'} survey={editorSurvey} branches={branches} onSave={saveSurvey} onCancel={() => setEditorSurvey(undefined)} saving={isSaving} />}

    <section className="survey-list-section"><div className="survey-list-heading"><h2>الاستبيانات</h2><button type="button" className="survey-add-button" title="إضافة استبيان" aria-label="إضافة استبيان" onClick={() => setEditorSurvey(null)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button></div>{isLoading ? <p>جاري التحميل...</p> : surveys.length === 0 ? <div className="card">لا توجد استبيانات بعد.</div> : <div className="survey-admin-list">{surveys.map((survey) => <article className="survey-admin-item card" key={survey.id}>
      <div><h3>{survey.title}</h3><p>{survey.description || 'بدون وصف'}</p><small>{survey.targetBranchIds?.length || 0} فرع · {({ daily: 'يومي', weekly: 'أسبوعي', month_start: 'بداية الشهر', month_end: 'نهاية الشهر' })[getSurveySchedule(survey).type]} · يبدأ {getSurveySchedule(survey).startDate} · {getSurveySchedule(survey).startTime && getSurveySchedule(survey).startTime !== '00:00' ? `الساعة ${getSurveySchedule(survey).startTime}` : 'بداية اليوم'}</small></div>
      <div className="survey-admin-actions"><span className={`survey-response-state ${survey.status}`}>{statusLabel[survey.status]}</span>
        <button type="button" className="survey-icon-button survey-admin-icon" title="تعديل" aria-label={`تعديل ${survey.title}`} onClick={() => setEditorSurvey(survey)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L9 17l-4 1 1-4Z" /></svg></button>
        {survey.status === SURVEY_STATUS.ACTIVE ? <button type="button" className="survey-icon-button survey-admin-icon" title="إيقاف" aria-label={`إيقاف ${survey.title}`} onClick={() => changeStatus(survey, SURVEY_STATUS.PAUSED)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg></button> : <button type="button" className="survey-icon-button survey-admin-icon" title="تشغيل" aria-label={`تشغيل ${survey.title}`} onClick={() => changeStatus(survey, SURVEY_STATUS.ACTIVE)}><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5a1 1 0 0 1 1.5-.86l11 7.5a1 1 0 0 1 0 1.72l-11 7.5A1 1 0 0 1 7 19.5Z" /></svg></button>}
        {survey.status !== SURVEY_STATUS.ARCHIVED && <button type="button" className="survey-icon-button survey-admin-icon" title="أرشفة" aria-label={`أرشفة ${survey.title}`} onClick={() => changeStatus(survey, SURVEY_STATUS.ARCHIVED)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v12h14V8m-10 4h6" /></svg></button>}
        <button type="button" className="survey-icon-button survey-icon-delete survey-admin-icon" title={deletingSurveyId === survey.id ? 'جارٍ الحذف...' : 'حذف الاستبيان'} aria-label={deletingSurveyId === survey.id ? `جارٍ حذف ${survey.title}` : `حذف الاستبيان ${survey.title}`} disabled={!!deletingSurveyId} onClick={() => removeSurvey(survey)}>{deletingSurveyId === survey.id ? <span className="survey-loading-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m5 4v7m4-7v7" /></svg>}</button>
      </div>
    </article>)}</div>}</section>

    <section className="survey-monitor card"><div className="survey-section-heading"><div><h2>متابعة الفروع حسب الشهر</h2><p>اضغط على الشهر لرؤية كل موعد وإجابة الفرع.</p></div>{surveys.length > 0 && <select className="input-field survey-select" value={selectedSurveyId} onChange={(event) => { setSelectedSurveyId(event.target.value); setSelectedResponse(null); setSelectedCell(null); }}><option value="" disabled>اختر الاستبيان</option>{surveys.map((survey) => <option key={survey.id} value={survey.id}>{survey.title}</option>)}</select>}</div>
      {!responsesLoading && restrictedBranches.length > 0 && <div className="survey-restrictions"><h3>المواعيد المتأخرة لهذا الاستبيان</h3>{restrictedBranches.map((item) => <div className="survey-restriction-row" key={item.branch.id}>
        <strong>{item.branch.name || item.branch.id}</strong><span>موعد {item.occurrenceDate} · {item.reopened ? 'مفتوح للتعبئة' : item.branch.ban == null ? 'غير محظور' : 'محظور'}</span>
        <span>تُدار المحاولات الإضافية من قسم الفروع.</span>
      </div>)}</div>}
      {responsesLoading && <p>جاري تحميل الإجابات...</p>}
      {selectedSurvey && (months.length ? <div className="survey-table-wrap survey-overview-wrap"><table className="survey-monitor-table survey-overview-table" style={{ '--survey-months-width': `${months.length * 140}px` }}><thead><tr><th>الفرع</th>{months.map((month) => <th key={month}>{formatMonth(month)}</th>)}</tr></thead><tbody>{visibleBranches.map((branch) => <tr key={branch.id}><td>{branch.name || branch.id}</td>{months.map((month) => { const dates = getCellDates(branch.id, month); const completed = dates.filter((date) => getResponse(branch.id, date)?.status === RESPONSE_STATUS.SUBMITTED).length; const state = dates.length === 0 ? 'not-applicable' : completed === dates.length ? 'submitted' : 'pending'; return <td key={month}>{dates.length ? <button type="button" className={`survey-response-state survey-state-button ${state}`} onClick={() => setSelectedCell({ branch, month })}>{completed} / {dates.length} تم</button> : <span className="survey-response-state not-applicable">—</span>}</td>; })}</tr>)}</tbody></table></div> : <p role="status">لم يبدأ موعد هذا الاستبيان بعد.</p>)}

    </section>
    {selectedCell && selectedSurvey && <div className="survey-modal-backdrop" role="presentation" onMouseDown={resettingResponseId ? undefined : () => setSelectedCell(null)}>
      <section className="survey-modal survey-occurrence-dialog" role="dialog" aria-modal={!selectedResponse} aria-label="تفاصيل إجابات الفرع" onMouseDown={(event) => event.stopPropagation()}>
        <div className="survey-section-heading"><h3>{selectedCell.branch.name || selectedCell.branch.id} · {formatMonth(selectedCell.month)}</h3><button type="button" className="survey-close" aria-label="إغلاق" disabled={!!resettingResponseId} onClick={() => setSelectedCell(null)}>×</button></div>
        {getCellDates(selectedCell.branch.id, selectedCell.month).map((date) => {
          const response = getResponse(selectedCell.branch.id, date);
          const state = response?.status || (latestDue && date < latestDue ? 'missed' : 'pending');
          const canReset = response && selectedSurvey.status === SURVEY_STATUS.ACTIVE && date === latestDue &&
            selectedSurvey.targetBranchIds?.includes(selectedCell.branch.id) &&
            !selectedSurvey.excludedBranchIds?.includes(selectedCell.branch.id);
          return <div className="survey-occurrence-row" key={date}>
            <strong><bdi>{date}</bdi></strong><span className={`survey-response-state ${state}`}>{response?.status === RESPONSE_STATUS.SUBMITTED ? 'تم الإرسال' : response?.status === RESPONSE_STATUS.DRAFT ? 'مسودة' : state === 'missed' ? 'فات موعده' : 'بانتظار الإجابة'}</span>
            {(response || canReset) && <div className="survey-occurrence-actions">
              {response && <button type="button" className="survey-occurrence-icon survey-secondary" title="عرض التفاصيل" aria-label={`عرض تفاصيل ${date}`} onClick={() => setSelectedResponse({ response, branch: selectedCell.branch })}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" /><circle cx="12" cy="12" r="2.5" /></svg></button>}
              {canReset && <button type="button" className="survey-occurrence-icon survey-occurrence-reset" title="مسح الإجابة لإعادة التعبئة" aria-label={`مسح إجابة ${date} لإعادة التعبئة`} aria-busy={resettingResponseId === response.id} disabled={!!resettingResponseId} onClick={() => resetBranchResponse(response, selectedCell.branch)}>{resettingResponseId === response.id ? <span className="survey-loading-spinner" aria-hidden="true" /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 8v4l3 2" /></svg>}</button>}
            </div>}
          </div>;
        })}
      </section></div>}

    {selectedSurvey && <section className="survey-monitor card survey-export-panel">
      <h2>تصدير بيانات الاستبيان</h2>
      <p className="survey-helper">{selectedSurvey.kind === 'inventory' ? 'اختر موعد الاستبيان والفروع وحقول الجرد ونوع الملف. تعرض ملفات PDF الحقول المختارة فقط، ويمكن ترتيب أوراق Excel حسب الحقول أو الفروع.' : 'اختر موعد الاستبيان والفروع والحقول ونوع الملف. في PDF يُنشأ ملف لكل حقل، وفي Excel ملف واحد بتبويب لكل حقل.'}</p>
      <div className="survey-form-grid">
        <label>الشهر<select className="input-field" value={selectedExportMonth} disabled={!months.length} onChange={(event) => { setExportMonth(event.target.value); setExportQuestionIds([]); setExportDate(''); }}>
          {!months.length && <option value="">لا توجد أشهر للعرض</option>}
          {months.map((month) => <option key={month} value={month}>{formatMonth(month)}</option>)}
        </select></label>
        <label>تاريخ موعد الاستبيان<select className="input-field" value={selectedExportDate} onChange={(event) => setExportDate(event.target.value)} disabled={!exportDates.length}>
          <option value="" disabled>لا توجد مواعيد في هذا الشهر</option>
          {exportDates.map((date) => <option key={date} value={date}>{date}</option>)}
        </select></label>
        <label>نوع الملف<select className="input-field" value={exportFormat} onChange={(event) => setExportFormat(event.target.value)}>
          <option value="pdf">PDF</option>
          <option value="excel">Excel (.xlsx)</option>
        </select></label>
        {selectedSurvey.kind === 'inventory' && exportFormat === 'excel' && <label>نوع الصفحات<select className="input-field" value={exportPageType} onChange={(event) => setExportPageType(event.target.value)}>
          <option value="fields">حقول</option>
          <option value="branches">فروع</option>
        </select></label>}
      </div>
      {selectedSurvey.kind !== 'inventory' && <fieldset className="survey-export-fields"><legend>حقول التقرير</legend>
        <div className="survey-export-fields-header"><span>{selectedExportQuestions.length} من {exportQuestions.length} حقل محدد</span>
          <button type="button" className="survey-text-button" onClick={() => setExportQuestionIds(selectedExportQuestions.length === exportQuestions.length ? [] : exportQuestions.map((question) => question.id))}>
            {selectedExportQuestions.length === exportQuestions.length ? 'إلغاء اختيار الكل' : 'اختيار الكل'}
          </button>
        </div>
        <div className="survey-checkbox-grid">{exportQuestions.map((question) => <label key={question.id}>
          <input type="checkbox" checked={exportQuestionIds.includes(question.id)} onChange={() => setExportQuestionIds((current) => current.includes(question.id) ? current.filter((id) => id !== question.id) : [...current, question.id])} />
          {question.label}{question.previous ? ' (حقل سابق)' : ''}
        </label>)}</div>
      </fieldset>}
      {selectedSurvey.kind === 'inventory' && <fieldset className="survey-export-fields"><legend>حقول جرد الأصناف</legend>
        <div className="survey-export-fields-header"><span>{exportInventoryColumnIds.length} من {INVENTORY_EXPORT_FIELDS.length} حقول مختارة · {exportFormat === 'excel' ? exportPageType === 'branches' ? 'كل فرع في ورقة مستقلة والحقول المختارة داخلها' : 'كل حقل في ورقة مستقلة' : 'تظهر الحقول المختارة في PDF'}</span>
          <button type="button" className="survey-text-button" onClick={() => setExportInventoryColumnIds((current) => current.length === INVENTORY_EXPORT_FIELDS.length ? [] : INVENTORY_EXPORT_FIELDS.map((field) => field.id))}>
            {exportInventoryColumnIds.length === INVENTORY_EXPORT_FIELDS.length ? 'إلغاء اختيار الكل' : 'اختيار الكل'}
          </button>
        </div>
        <div className="survey-checkbox-grid">{INVENTORY_EXPORT_FIELDS.map((field) => <label key={field.id}>
          <input type="checkbox" checked={exportInventoryColumnIds.includes(field.id)} onChange={() => setExportInventoryColumnIds((current) => current.includes(field.id) ? current.filter((id) => id !== field.id) : [...current, field.id])} />
          {field.label}
        </label>)}</div>
      </fieldset>}
      <div className="survey-export-fields-header"><strong>الفروع المختارة: {exportBranches.length}</strong>
        <button type="button" className="survey-text-button" onClick={() => setExportBranchIds(exportBranches.length === branches.length ? [] : branches.map((branch) => branch.id))}>
          {exportBranches.length === branches.length ? 'إلغاء اختيار الكل' : 'اختيار الكل'}
        </button>
      </div>
      <div className="survey-checkbox-grid">{branches.map((branch) => <label key={branch.id}>
        <input type="checkbox" checked={exportBranchIds.includes(branch.id)} onChange={() => setExportBranchIds((current) => current.includes(branch.id) ? current.filter((id) => id !== branch.id) : [...current, branch.id])} />
        {branch.name || branch.id}
      </label>)}</div>
      <div className="survey-actions survey-export-actions">
        <button type="button" className="btn btn-primary" disabled={!selectedFieldCount || !selectedExportDate || !exportBranches.length || exporting || responsesLoading}
          onClick={selectedSurvey.kind === 'inventory' ? exportFormat === 'pdf' ? exportInventoryPdf : exportInventoryExcel : exportSelectedFields}>
          {exporting ? 'جاري تجهيز التصدير...' : selectedSurvey.kind === 'inventory'
            ? exportFormat === 'pdf' ? 'تصدير PDF' : `تصدير Excel (${exportPageType === 'branches' ? exportBranches.length : selectedFieldCount} ${(exportPageType === 'branches' ? exportBranches.length : selectedFieldCount) === 1 ? 'ورقة' : 'أوراق'})`
            : exportFormat === 'excel' ? `تصدير ملف Excel (${selectedFieldCount} ${selectedFieldCount === 1 ? 'تبويب' : 'تبويبات'})` : `تصدير ${selectedFieldCount} ${selectedFieldCount === 1 ? 'ملف PDF' : 'ملفات PDF'}`}
        </button>
        {selectedExportMonth && selectedExportMonth !== getCurrentMonth() && responses.some((response) => getResponseMonth(response) === selectedExportMonth) && <button type="button" className="btn survey-danger" onClick={removeMonth}>حذف إجابات هذا الشهر نهائياً</button>}
      </div>
    </section>}
    {selectedSurvey && selectedExportMonth && selectedExportDate && exportBranches.length > 0 && exportFormat === 'pdf' && <div className="survey-pdf-host" aria-hidden="true">{selectedSurvey.kind === 'inventory' ? inventoryPdf && <div ref={pdfRef}><SurveyPdfDocument {...inventoryPdf} /></div> : selectedExportQuestions.map((question) => <div key={question.id} ref={(node) => { if (node) fieldPdfRefs.current.set(question.id, node); else fieldPdfRefs.current.delete(question.id); }}><SurveyFieldPdfDocument survey={selectedSurvey} question={question} date={selectedExportDate} branches={exportBranches} responses={responses} /></div>)}</div>}
    {selectedResponse && selectedSurvey && (selectedSurvey.kind === 'inventory' ? <InventoryResponseModal survey={selectedSurvey} responses={responses} key={selectedResponse.response.id} response={selectedResponse.response} branch={selectedResponse.branch} onClose={() => setSelectedResponse(null)} onUpdated={(updated, message) => { setResponses((current) => current.map((item) => item.id === updated.id ? updated : item)); setSelectedResponse((current) => ({ ...current, response: updated })); if (message) setMessage(message); }} /> : <SurveyResponseDetailsModal key={selectedResponse.response.id} response={selectedResponse.response} branch={selectedResponse.branch} survey={selectedSurvey} onClose={() => setSelectedResponse(null)} onUpdated={(updated) => { setResponses((current) => current.map((item) => item.id === updated.id ? updated : item)); setSelectedResponse({ ...selectedResponse, response: updated }); setMessage('تم تصحيح إجابة الفرع وحفظ سجل التعديل.'); }} />)}
  </DashboardLayout>;
};

export default SurveysDashboard;
