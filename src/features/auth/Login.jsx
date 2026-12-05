import { activityStorage } from '../../config/activityStorage.js';
import React, { useState, useEffect } from 'react';
import { browserLocalPersistence, browserSessionPersistence, setPersistence, signInWithEmailAndPassword } from "firebase/auth";
import { getDocs, collection, query, where } from "firebase/firestore";
import { useNavigate, useParams } from 'react-router-dom';
import { auth, db } from '../../config/firebase';
import { activityPaths } from '../../routes/activityPaths';

/**
 * Show the account form after checking for a restored Firebase session.
 * 1. Load account choices and check the existing session.
 * 2. Authenticate a selected account with the chosen persistence.
 * 3. Render the form only when sign-in is needed.
 */
const Login = () => {
    // STEP 1: Track the form and the initial session check.
    const [branches, setBranches] = useState([]);
    const [selectedBranch, setSelectedBranch] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [fetchingBranches, setFetchingBranches] = useState(true);
    const [checkingSession, setCheckingSession] = useState(true);
    const [rememberMe, setRememberMe] = useState(true);
    const navigate = useNavigate();
    const { activityId } = useParams();

    // STEP 2: Load account choices for a new sign-in.
    useEffect(() => {
        let active = true;
        setFetchingBranches(true);
        setSelectedBranch('');
        setError('');
        const fetchBranches = async () => {
            try {
                const branchesRef = collection(db, 'branches');
                const snapshots = await Promise.all([
                    getDocs(query(branchesRef, where('activityId', '==', activityId))),
                    getDocs(query(branchesRef, where('activityId', 'array-contains', activityId))),
                    getDocs(query(branchesRef, where('activityIds', 'array-contains', activityId))),
                ]);
                const matched = new Map(snapshots.flatMap(snapshot => snapshot.docs).map(doc => [doc.id, doc]));
                const branchList = [...matched.values()].filter(doc => doc.data().status !== 'archived').map(doc => ({
                    id: doc.id,
                    ...doc.data(), // Include all fields (city, etc.)
                    name: doc.data().name || doc.id, // Ensure name is set
                    displayName: doc.data().name || doc.id
                }));

                // Add Admin Option manually
                const adminOption = { id: 'admin', name: 'admin', displayName: 'الإدارة (Admin)' };

                // Combine: Admin first, then branches
                if (active) setBranches([adminOption, ...branchList]);

            } catch (err) {
                console.error("Error fetching branches:", err);
                if (active) setError("فشل في تحميل قائمة الفروع");
                // Even on error, show Admin option so admin can login
                if (active) setBranches([{ id: 'admin', name: 'admin', displayName: 'الإدارة (Admin)' }]);
            } finally {
                if (active) setFetchingBranches(false);
            }
        };

        fetchBranches();
        return () => { active = false; };
    }, [activityId]);

    // STEP 3: Send an existing session directly to its dashboard.
    useEffect(() => {
        let active = true;
        auth.authStateReady().then(() => {
            if (!active) return;
            const user = auth.currentUser;
            if (user) {
                navigate(user.email?.toLowerCase() === 'admin@saba321.com' ? activityPaths.dashboard : activityPaths.branch, { replace: true });
            } else {
                setCheckingSession(false);
            }
        }).catch(() => {
            if (active) setCheckingSession(false);
        });
        return () => { active = false; };
    }, [navigate]);

    /**
     * Sign in the selected account and open its dashboard.
     * 1. Reject missing account details.
     * 2. Set Firebase session persistence and authenticate.
     * 3. Cache branch details and navigate to the existing dashboard.
     * 4. Report failures and reset the loading state.
     */
    const handleLogin = async (e) => {
        e.preventDefault();
        if (loading || checkingSession || fetchingBranches) return;
        setLoading(true);
        setError('');

        // STEP 1: Require an account before attempting authentication.
        if (!branches.some(branch => (branch.loginName || branch.name) === selectedBranch)) {
            setError('الرجاء اختيار الفرع');
            setLoading(false);
            return;
        }

        const branchDetails = branches.find(b => (b.loginName || b.name) === selectedBranch);
        const email = branchDetails?.accountEmail || `${selectedBranch}@saba321.com`;

        try {
            // STEP 2: Choose whether this device keeps the Firebase session after closing the browser.
            await setPersistence(auth, rememberMe ? browserLocalPersistence : browserSessionPersistence);
            await signInWithEmailAndPassword(auth, email, password);

            // STEP 3: Keep the branch cache used by the existing dashboard, then navigate.
            if (branchDetails) {
                activityStorage.setItem('currentBranch', JSON.stringify(branchDetails));
            }

            if (selectedBranch.toLowerCase() === 'admin') {
                navigate(activityPaths.dashboard);
            } else {
                navigate(activityPaths.branch);
            }
        } catch (err) {
            // STEP 4: Keep the form available when authentication fails.
            console.error(err);
            setError('فشل تسجيل الدخول: تأكد من كلمة المرور');
        } finally {
            setLoading(false);
        }
    };

    // STEP 4: Avoid flashing the login form while Firebase restores a saved session.
    if (checkingSession) {
        return <div className="page-center">جاري التحقق من تسجيل الدخول...</div>;
    }

    return (
        <div className="page-center">
            <div className="card login-card" style={{ maxWidth: '400px', width: '100%', padding: '2.5rem' }}>
                <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
                    <div style={{
                        width: '64px',
                        height: '64px',
                        backgroundColor: 'hsl(var(--color-primary) / 0.1)',
                        color: 'hsl(var(--color-primary))',
                        borderRadius: '50%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        margin: '0 auto 1rem',
                        fontSize: '1.75rem'
                    }}>
                        🔐
                    </div>
                    <h2 style={{ color: 'hsl(var(--color-primary))', fontWeight: '800' }}>تسجيل الدخول</h2>
                    <p style={{ color: 'hsl(var(--color-text-muted))', fontSize: '0.9rem' }}>نظام سبأ لإدارة الفروع</p>
                </div>

                {error && (
                    <div style={{
                        color: '#b91c1c',
                        marginBottom: '1.5rem',
                        textAlign: 'center',
                        backgroundColor: '#fef2f2',
                        padding: '0.75rem',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid #fecaca',
                        fontSize: '0.9rem'
                    }}>
                        {error}
                    </div>
                )}

                <form onSubmit={handleLogin} autoComplete="on">
                    <div className="input-group">
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem', fontWeight: '500' }}>الجهة / الفرع</label>
                        {fetchingBranches ? (
                            <div className="input-field" style={{ color: 'hsl(var(--color-text-muted))', textAlign: 'center', backgroundColor: '#f8fafc' }}>
                                جاري التحميل...
                            </div>
                        ) : (
                            <div style={{ position: 'relative' }}>
                                <select
                                    className="input-field"
                                    id="username"
                                    name="username"
                                    autoComplete="username"
                                    value={selectedBranch}
                                    onChange={(e) => setSelectedBranch(e.target.value)}
                                    required
                                    style={{
                                        direction: 'rtl',
                                        appearance: 'none',
                                        backgroundImage: `url("data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20width%3D%22292.4%22%20height%3D%22292.4%22%3E%3Cpath%20fill%3D%22%23007CB2%22%20d%3D%22M287%2069.4a17.6%2017.6%200%200%200-13-5.4H18.4c-5%200-9.3%201.8-12.9%205.4A17.6%2017.6%200%200%200%200%2082.2c0%205%201.8%209.3%205.4%2012.9l128%20127.9c3.6%203.6%207.8%205.4%2012.8%205.4s9.2-1.8%2012.8-5.4L287%2095c3.5-3.5%205.4-7.8%205.4-12.8%200-5-1.9-9.2-5.5-12.8z%22%2F%3E%3C%2Fsvg%3E")`,
                                        backgroundRepeat: 'no-repeat',
                                        backgroundPosition: 'left 0.7rem top 50%',
                                        backgroundSize: '0.65rem auto',
                                        paddingLeft: '2rem'
                                    }}
                                >
                                    <option value="" disabled>-- اختر الحساب --</option>
                                    {branches.map((branch) => (
                                        <option key={branch.id} value={branch.loginName || branch.name}>
                                            {branch.displayName}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        )}
                    </div>

                    <div className="input-group">
                        <label style={{ display: 'block', marginBottom: '0.5rem', fontSize: '0.9rem', fontWeight: '500' }}>كلمة المرور</label>
                        <input
                            type="password"
                            className="input-field"
                            id="password"
                            name="password"
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            placeholder="••••••••"
                        />
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', cursor: 'pointer' }}>
                        <input
                            type="checkbox"
                            checked={rememberMe}
                            onChange={(e) => setRememberMe(e.target.checked)}
                            disabled={loading}
                        />
                        تذكر تسجيل الدخول على هذا الجهاز
                    </label>

                    <button
                        type="submit"
                        className="btn btn-primary"
                        style={{ width: '100%', marginTop: '1.5rem', padding: '0.875rem' }}
                        disabled={loading || fetchingBranches}
                    >
                        {loading ? 'جاري التحميل...' : 'تسجيل الدخول'}
                    </button>

                </form>
            </div>
        </div>
    );
};

export default Login;
