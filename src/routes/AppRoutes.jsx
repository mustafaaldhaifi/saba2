import React from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import Login from '../features/auth/Login';
import AdminDashboard from '../features/admin/AdminDashboard';
import BranchDashboard from '../features/branch/BranchDashboard';
import SurveysDashboard from '../features/surveys/SurveysDashboard';
import SurveyAdminRoute from '../features/surveys/SurveyAdminRoute';
import BranchesManager from '../features/admin/BranchesManager';
import ActivityGate, { NotFoundPage } from './ActivityGate';

const AppRoutes = () => {
    return (
        <Router>
            <Routes>
                <Route path="/404" element={<NotFoundPage />} />
                <Route path="/activity-unavailable" element={<NotFoundPage unavailable />} />
                <Route path="/" element={<NotFoundPage />} />
                <Route path="/:activityId" element={<ActivityGate />}>
                    <Route index element={<NotFoundPage />} />
                    <Route path="login" element={<Login />} />
                    <Route path="dashboard" element={<AdminDashboard />} />
                    <Route path="dashboard/surveys" element={<SurveyAdminRoute><SurveysDashboard /></SurveyAdminRoute>} />
                    <Route path="dashboard/branches" element={<SurveyAdminRoute><BranchesManager /></SurveyAdminRoute>} />
                    <Route path="branch" element={<BranchDashboard />} />
                    <Route path="*" element={<NotFoundPage />} />
                </Route>
                <Route path="*" element={<NotFoundPage />} />
            </Routes>
        </Router>
    );
};

export default AppRoutes;
