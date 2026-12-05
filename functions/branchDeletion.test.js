const { test } = require('node:test');
const assert = require('node:assert/strict');
const { findBranchDependency } = require('./branchDeletion');

const fakeCollection = (id, records, reads) => ({
  id,
  where(field, operator, value) {
    return {
      limit() {
        return { get: async () => {
          reads.push([id, field]);
          return { empty: !records.some(record => operator === 'array-contains'
            ? record[field]?.includes(value) : record[field] === value) };
        } };
      },
    };
  },
  doc() { return { get: async () => ({ exists: false }) }; },
});

test('blocks deletion on the first matching branch record', async () => {
  const reads = [];
  const collections = [fakeCollection('orders', [{ branchId: 'one' }], reads),
    fakeCollection('reports', [], reads)];
  const db = { listCollections: async () => collections,
    collection: () => fakeCollection('banAttempts', [], reads) };
  const ref = { listCollections: async () => [] };
  assert.equal(await findBranchDependency(db, 'one', ref), 'orders');
  assert.deepEqual(reads, [['orders', 'branchId']]);
});

test('checks list references and returns null for an empty branch', async () => {
  const reads = [];
  const db = { listCollections: async () => [fakeCollection('surveys', [{ branchIds: ['one'] }], reads)],
    collection: () => fakeCollection('banAttempts', [], reads) };
  const ref = { listCollections: async () => [] };
  assert.equal(await findBranchDependency(db, 'one', ref), 'surveys');
  assert.equal(await findBranchDependency(db, 'two', ref), null);
});
