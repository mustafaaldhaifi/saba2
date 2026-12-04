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

test('new entries use an activity-specific key with the original value', () => {
    activityStorage.setItem('products', '[]');
    const key = 'saba-react:activity:saba-613a3:products';
    assert.equal(entries.get(key), '[]');
    assert.equal(activityStorage.getItem('products'), '[]');
});

test('previously wrapped entries are converted to direct values', () => {
    const key = 'saba-react:activity:saba-613a3:products';
    entries.set(key, JSON.stringify({ activityId: 'saba-613a3', value: '[1]' }));
    assert.equal(activityStorage.getItem('products'), '[1]');
    assert.equal(entries.get(key), '[1]');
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
