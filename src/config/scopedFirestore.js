import {
    DocumentReference, Query, getDoc as readDoc, getDocFromServer as readDocFromServer,
    getDocs as readDocs, onSnapshot as watch, runTransaction as transact, or, query, where,
} from 'firebase/firestore';
import { currentActivityId } from './activity.js';

export * from 'firebase/firestore';

const includesActivity = (data, id) => data?.activityId === id ||
    (Array.isArray(data?.activityId) && data.activityId.includes(id)) ||
    (Array.isArray(data?.activityIds) && data.activityIds.includes(id));

export const scopeActivityQuery = reference => {
    if (!(reference instanceof Query)) return reference;
    const name = reference._query.path.lastSegment();
    if (name === 'activities' || name === 'types') return reference;
    const id = currentActivityId();
    return query(reference, name === 'branches'
        ? or(where('activityId', '==', id), where('activityId', 'array-contains', id),
            where('activityIds', 'array-contains', id))
        : where('activityId', '==', id));
};

export const assertActivityDocument = snapshot => {
    if (snapshot.exists() && !['activities', 'types'].includes(snapshot.ref.parent.id) &&
        !includesActivity(snapshot.data(), currentActivityId())) {
        throw new Error('This document does not belong to the current activity.');
    }
    return snapshot;
};

export const getDocs = reference => readDocs(scopeActivityQuery(reference));
export const getDoc = async reference => assertActivityDocument(await readDoc(reference));
export const getDocFromServer = async reference => assertActivityDocument(await readDocFromServer(reference));

export const runTransaction = (database, update, options) => transact(database, transaction => {
    const guarded = new Proxy(transaction, {
        get(target, property) {
            if (property === 'get') return async reference => assertActivityDocument(await target.get(reference));
            const value = Reflect.get(target, property, target);
            return typeof value === 'function' ? value.bind(target) : value;
        },
    });
    return update(guarded);
}, options);

export const onSnapshot = (reference, ...callbacks) => {
    if (reference instanceof DocumentReference) {
        const index = typeof callbacks[0] === 'function' ? 0 : 1;
        const next = callbacks[index];
        if (typeof next === 'function') callbacks[index] = snapshot => {
            try { next(assertActivityDocument(snapshot)); }
            catch (error) {
                if (typeof callbacks[index + 1] === 'function') callbacks[index + 1](error);
                else console.error(error);
            }
        };
    }
    return watch(scopeActivityQuery(reference), ...callbacks);
};
