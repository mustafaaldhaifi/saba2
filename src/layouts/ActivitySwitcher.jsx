import { useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, getDocs } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { currentActivityId } from '../config/activity';

const ActivitySwitcher = () => {
    const [activities, setActivities] = useState([]);
    const [error, setError] = useState(false);
    const [isAdmin, setIsAdmin] = useState(false);
    const currentId = currentActivityId();

    useEffect(() => {
        let active = true;
        const unsubscribe = onAuthStateChanged(auth, async user => {
            const admin = user?.email?.toLowerCase() === 'admin@saba321.com';
            if (active) setIsAdmin(admin);
            if (!admin) return;
            try {
                const snapshot = await getDocs(collection(db, 'activities'));
                if (active) setActivities(snapshot.docs.map(item => ({
                    id: item.id,
                    name: typeof item.data().name === 'string' && item.data().name.trim()
                        ? item.data().name : item.id,
                })).sort((a, b) => a.name.localeCompare(b.name, 'ar')));
            } catch (cause) {
                console.error('Unable to load activities:', cause);
                if (active) setError(true);
            }
        });
        return () => { active = false; unsubscribe(); };
    }, []);

    const switchActivity = event => {
        const id = event.target.value;
        if (id !== currentId && activities.some(activity => activity.id === id)) {
            window.location.assign(`/${encodeURIComponent(id)}/dashboard`);
        }
    };

    if (!isAdmin) return null;

    return (
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <span>النشاط</span>
            <select aria-label="تبديل النشاط" value={currentId} onChange={switchActivity}
                disabled={!activities.length} style={{ maxWidth: '180px', padding: '0.45rem', borderRadius: '6px' }}>
                {!activities.some(item => item.id === currentId) && <option value={currentId}>{currentId}</option>}
                {activities.map(item => <option key={item.id} value={item.id}>{item.name} ({item.id})</option>)}
            </select>
            {error && <small role="alert">تعذر تحميل النشاطات</small>}
        </label>
    );
};

export default ActivitySwitcher;
