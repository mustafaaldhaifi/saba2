/** Check only after the administrator confirms. Stop at the first linked record. */
const findBranchDependency = async (database, branchId, branchReference) => {
  const nested = await branchReference.listCollections();
  for (const collection of nested) {
    if (!(await collection.limit(1).get()).empty) return collection.path;
  }

  const collections = await database.listCollections();
  for (const collection of collections) {
    if (!(await collection.where('branchId', '==', branchId).limit(1).get()).empty) return collection.id;
    if (!(await collection.where('branchIds', 'array-contains', branchId).limit(1).get()).empty) return collection.id;
  }
  // Older attempts use the branch ID as their document ID without a branchId field.
  if ((await database.collection('banAttempts').doc(branchId).get()).exists) return 'banAttempts';
  return null;
};

module.exports = { findBranchDependency };
