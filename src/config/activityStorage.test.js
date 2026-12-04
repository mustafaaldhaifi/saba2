import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { activityStorage } from './activityStorage.js';

const entries = new Map();
globalThis.localStorage = {
    getItem: key => entries.has(key) ? entries.get(key) : null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
};

afterEach(() => entries.clear());

test('new entries have an activity-specific key and verified activityId', () => {
    activityStorage.setItem('products', '[]');
    const key = 'saba-react:activity:saba-613a3:products';
    assert.deepEqual(JSON.parse(entries.get(key)), { activityId: 'saba-613a3', value: '[]' });
    assert.equal(activityStorage.getItem('products'), '[]');
    entries.set(key, JSON.stringify({ activityId: 'another-activity', value: '[1]' }));
    assert.equal(activityStorage.getItem('products'), null);
});

test('old cache migrates only to the default activity', () => {
    entries.set('products', '[{"id":"old"}]');
    assert.equal(activityStorage.getItem('products'), '[{"id":"old"}]');
    assert.equal(entries.has('products'), false);
    assert.equal(activityStorage.getItem('products'), '[{"id":"old"}]');
});

test('an old entry assigned to another activity is not migrated', () => {
    entries.set('selectedBranch', JSON.stringify({ activityId: 'another-activity', id: 'x' }));
    assert.equal(activityStorage.getItem('selectedBranch'), null);
    assert.equal(entries.has('selectedBranch'), true);
});
