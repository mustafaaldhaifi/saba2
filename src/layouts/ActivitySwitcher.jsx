import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, getDocs } from 'firebase/firestore';
import { auth, db } from '../config/firebase';
import { currentActivityId } from '../config/activity';

const ActivitySwitcher = () => {
    const [activities, setActivities] = useState([]);
    const [error, setError] = useState(false);
    const [isAdmin, setIsAdmin] = useState(false);
    const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
    const [activitiesUnlocked, setActivitiesUnlocked] = useState(false);
    const [password, setPassword] = useState('');
    const [passwordError, setPasswordError] = useState(false);
    const passwordInput = useRef(null);
    const currentId = currentActivityId();
    const currentActivity = activities.find(item => item.id === currentId);
    const currentActivityName = currentActivity ? `${currentActivity.name} (${currentActivity.id})` : currentId;

    useEffect(() => {
        if (passwordDialogOpen) passwordInput.current?.focus();
    }, [passwordDialogOpen]);

    useEffect(() => {
        let active = true;
        const unsubscribe = onAuthStateChanged(auth, async user => {
            const admin = user?.email?.toLowerCase() === 'admin@saba321.com';
            if (active) setIsAdmin(admin);
            if (!admin && active) setActivitiesUnlocked(false);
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
        if (activitiesUnlocked && id !== currentId && activities.some(activity => activity.id === id)) {
            window.location.assign(`/${encodeURIComponent(id)}/dashboard`);
        }
    };

    const openActivityDialog = () => {
        setPassword('');
        setPasswordError(false);
        setPasswordDialogOpen(true);
    };

    const cancelActivity = () => {
        setPasswordDialogOpen(false);
        setPassword('');
        setPasswordError(false);
    };

    const confirmActivity = event => {
        event.preventDefault();
        if (password !== '654321') {
            setPasswordError(true);
            return;
        }
        setActivitiesUnlocked(true);
        cancelActivity();
    };

    if (!isAdmin) return null;

    return (<>
        <label className="activity-switcher">
            <span className="activity-switcher-label">النشاط</span>
            {activitiesUnlocked ? <select aria-label="اختيار النشاط" value={currentId} onChange={switchActivity}>
                {!activities.some(item => item.id === currentId) && <option value={currentId}>{currentId}</option>}
                {activities.map(item => <option key={item.id} value={item.id}>{item.name} ({item.id})</option>)}
            </select> : <button className="activity-switcher-locked" type="button" disabled={!activities.length}
                aria-label="إظهار الأنشطة بعد إدخال كلمة المرور" onClick={openActivityDialog}>
                <span>{currentActivityName}</span><span aria-hidden="true">⌄</span>
            </button>}
            {error && <small role="alert">تعذر تحميل النشاطات</small>}
        </label>
        {passwordDialogOpen && createPortal(<div className="activity-password-backdrop" onMouseDown={event => {
            if (event.target === event.currentTarget) cancelActivity();
        }}>
            <div className="activity-password-dialog" role="dialog" aria-modal="true"
                aria-labelledby="activity-password-title" dir="rtl" onKeyDown={event => {
                    if (event.key === 'Escape') cancelActivity();
                }}>
                <h2 id="activity-password-title">إظهار الأنشطة</h2>
                <p>أدخل كلمة المرور لعرض قائمة الأنشطة.</p>
                <form onSubmit={confirmActivity}>
                    <input ref={passwordInput} type="password" aria-label="كلمة مرور تغيير النشاط"
                        autoComplete="off" required value={password} onChange={event => {
                            setPassword(event.target.value);
                            setPasswordError(false);
                        }} />
                    {passwordError && <small role="alert">كلمة المرور غير صحيحة</small>}
                    <div className="activity-password-actions">
                        <button type="button" onClick={cancelActivity}>إلغاء</button>
                        <button type="submit">تأكيد</button>
                    </div>
                </form>
            </div>
        </div>, document.body)}
    </>);
};

export default ActivitySwitcher;
