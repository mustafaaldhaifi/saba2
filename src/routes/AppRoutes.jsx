import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Login from '../features/auth/Login';
import AdminDashboard from '../features/admin/AdminDashboard';
import BranchDashboard from '../features/branch/BranchDashboard';
import SurveysDashboard from '../features/surveys/SurveysDashboard';
import SurveyAdminRoute from '../features/surveys/SurveyAdminRoute';
import BranchesManager from '../features/admin/BranchesManager';
import { activityId, activityPaths } from './activityPaths';

const LegacyRedirect = ({ to }) => {
    const { search, hash } = useLocation();
    return <Navigate to={`${to}${search}${hash}`} replace />;
};

const AppRoutes = () => {
    return (
        <Router>
            <Routes>
                <Route path={activityPaths.login} element={<Login />} />
                <Route path={activityPaths.dashboard} element={<AdminDashboard />} />
                <Route path={`${activityPaths.dashboard}/surveys`} element={<SurveyAdminRoute><SurveysDashboard /></SurveyAdminRoute>} />
                <Route path={`${activityPaths.dashboard}/branches`} element={<SurveyAdminRoute><BranchesManager /></SurveyAdminRoute>} />
                <Route path={activityPaths.branch} element={<BranchDashboard />} />
                <Route path="/login" element={<LegacyRedirect to={activityPaths.login} />} />
                <Route path="/admin" element={<LegacyRedirect to={activityPaths.dashboard} />} />
                <Route path="/dashboard" element={<LegacyRedirect to={activityPaths.dashboard} />} />
                <Route path="/admin/surveys" element={<LegacyRedirect to={`${activityPaths.dashboard}/surveys`} />} />
                <Route path="/admin/branches" element={<LegacyRedirect to={`${activityPaths.dashboard}/branches`} />} />
                <Route path="/branch" element={<LegacyRedirect to={activityPaths.branch} />} />
                <Route path="/" element={<LegacyRedirect to={activityPaths.login} />} />
                <Route path={`/${activityId}`} element={<LegacyRedirect to={activityPaths.login} />} />
            </Routes>
        </Router>
    );
};

export default AppRoutes;
