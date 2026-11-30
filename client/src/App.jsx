import { Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ErrorBoundary } from './components/ErrorBoundary';
import ScrollToTop from './components/ScrollToTop';
import { AppSkeleton } from './components/Skeleton';
import { lazyRetry } from './utils/lazyRetry';

const Landing = lazyRetry(() => import('./pages/Landing'), 'Landing');
const Programs = lazyRetry(() => import('./pages/Programs'), 'Programs');
const Schedule = lazyRetry(() => import('./pages/Schedule'), 'Schedule');
const Trainers = lazyRetry(() => import('./pages/Trainers'), 'Trainers');
const Memberships = lazyRetry(() => import('./pages/Memberships'), 'Memberships');
const Facilities = lazyRetry(() => import('./pages/Facilities'), 'Facilities');
const Contact = lazyRetry(() => import('./pages/Contact'), 'Contact');
const Login = lazyRetry(() => import('./pages/Login'), 'Login');
const Dashboard = lazyRetry(() => import('./pages/Dashboard'), 'Dashboard');
const Register = lazyRetry(() => import('./pages/Register'), 'Register');
const AttendanceVerification = lazyRetry(() => import('./pages/AttendanceVerification'), 'AttendanceVerification');
const ApiDocs = lazyRetry(() => import('./pages/ApiDocs'), 'ApiDocs');

export default function App(){
  return <ErrorBoundary>
    <Suspense fallback={<AppSkeleton />}>
    <ScrollToTop />
    <Routes>
      {/* Member-Centric Public Routes */}
      <Route path="/" element={<Landing/>}/>
      <Route path="/programs" element={<Programs/>}/>
      <Route path="/schedule" element={<Schedule/>}/>
      <Route path="/trainers" element={<Trainers/>}/>
      <Route path="/memberships" element={<Memberships/>}/>
      <Route path="/facilities" element={<Facilities/>}/>
      <Route path="/contact" element={<Contact/>}/>

      {/* Aliases & Redirects */}
      <Route path="/pricing" element={<Navigate to="/memberships" replace/>}/>
      <Route path="/solutions" element={<Navigate to="/programs" replace/>}/>
      <Route path="/features" element={<Navigate to="/facilities" replace/>}/>
      <Route path="/resources" element={<Navigate to="/programs" replace/>}/>

      {/* Authentication & Registration */}
      <Route path="/login" element={<Login/>}/>
      <Route path="/register" element={<Register/>}/>
      <Route path="/api-docs" element={<ApiDocs/>}/>
      <Route path="/docs" element={<ApiDocs/>}/>

      {/* Internal & Member Dashboards */}
      <Route path="/kiosk" element={
        <ProtectedRoute allowedRoles={['kiosk', 'admin', 'reception']}>
          <AttendanceVerification standalone={true}/>
        </ProtectedRoute>
      }/>
      <Route path="/admin/*" element={
        <ProtectedRoute allowedRoles={['admin']}>
          <Dashboard role="admin"/>
        </ProtectedRoute>
      }/>
      <Route path="/reception/*" element={
        <ProtectedRoute allowedRoles={['reception']}>
          <Dashboard role="reception"/>
        </ProtectedRoute>
      }/>
      <Route path="/trainer/*" element={
        <ProtectedRoute allowedRoles={['trainer']}>
          <Dashboard role="trainer"/>
        </ProtectedRoute>
      }/>
      <Route path="/member/*" element={
        <ProtectedRoute allowedRoles={['member']}>
          <Dashboard role="member"/>
        </ProtectedRoute>
      }/>
      <Route path="*" element={<Navigate to="/" replace/>}/>
    </Routes>
  </Suspense>
  </ErrorBoundary>;
}
