import { after, afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { initializeApp, deleteApp } from 'firebase/app';
import { collection, doc, getFirestore, query, where } from 'firebase/firestore';
import { assertActivityDocument, scopeActivityQuery } from './scopedFirestore.js';

const app = initializeApp({ apiKey: 'test', appId: 'test', projectId: 'activity-test' }, 'scope-test');
const db = getFirestore(app);

afterEach(() => { delete globalThis.window; });
after(async () => { await deleteApp(app); });

test('a collection query is restricted to the activity in the URL', () => {
    globalThis.window = { location: { pathname: '/ndiah-973c5/dashboard' } };
    const scoped = scopeActivityQuery(collection(db, 'products'));
    assert.equal(scoped._query.filters[0].field.canonicalString(), 'activityId');
    assert.equal(scoped._query.filters[0].value.stringValue, 'ndiah-973c5');
});

test('types remain shared across activities', () => {
    globalThis.window = { location: { pathname: '/ndiah-973c5/dashboard' } };
    const reference = query(collection(db, 'types'));
    assert.equal(scopeActivityQuery(reference), reference);
    const typeDoc = doc(db, 'types', 'one');
    const snapshot = { exists: () => true, ref: typeDoc, data: () => ({ name: 'shared' }) };
    assert.equal(assertActivityDocument(snapshot), snapshot);
});

test('single document reads reject a different activity', () => {
    globalThis.window = { location: { pathname: '/ndiah-973c5/branch' } };
    const reference = doc(db, 'products', 'one');
    const snapshot = data => ({ exists: () => true, ref: reference, data: () => data });
    assert.equal(assertActivityDocument(snapshot({ activityId: 'ndiah-973c5' })).data().activityId, 'ndiah-973c5');
    assert.throws(() => assertActivityDocument(snapshot({ activityId: 'saba-613a3' })));
});

test('branch documents may list multiple activities', () => {
    globalThis.window = { location: { pathname: '/ndiah-973c5/dashboard' } };
    const reference = doc(db, 'branches', 'one');
    const snapshot = { exists: () => true, ref: reference, data: () => ({ activityIds: ['ndiah-973c5'] }) };
    assert.equal(assertActivityDocument(snapshot), snapshot);
});

test('branch queries accept a scalar or a listed activity alongside other filters', () => {
    globalThis.window = { location: { pathname: '/ndiah-973c5/dashboard' } };
    const scoped = scopeActivityQuery(query(collection(db, 'branches'), where('city', '==', 'ryad')));
    assert.equal(scoped._query.filters.length, 2);
    assert.equal(scoped._query.filters[0].field.canonicalString(), 'city');
});

