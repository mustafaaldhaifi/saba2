import { currentActivityId, withActivityId } from '../../config/activity.js';
import { collection, doc, getDocs, setDoc, serverTimestamp, writeBatch } from '../../config/scopedFirestore.js';
import { auth, db } from '../../config/firebase';
import { accountEmail } from '../../config/accountEmail.js';
import { initializeApp, deleteApp } from 'firebase/app';
import { createUserWithEmailAndPassword, deleteUser, getAuth, inMemoryPersistence, setPersistence } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';

const assertAdmin = () => {
  if (auth.currentUser?.email?.toLowerCase() !== 'admin@saba321.com') {
    throw new Error('هذا الإعداد متاح للإدارة فقط.');
  }
};

const assertBranchId = (branchId) => {
  if (typeof branchId !== 'string' || !branchId || branchId.includes('/')) {
    throw new Error('معرّف الفرع غير صحيح. حدّث الصفحة.');
  }
};

export const DAILY_INVENTORY_COLUMNS = [
  { id: 'openingStockQnt', label: 'الموجودة' }, { id: 'recieved', label: 'المستلم' },
  { id: 'add', label: 'الجرد' }, { id: 'sales', label: 'المبيعات' },
  { id: 'staffMeal', label: 'وجبة موظف' }, { id: 'freeIncrease', label: 'تعويض زبون' },
  { id: 'canceled', label: 'مكنسل' }, { id: 'directTransfer', label: 'تحويل مباشر' },
  { id: 'transfer', label: 'تحويل' }, { id: 'dameged', label: 'التالف' },
  { id: 'closeStock', label: 'المتبقي' },
];

/** Reads current choices while preserving older opening and closing settings. */
export const getHiddenDailyInventoryColumns = (branch) => {
  if (Array.isArray(branch.dailyInventoryHiddenColumns)) {
    return branch.dailyInventoryHiddenColumns.filter((id) => DAILY_INVENTORY_COLUMNS.some((column) => column.id === id));
  }
  const legacyHidden = branch.hideDailyStockColumns === true;
  const openingHidden = typeof branch.hideOpeningStockColumn === 'boolean'
    ? branch.hideOpeningStockColumn : legacyHidden;
  const closingHidden = typeof branch.hideClosingStockColumn === 'boolean'
    ? branch.hideClosingStockColumn : legacyHidden;
  return [openingHidden && 'openingStockQnt', closingHidden && 'closeStock'].filter(Boolean);
};

export const getBranchStockVisibility = (branch) => {
  const hidden = getHiddenDailyInventoryColumns(branch);
  return hidden.includes('openingStockQnt') && hidden.includes('closeStock');
};

export const loadBranches = async () => {
  const snapshot = await getDocs(collection(db, 'branches'));
  return snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))
    .sort((left, right) => (left.name || '').localeCompare(right.name || '', 'ar'));
};

/** Create a branch login without replacing the administrator's current session. */
export const createBranch = async ({ name, loginName, password, city, order }) => {
  assertAdmin();
  const cleanName = name?.trim();
  const account = loginName?.trim().toLowerCase();
  const position = Number(order);
  if (!cleanName || cleanName.length > 100) throw new Error('أدخل اسم فرع لا يتجاوز 100 حرف.');
  if (!/^[a-z0-9_-]{3,40}$/.test(account) || account === 'admin') {
    throw new Error('اسم الدخول يجب أن يكون 3 إلى 40 حرفاً إنجليزياً أو رقماً أو _ أو -.');
  }
  if (typeof password !== 'string' || password.length < 6) throw new Error('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
  if (!['ryad', 'other'].includes(city)) throw new Error('اختر المدينة.');
  if (!Number.isInteger(position) || position < 1) throw new Error('الترتيب يجب أن يكون رقماً صحيحاً أكبر من صفر.');

  const secondaryApp = initializeApp(auth.app.options, `create-branch-${Date.now()}-${Math.random()}`);
  let user;
  try {
    const secondaryAuth = getAuth(secondaryApp);
    await setPersistence(secondaryAuth, inMemoryPersistence);
    const email = accountEmail(account);
    ({ user } = await createUserWithEmailAndPassword(secondaryAuth, email, password));
    const reference = doc(collection(db, 'branches'));
    try {
      await setDoc(reference, withActivityId({
        name: cleanName, loginName: account, accountEmail: email, authUid: user.uid, city, order: position,
        status: 'active', ban: null, createdAt: serverTimestamp(),
      }));
    } catch (error) {
      try { await deleteUser(user); }
      catch (rollbackError) {
        console.error('Unable to remove branch login after saving failed:', rollbackError);
        throw new Error('تم إنشاء حساب الدخول، لكن تعذر حفظ الفرع أو التراجع عن الحساب. تحقق من Firebase Authentication قبل المحاولة مجدداً.');
      }
      throw error;
    }
    return { id: reference.id, name: cleanName, loginName: account, city, order: position, status: 'active' };
  } finally {
    await deleteApp(secondaryApp);
  }
};

/** The callable checks references on the server and removes Auth and Firestore together. */
export const deleteEmptyBranch = async (branchId) => {
  assertAdmin();
  assertBranchId(branchId);
  const remove = httpsCallable(getFunctions(auth.app, 'asia-east1'), 'deleteEmptyBranch');
  return (await remove({ branchId, activityId: currentActivityId() })).data;
};

/**
 * Applies one shared hide/show choice to selected active branches.
 * 1. Validate the selected IDs against the loaded active branches.
 * 2. Update existing branch documents in batches below Firestore's limit.
 */
export const saveBranchStockVisibility = async (branches, selectedIds, columnChoices) => {
  // STEP 1: Only explicitly selected active branch IDs may be changed.
  assertAdmin();
  if (!Array.isArray(branches) || !Array.isArray(selectedIds) || !columnChoices ||
      Object.entries(columnChoices).some(([id, hidden]) => !DAILY_INVENTORY_COLUMNS.some((column) => column.id === id) || typeof hidden !== 'boolean')) {
    throw new Error('بيانات الفروع غير صحيحة. حدّث الصفحة.');
  }
  const activeIds = new Set(branches.filter((branch) => branch.status !== 'archived').map((branch) => branch.id));
  const ids = [...new Set(selectedIds)];
  if (!ids.length) throw new Error('حدد فرعًا واحدًا على الأقل.');
  ids.forEach((id) => {
    assertBranchId(id);
    if (!activeIds.has(id)) throw new Error('أحد الفروع المحددة لم يعد نشطًا. حدّث الصفحة.');
  });

  // STEP 2: Merge only changed columns with each branch's current preferences.
  for (let start = 0; start < ids.length; start += 450) {
    const batch = writeBatch(db);
    ids.slice(start, start + 450).forEach((id) => {
      const branch = branches.find((item) => item.id === id);
      const hidden = new Set(getHiddenDailyInventoryColumns(branch));
      Object.entries(columnChoices).forEach(([columnId, hide]) => {
        if (hide) hidden.add(columnId); else hidden.delete(columnId);
      });
      const openingHidden = hidden.has('openingStockQnt');
      const closingHidden = hidden.has('closeStock');
      batch.update(doc(db, 'branches', id), withActivityId({
        dailyInventoryHiddenColumns: [...hidden],
        hideOpeningStockColumn: openingHidden,
        hideClosingStockColumn: closingHidden,
        hideDailyStockColumns: openingHidden && closingHidden,
      }));
    });
    await batch.commit();
  }
  return ids.length;
};
