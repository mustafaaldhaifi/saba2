import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { activityStorage } from './activityStorage.js';

const entries = new Map();
globalThis.localStorage = {
    getItem: key => entries.has(key) ? entries.get(key) : null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
};

afterEach(() => {
    entries.clear();
    delete globalThis.window;
});

test('new entries use an activity-specific key with the original value', () => {
    activityStorage.setItem('products', '[]');
    const key = 'saba-613a3:products';
    assert.equal(entries.get(key), '[]');
    assert.equal(activityStorage.getItem('products'), '[]');
});

test('previously prefixed and wrapped entries migrate to the short key', () => {
    const key = 'saba-613a3:products';
    const previousKey = 'saba-react:activity:saba-613a3:products';
    entries.set(previousKey, JSON.stringify({ activityId: 'saba-613a3', value: '[1]' }));
    assert.equal(activityStorage.getItem('products'), '[1]');
    assert.equal(entries.get(key), '[1]');
    assert.equal(entries.has(previousKey), false);
    entries.delete(key);
    entries.set(previousKey, JSON.stringify({ activityId: 'another-activity', value: '[1]' }));
    assert.equal(activityStorage.getItem('products'), null);
    assert.equal(entries.has(key), false);
});

test('previously prefixed direct entries migrate without changing their value', () => {
    entries.set('saba-react:activity:saba-613a3:products', '[2]');
    assert.equal(activityStorage.getItem('products'), '[2]');
    assert.equal(entries.get('saba-613a3:products'), '[2]');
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

test('removing a key also clears older copies so they cannot return', () => {
    entries.set('products', '[1]');
    entries.set('saba-react:activity:saba-613a3:products', '[2]');
    activityStorage.removeItem('products');
    assert.equal(activityStorage.getItem('products'), null);
});

test('another activity uses its own key and cannot migrate unscoped data', () => {
    globalThis.window = { location: { pathname: '/ndiah-973c5/branch' } };
    entries.set('products', '[{"id":"legacy"}]');
    activityStorage.setItem('products', '[{"id":"new"}]');
    assert.equal(entries.get('ndiah-973c5:products'), '[{"id":"new"}]');
    activityStorage.removeItem('products');
    assert.equal(activityStorage.getItem('products'), null);
    assert.equal(entries.has('products'), true);
});
