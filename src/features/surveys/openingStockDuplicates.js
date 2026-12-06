import { withActivityId } from '../../config/activity.js';
import { auth, db } from '../../config/firebase';
import { collection, doc, getDoc, getDocs, query, runTransaction, serverTimestamp, where } from '../../config/scopedFirestore.js';

const TYPE_ID = '5';

const requireAdmin = (userId) => {
  if (auth.currentUser?.email?.toLowerCase() !== 'admin@saba321.com' ||
      !userId || userId !== auth.currentUser.uid) {
    throw new Error('تصحيح الأرصدة الافتتاحية متاح للمدير فقط.');
  }
};

const openingRecords = (branchId) => getDocs(query(
  collection(db, 'openingStock'), where('branchId', '==', branchId), where('typeId', '==', TYPE_ID)
));

export const getDuplicateOpeningStocks = async ({ branchId, userId }) => {
  requireAdmin(userId);
  if (!branchId) throw new Error('لم يتم تحديد الفرع.');
  const branch = await getDoc(doc(db, 'branches', branchId));
  if (!branch.exists()) throw new Error('تعذر العثور على الفرع.');
  const openings = await openingRecords(branchId);
  const byProduct = new Map();
  for (const item of openings.docs) {
    const productId = item.data().productId;
    if (!productId) continue;
    if (!byProduct.has(productId)) byProduct.set(productId, []);
    byProduct.get(productId).push(item);
  }
  const groups = await Promise.all([...byProduct].filter(([, records]) => records.length > 1)
    .map(async ([productId, records]) => {
      const product = await getDoc(doc(db, 'products', productId));
      return {
        productId, productName: product.data()?.name || productId,
        records: records.map((item) => ({
          id: item.id, openingStockQnt: item.data().openingStockQnt ?? null,
          createdAt: item.data().createdAt?.toMillis?.() ?? null,
          updatedAt: item.data().updatedAt?.toMillis?.() ?? null,
        })),
      };
    }));
  return { groups: groups.sort((left, right) => left.productName.localeCompare(right.productName, 'ar')) };
};

export const deleteDuplicateOpeningStock = async ({
  branchId, productId, documentId, keeperId, userId,
  expectedOpeningStock, expectedUpdatedAt, expectedKeeperOpeningStock, expectedKeeperUpdatedAt,
}) => {
  requireAdmin(userId);
  if (!branchId || !productId || !documentId || !keeperId || documentId === keeperId ||
      expectedOpeningStock === undefined || expectedUpdatedAt === undefined ||
      expectedKeeperOpeningStock === undefined || expectedKeeperUpdatedAt === undefined) {
    throw new Error('بيانات السجل المراد حذفه غير مكتملة.');
  }
  const branch = await getDoc(doc(db, 'branches', branchId));
  if (!branch.exists()) throw new Error('تعذر العثور على الفرع.');
  const openings = await openingRecords(branchId);
  const matching = openings.docs.filter((item) => item.data().productId === productId);
  if (matching.length < 2 || !matching.some((item) => item.id === documentId) ||
      !matching.some((item) => item.id === keeperId)) {
    throw new Error('تغيرت السجلات المكررة. أعد فتح القائمة وراجعها.');
  }
  const selectedRef = doc(db, 'openingStock', documentId);
  const keeperRef = doc(db, 'openingStock', keeperId);
  const auditRef = doc(collection(db, 'openingStockCorrections'));
  await runTransaction(db, async (transaction) => {
    const [selected, keeper] = await Promise.all([
      transaction.get(selectedRef), transaction.get(keeperRef),
    ]);
    const sameProduct = (snapshot) => snapshot.exists() && snapshot.data().branchId === branchId &&
      snapshot.data().typeId === TYPE_ID && snapshot.data().productId === productId;
    const unchanged = (snapshot, expectedStock, expectedTime) =>
      (snapshot.data()?.openingStockQnt ?? null) === expectedStock &&
      (snapshot.data()?.updatedAt?.toMillis?.() ?? null) === expectedTime;
    if (!sameProduct(selected) || !sameProduct(keeper) ||
        !unchanged(selected, expectedOpeningStock, expectedUpdatedAt) ||
        !unchanged(keeper, expectedKeeperOpeningStock, expectedKeeperUpdatedAt)) {
      throw new Error('تغير أحد الرصيدين بعد عرضهما. أعد فتح القائمة قبل الحذف.');
    }
    transaction.set(auditRef, withActivityId({
      action: 'delete_duplicate_opening_stock', branchId, productId, documentId,
      retainedDocumentId: keeperId, deletedRecord: selected.data(), editedBy: userId,
      editedAt: serverTimestamp(),
    }));
    transaction.delete(selectedRef);
  });
};
