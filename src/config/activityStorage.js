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
            return entry?.activityId === activityId && typeof entry.value === 'string'
                ? entry.value : null;
        } catch {
            return null;
        }
    },
    setItem(key, value) {
        localStorage.setItem(keyFor(key), JSON.stringify({ activityId, value: String(value) }));
    },
    removeItem(key) {
        localStorage.removeItem(keyFor(key));
    },
};
