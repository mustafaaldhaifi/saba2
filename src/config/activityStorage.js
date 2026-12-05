import { activityId, currentActivityId } from './activity.js';

const keyFor = key => `${encodeURIComponent(currentActivityId())}:${key}`;
const previousKeyFor = key => `saba-react:activity:${encodeURIComponent(activityId)}:${key}`;

const directValue = raw => {
    try {
        const entry = JSON.parse(raw);
        if (entry && !Array.isArray(entry) && typeof entry === 'object' &&
            Object.keys(entry).length === 2 && 'activityId' in entry && typeof entry.value === 'string') {
            return entry.activityId === currentActivityId() ? entry.value : null;
        }
    } catch { /* Plain strings and existing JSON data are already in the expected format. */ }
    return raw;
};

export const activityStorage = {
    getItem(key) {
        const raw = localStorage.getItem(keyFor(key));
        if (raw === null && currentActivityId() === activityId) {
            const previous = localStorage.getItem(previousKeyFor(key));
            if (previous !== null) {
                const value = directValue(previous);
                if (value === null) return null;
                localStorage.setItem(keyFor(key), value);
                localStorage.removeItem(previousKeyFor(key));
                return value;
            }
        }
        if (raw === null && currentActivityId() === activityId && key !== 'pass') {
            const legacy = localStorage.getItem(key);
            if (legacy !== null) {
                try {
                    const data = JSON.parse(legacy);
                    if (data && !Array.isArray(data) && data.activityId && data.activityId !== activityId) return null;
                } catch { /* Plain strings and malformed old caches keep their original behavior. */ }
                localStorage.setItem(keyFor(key), legacy);
                localStorage.removeItem(key);
                return legacy;
            }
        }
        if (raw === null) return null;
        const value = directValue(raw);
        if (value !== null && value !== raw) localStorage.setItem(keyFor(key), value);
        return value;
    },
    setItem(key, value) {
        localStorage.setItem(keyFor(key), String(value));
    },
    removeItem(key) {
        localStorage.removeItem(keyFor(key));
        if (currentActivityId() === activityId) {
            localStorage.removeItem(previousKeyFor(key));
            if (key !== 'pass') localStorage.removeItem(key);
        }
    },
};
