import React, { useState, useEffect, Suspense, lazy } from 'react';
import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from './firebase';

import MainLayout from './layouts/MainLayout';
import { AlertProvider } from './context/AlertContext';
import { AuthPermissionsProvider } from './context/AuthPermissionsContext';
import ProtectedRoute from './components/ProtectedRoute';
import appIcon from './assets/app_icon_blue.png';
import { prefetchAllRoutesSilently } from './utils/routePrefetcher';
import { prewarmSchoolDataOffline } from './utils/dataPrewarmer';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Classes = lazy(() => import('./pages/Classes'));
const Teachers = lazy(() => import('./pages/Teachers'));
const Parents = lazy(() => import('./pages/Parents'));
const ClassDetails = lazy(() => import('./pages/ClassDetails'));
const Admission = lazy(() => import('./pages/Admission'));
const Login = lazy(() => import('./pages/Login'));
const Collections = lazy(() => import('./pages/Collections'));
const ClassCollection = lazy(() => import('./pages/ClassCollection'));
const Promotions = lazy(() => import('./pages/Promotions'));
const NewsFeed = lazy(() => import('./pages/NewsFeed'));
const Settings = lazy(() => import('./pages/Settings'));
const Users = lazy(() => import('./pages/Users'));
const Inbox = lazy(() => import('./pages/Inbox'));
const EditStudentProfile = lazy(() => import('./pages/EditStudentProfile'));
const LiveSurveillance = lazy(() => import('./pages/LiveSurveillance'));
const ExamPapersHub = lazy(() => import('./pages/ExamPapersHub'));
const Exams = lazy(() => import('./pages/Exams'));
const SmartExamImporter = lazy(() => import('./pages/SmartExamImporter'));
const SmartStudentImporter = lazy(() => import('./pages/SmartStudentImporter'));
const Store = lazy(() => import('./pages/Store'));
const Transport = lazy(() => import('./pages/Transport'));
const HRDocuments = lazy(() => import('./pages/HRDocuments'));
const SchoolLeaving = lazy(() => import('./pages/SchoolLeaving'));
const VerifySLC = lazy(() => import('./pages/VerifySLC'));
const StudentIdCards = lazy(() => import('./pages/StudentIdCards'));
const DateSheet = lazy(() => import('./pages/DateSheet'));
const VideoTutorials = lazy(() => import('./pages/VideoTutorials'));
const PageLoader = () => (
  <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh', width: '100%' }}>
    <div className="animate-spin" style={{ width: '40px', height: '40px', border: '3px solid #6366f1', borderTopColor: 'transparent', borderRadius: '50%' }} />
  </div>
);

function App() {
  const [user, setUser] = useState(() => {
    try {
      const manualSession = localStorage.getItem('manual_session');
      return manualSession ? JSON.parse(manualSession) : null;
    } catch (e) {
      console.error("Session parse error", e);
      localStorage.removeItem('manual_session');
      return null;
    }
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    console.log("App mounted");
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      console.log("Auth State Changed", currentUser);
      if (!currentUser) {
        // Check if there's a manual bypass session
        try {
          const manualSession = localStorage.getItem('manual_session');
          if (manualSession) {
            setUser(JSON.parse(manualSession));
          } else {
            setUser(null);
          }
        } catch (e) {
          console.error("Session check error", e);
          localStorage.removeItem('manual_session');
          setUser(null);
        }
      } else {
        setUser(currentUser);
      }
      setLoading(false);
    }, (error) => {
      console.error("Auth Error", error);
      alert("Auth Error: " + error.message);
      setLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // Silent Background Pre-caching for 1000% Offline Capability (Zero UI Overhead)
  useEffect(() => {
    if (user) {
      prefetchAllRoutesSilently();
      try {
        const manualSession = localStorage.getItem('manual_session');
        const sId = user?.schoolId || (manualSession ? JSON.parse(manualSession)?.schoolId : null);
        if (sId) {
          prewarmSchoolDataOffline(sId);
        }
      } catch (err) {
        console.warn('Background prewarm school id parse error:', err);
      }
    }
  }, [user]);

  if (loading) {
    return (
      <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f8fafc' }}>
        <div className="brand-icon animate-pulse" style={{ width: '80px', height: '80px', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: '22px', overflow: 'hidden', boxShadow: '0 10px 25px -5px rgba(37, 99, 235, 0.35)' }}>
          <img src={appIcon} alt="MAI SMS Logo" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
        </div>
      </div>
    );
  }

  return (
    <AlertProvider>
      <AuthPermissionsProvider>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={!user ? <Login /> : <Navigate to="/" />} />
            <Route path="/verify-slc" element={<VerifySLC />} />
            <Route path="/verify-slc/:certId" element={<VerifySLC />} />

            <Route path="/" element={user ? <MainLayout /> : <Navigate to="/login" />}>
              <Route index element={
                <ProtectedRoute requiredPermission="canViewDashboard" pageName="Dashboard">
                  <Dashboard />
                </ProtectedRoute>
              } />
              <Route path="admission" element={
                <ProtectedRoute requiredPermission="canManageAdmissions" pageName="New Admissions">
                  <Admission />
                </ProtectedRoute>
              } />
              <Route path="classes" element={
                <ProtectedRoute requiredPermission="canManageClasses" pageName="Classes">
                  <Classes />
                </ProtectedRoute>
              } />
              <Route path="classes/:classId" element={
                <ProtectedRoute requiredPermission="canManageClasses" pageName="Class Details">
                  <ClassDetails />
                </ProtectedRoute>
              } />
              <Route path="student/edit/:classId/:studentId" element={
                <ProtectedRoute requiredPermission="canManageClasses" pageName="Edit Student">
                  <EditStudentProfile />
                </ProtectedRoute>
              } />
              <Route path="teachers" element={
                <ProtectedRoute requiredPermission="canManageTeachers" pageName="Teachers & Staff">
                  <Teachers />
                </ProtectedRoute>
              } />
              <Route path="parents" element={
                <ProtectedRoute requiredPermission="canManageParents" pageName="Parents Directory">
                  <Parents />
                </ProtectedRoute>
              } />
              <Route path="collections" element={
                <ProtectedRoute requiredPermission="canManageCollections" requiredModule="feeCollections" pageName="Fee Collections">
                  <Collections />
                </ProtectedRoute>
              } />
              <Route path="collections/:classId" element={
                <ProtectedRoute requiredPermission="canManageCollections" requiredModule="feeCollections" pageName="Class Collection">
                  <ClassCollection />
                </ProtectedRoute>
              } />
              <Route path="store" element={
                <ProtectedRoute requiredPermission="canManageStore" requiredModule="store" pageName="Store & Inventory">
                  <Store />
                </ProtectedRoute>
              } />
              <Route path="transport" element={
                <ProtectedRoute requiredPermission="canManageTransport" requiredModule="transport" pageName="Transport & Fleet">
                  <Transport />
                </ProtectedRoute>
              } />
              <Route path="promotions" element={
                <ProtectedRoute requiredPermission="canManagePromotions" pageName="Promotions">
                  <Promotions />
                </ProtectedRoute>
              } />
              <Route path="school-leaving" element={
                <ProtectedRoute requiredPermission="canManageSLC" requiredModule="slc" pageName="School Leaving (SLC)">
                  <SchoolLeaving />
                </ProtectedRoute>
              } />
              <Route path="id-cards" element={
                <ProtectedRoute requiredPermission="canManageClasses" requiredModule="gatekeeperQr" pageName="Student ID Cards">
                  <StudentIdCards />
                </ProtectedRoute>
              } />
              <Route path="news-feed" element={
                <ProtectedRoute requiredPermission="canManageNewsFeed" requiredModule="newsFeed" pageName="News Feeds">
                  <NewsFeed />
                </ProtectedRoute>
              } />
              <Route path="inbox" element={
                <ProtectedRoute requiredPermission="canManageInbox" requiredModule="inbox" pageName="Inbox">
                  <Inbox />
                </ProtectedRoute>
              } />
              <Route path="settings" element={
                <ProtectedRoute requiredPermission="canManageSettings" pageName="Settings">
                  <Settings />
                </ProtectedRoute>
              } />
              <Route path="users" element={
                <ProtectedRoute requiredPermission="canManageUsers" requiredModule="subAdmins" pageName="User Administration">
                  <Users />
                </ProtectedRoute>
              } />
              <Route path="hr-documents" element={
                <ProtectedRoute requiredPermission="canManageHRDocs" requiredModule="hrDocs" pageName="HR Documents">
                  <HRDocuments />
                </ProtectedRoute>
              } />
              <Route path="surveillance" element={
                <ProtectedRoute requiredPermission="canManageSurveillance" requiredModule="surveillance" pageName="Live Surveillance">
                  <LiveSurveillance />
                </ProtectedRoute>
              } />
              <Route path="paper-generator" element={
                <ProtectedRoute requiredPermission="canManagePaperGenerator" requiredModule="paperGenerator" pageName="Exam Papers Hub">
                  <ExamPapersHub />
                </ProtectedRoute>
              } />
              <Route path="exam-papers" element={
                <ProtectedRoute requiredPermission="canManagePaperGenerator" requiredModule="paperGenerator" pageName="Exam Papers Hub">
                  <ExamPapersHub />
                </ProtectedRoute>
              } />
              <Route path="exams" element={
                <ProtectedRoute requiredPermission="canManageExams" requiredModule="exams" pageName="Exams">
                  <Exams />
                </ProtectedRoute>
              } />
              <Route path="date-sheet" element={
                <ProtectedRoute requiredPermission="canManageExams" requiredModule="exams" pageName="Exam Date Sheets">
                  <DateSheet />
                </ProtectedRoute>
              } />
              <Route path="exam-importer" element={
                <ProtectedRoute requiredPermission="canManageExams" requiredModule="smartImporters" pageName="Smart Exam Importer">
                  <SmartExamImporter />
                </ProtectedRoute>
              } />
              <Route path="student-importer" element={
                <ProtectedRoute requiredPermission="canManageAdmissions" requiredModule="smartImporters" pageName="Smart Student Importer">
                  <SmartStudentImporter />
                </ProtectedRoute>
              } />
              <Route path="tutorials" element={<VideoTutorials />} />
            </Route>
          </Routes>
        </Suspense>
      </AuthPermissionsProvider>
    </AlertProvider>
  );
}

export default App;
