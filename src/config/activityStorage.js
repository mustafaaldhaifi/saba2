import { activityId } from './activity.js';

const keyFor = key => `saba-react:activity:${encodeURIComponent(activityId)}:${key}`;

export const activityStorage = {
    getItem(key) {
        let raw = localStorage.getItem(keyFor(key));
        if (raw === null && key !== 'pass') {
            const legacy = localStorage.getItem(key);
            if (legacy !== null) {
                try {
                    const data = JSON.parse(legacy);
                    if (data && !Array.isArray(data) && data.activityId && data.activityId !== activityId) return null;
                } catch { /* Plain strings and malformed old caches keep their original behavior. */ }
                this.setItem(key, legacy);
                localStorage.removeItem(key);
                raw = localStorage.getItem(keyFor(key));
            }
        }
        if (raw === null) return null;
        try {
            const entry = JSON.parse(raw);
            // One-time conversion of values written by the previous storage format.
            if (entry && !Array.isArray(entry) && typeof entry === 'object' &&
                Object.keys(entry).length === 2 && 'activityId' in entry && typeof entry.value === 'string') {
                if (entry.activityId !== activityId) return null;
                localStorage.setItem(keyFor(key), entry.value);
                return entry.value;
            }
        } catch { /* Plain strings and existing JSON data are already in the expected format. */ }
        return raw;
    },
    setItem(key, value) {
        localStorage.setItem(keyFor(key), String(value));
    },
    removeItem(key) {
        localStorage.removeItem(keyFor(key));
    },
};
