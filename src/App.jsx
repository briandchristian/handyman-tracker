import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useEffect, useState } from 'react';
import Login from './components/Login';
import MarketingHome from './components/MarketingHome';
import RequestBid from './components/RequestBid';
import BuildBidWalkthrough from './components/BuildBidWalkthrough';
import Dashboard from './components/Dashboard';
import Customers from './components/Customers';
import CustomerDetail from './components/CustomerDetail';
import CustomerJobPage from './components/CustomerJobPage';
import JobDraftReturn from './components/JobDraftReturn';
import ProjectDetails from './components/ProjectDetails';
import UserManagement from './components/UserManagement';
import BidAlertSettings from './components/BidAlertSettings';
import BidTemplate from './components/BidTemplate';
import QuickPicks from './components/QuickPicks';
import Suppliers from './components/Suppliers';
import PurchaseOrders from './components/PurchaseOrders';
import Inventory from './components/Inventory';
import Accounting from './components/Accounting';
import SubcontractorJobs from './components/SubcontractorJobs';
import SubcontractorWorkOrderPage from './components/SubcontractorWorkOrderPage';
import MobileNav from './components/MobileNav';
import StaffNav from './components/StaffNav';
import CustomerMyInfo from './components/CustomerMyInfo';
import InstallationHistory from './components/InstallationHistory';
import ServiceArea from './components/ServiceArea';
import NotFound from './components/NotFound';
import PrivacyPolicy from './components/PrivacyPolicy';
import PublicFooter from './components/PublicFooter';
import ServiceDetail from './components/ServiceDetail';
import ScrollToTop from './components/ScrollToTop';
import { isPrivateAppPath, isPublicPath } from './constants/publicRoutes';
import { COMPANY_NAME } from './constants/companyContact';

function readStored(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function App() {
  const [token, setToken] = useState(readStored('token'));
  const location = useLocation();
  const userRole = readStored('userRole');
  const isCustomer = userRole === 'customer';
  const isStaff = userRole === 'staff';
  const showMobileNav = token && !isPublicPath(location.pathname) && !isCustomer;
  const showPublicFooter = isPublicPath(location.pathname) || !token;

  useEffect(() => {
    if (!isPrivateAppPath(location.pathname)) return undefined;
    document.title = `Staff | ${COMPANY_NAME}`;
    let robots = document.head.querySelector('meta[name="robots"]');
    if (!robots) {
      robots = document.createElement('meta');
      robots.setAttribute('name', 'robots');
      document.head.appendChild(robots);
    }
    robots.setAttribute('content', 'noindex, nofollow');
    document.head.querySelector('link[rel="canonical"]')?.remove();
    document.head.querySelector('meta[property="og:url"]')?.remove();
    return undefined;
  }, [location.pathname]);

  return (
    <div className="min-h-screen bg-slate-50">
      <ScrollToTop />
      {showMobileNav && (
        <>
          <StaffNav />
          <MobileNav />
          <JobDraftReturn />
        </>
      )}
      <Routes>
        <Route path="/" element={<MarketingHome />} />
        <Route path="/bid" element={<RequestBid />} />
        <Route path="/build-a-bid" element={<BuildBidWalkthrough />} />
        <Route path="/service-area" element={<ServiceArea />} />
        <Route path="/services/:slug" element={<ServiceDetail />} />
        <Route path="/login" element={<Login setToken={setToken} />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route
          path="/dashboard"
          element={
            token ? (
              isCustomer ? (
                <Navigate to="/customer" />
              ) : (
                <Dashboard />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/customer"
          element={
            token ? (
              isCustomer ? (
                <CustomerMyInfo />
              ) : (
                <Navigate to="/dashboard" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/customers"
          element={
            token ? (
              !isCustomer ? (
                <Customers />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/customers/:customerId/jobs/:jobId"
          element={
            token ? (
              !isCustomer ? (
                <CustomerJobPage />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/customers/:customerId"
          element={
            token ? (
              !isCustomer ? (
                <CustomerDetail />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/installation-history"
          element={
            token ? (
              !isCustomer ? (
                <InstallationHistory />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/projects/:customerId/:projectId"
          element={
            token ? (
              !isCustomer ? (
                <ProjectDetails />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/admin/users"
          element={
            token ? (
              !isCustomer && !isStaff ? (
                <UserManagement />
              ) : (
                <Navigate to={isStaff ? '/dashboard' : '/customer'} />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/admin/bid-alerts"
          element={
            token ? (
              !isCustomer && !isStaff ? (
                <BidAlertSettings />
              ) : (
                <Navigate to={isStaff ? '/dashboard' : '/customer'} />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/bid-template"
          element={
            token ? (
              !isCustomer ? (
                <BidTemplate />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/quick-picks"
          element={
            token ? (
              !isCustomer ? (
                <QuickPicks />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/suppliers"
          element={
            token ? (
              !isCustomer ? (
                <Suppliers />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/purchase-orders"
          element={
            token ? (
              !isCustomer ? (
                <PurchaseOrders />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/inventory"
          element={
            token ? (
              !isCustomer ? (
                <Inventory />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/accounting"
          element={
            token ? (
              !isCustomer ? (
                <Accounting />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/subcontractor"
          element={
            token ? (
              !isCustomer ? (
                <SubcontractorJobs />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/subcontractor/new"
          element={
            token ? (
              !isCustomer ? (
                <SubcontractorWorkOrderPage />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route
          path="/subcontractor/:workOrderId"
          element={
            token ? (
              !isCustomer ? (
                <SubcontractorWorkOrderPage />
              ) : (
                <Navigate to="/customer" />
              )
            ) : (
              <Navigate to="/login" />
            )
          }
        />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {showPublicFooter ? <PublicFooter /> : null}
    </div>
  );
}

export default App;
