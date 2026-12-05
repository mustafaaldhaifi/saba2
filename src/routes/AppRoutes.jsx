import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import Login from '../features/auth/Login';
import AdminDashboard from '../features/admin/AdminDashboard';
import BranchDashboard from '../features/branch/BranchDashboard';
import SurveysDashboard from '../features/surveys/SurveysDashboard';
import SurveyAdminRoute from '../features/surveys/SurveyAdminRoute';
import BranchesManager from '../features/admin/BranchesManager';
import { activityId } from './activityPaths';
import ActivityGate, { NotFoundPage } from './ActivityGate';

const LegacyRedirect = ({ to }) => {
    const { search, hash } = useLocation();
    return <Navigate to={`${to}${search}${hash}`} replace />;
};

const AppRoutes = () => {
    return (
        <Router>
            <Routes>
                <Route path="/404" element={<NotFoundPage />} />
                <Route path="/activity-unavailable" element={<NotFoundPage unavailable />} />
                <Route path="/login" element={<LegacyRedirect to={`/${activityId}/login`} />} />
                <Route path="/admin" element={<LegacyRedirect to={`/${activityId}/dashboard`} />} />
                <Route path="/dashboard" element={<LegacyRedirect to={`/${activityId}/dashboard`} />} />
                <Route path="/admin/surveys" element={<LegacyRedirect to={`/${activityId}/dashboard/surveys`} />} />
                <Route path="/admin/branches" element={<LegacyRedirect to={`/${activityId}/dashboard/branches`} />} />
                <Route path="/branch" element={<LegacyRedirect to={`/${activityId}/branch`} />} />
                <Route path="/" element={<LegacyRedirect to={`/${activityId}/login`} />} />
                <Route path="/:activityId" element={<ActivityGate />}>
                    <Route index element={<Navigate to="login" replace />} />
                    <Route path="login" element={<Login />} />
                    <Route path="dashboard" element={<AdminDashboard />} />
                    <Route path="dashboard/surveys" element={<SurveyAdminRoute><SurveysDashboard /></SurveyAdminRoute>} />
                    <Route path="dashboard/branches" element={<SurveyAdminRoute><BranchesManager /></SurveyAdminRoute>} />
                    <Route path="branch" element={<BranchDashboard />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
            </Routes>
        </Router>
    );
};

export default AppRoutes;
