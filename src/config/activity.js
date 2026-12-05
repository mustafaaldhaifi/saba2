export const activityId = 'saba-613a3';

export const currentActivityId = () => {
    if (typeof window === 'undefined') return activityId;
    const first = window.location.pathname.split('/').filter(Boolean)[0];
    return first && /^[a-zA-Z0-9_-]+$/.test(first) &&
        !['login', 'admin', 'dashboard', 'branch', '404', 'activity-unavailable'].includes(first)
        ? first : activityId;
};

export const withActivityId = data => ({ ...data, activityId: currentActivityId() });
