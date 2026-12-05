import React, { useEffect, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import { Navigate, Outlet, useParams } from 'react-router-dom';
import { db } from '../config/firebase';

export const NotFoundPage = ({ unavailable = false }) => (
    <main className="page-center" style={{ textAlign: 'center', padding: '2rem' }}>
        <div>
            <h1>{unavailable ? 'تعذر التحقق من النشاط' : 'الصفحة غير موجودة'}</h1>
            <p>{unavailable ? 'تحقق من الاتصال ثم أعد تحميل الصفحة.' : 'تأكد من رابط النشاط وحاول مرة أخرى.'}</p>
            <a href="/saba-613a3/login">العودة للرئيسية</a>
        </div>
    </main>
);

const ActivityGate = () => {
    const { activityId } = useParams();
    const [result, setResult] = useState({ id: null, status: 'loading' });

    useEffect(() => {
        if (!activityId || !/^[a-zA-Z0-9_-]+$/.test(activityId)) return;
        let active = true;
        getDocFromServer(doc(db, 'activities', activityId))
            .then(snapshot => {
                if (active) setResult({ id: activityId, status: snapshot.exists() ? 'found' : 'missing' });
            })
            .catch(error => {
                console.error('Unable to verify activity:', error);
                if (active) setResult({ id: activityId, status: 'unavailable' });
            });
        return () => { active = false; };
    }, [activityId]);

    if (!activityId || !/^[a-zA-Z0-9_-]+$/.test(activityId)) return <Navigate to="/404" replace />;
    if (result.id !== activityId || result.status === 'loading') return <div className="page-center">جاري التحقق من النشاط...</div>;
    if (result.status === 'missing') return <Navigate to="/404" replace />;
    if (result.status === 'unavailable') return <Navigate to="/activity-unavailable" replace />;
    return <Outlet />;
};

export default ActivityGate;
