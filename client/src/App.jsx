import { Suspense, lazy } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { Area } from './components/investment/Tabs.jsx';
import { useAuth } from './context/AuthContext.jsx';
import Navbar from './components/Navbar.jsx';
import Footer from './components/Footer.jsx';
import ScrollToTop from './components/ScrollToTop.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import RequireApproved from './components/RequireApproved.jsx';
import { PageLoader } from './components/ui.jsx';

import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import RouteSeo from './seo/RouteSeo.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import Register from './pages/Register.jsx';

const RegisterOwner = lazy(() => import('./pages/RegisterOwner.jsx'));
const RegisterBuyer = lazy(() => import('./pages/RegisterBuyer.jsx'));

const RegisterAgent = lazy(() => import('./pages/RegisterAgent.jsx'));
const AgentVerification = lazy(() => import('./pages/dashboard/AgentVerification.jsx'));
const AdminAgentApplications = lazy(() => import('./pages/dashboard/admin/AdminAgentApplications.jsx'));
const AdminAgentDetail = lazy(() => import('./pages/dashboard/admin/AdminAgentDetail.jsx'));
const AdminAuditLog = lazy(() => import('./pages/dashboard/admin/AdminAuditLog.jsx'));

const RegisterBuilder = lazy(() => import('./pages/RegisterBuilder.jsx'));
const BuilderVerification = lazy(() => import('./pages/dashboard/BuilderVerification.jsx'));
const AdminBuilderApplications = lazy(() => import('./pages/dashboard/admin/AdminBuilderApplications.jsx'));
const AdminBuilderDetail = lazy(() => import('./pages/dashboard/admin/AdminBuilderDetail.jsx'));
const AdminProjectVerification = lazy(() => import('./pages/dashboard/admin/AdminProjectVerification.jsx'));

const RegisterService = lazy(() => import('./pages/RegisterService.jsx'));
const ServiceProviderVerification = lazy(() => import('./pages/dashboard/ServiceProviderVerification.jsx'));
const AdminServiceApplications = lazy(() => import('./pages/dashboard/admin/AdminServiceApplications.jsx'));
const AdminServiceProviderDetail = lazy(() => import('./pages/dashboard/admin/AdminServiceProviderDetail.jsx'));

const Properties = lazy(() => import('./pages/Properties.jsx'));
const PropertyDetail = lazy(() => import('./pages/PropertyDetail.jsx'));
const PropertyMicrosite = lazy(() => import('./microsite/PropertyMicrosite.jsx'));
const PublicMicrosite = lazy(() => import('./pages/PublicMicrosite.jsx'));
const Projects = lazy(() => import('./pages/Projects.jsx'));
const ProjectDetail = lazy(() => import('./pages/ProjectDetail.jsx'));
const People = lazy(() => import('./pages/People.jsx'));
const PublicProfile = lazy(() => import('./pages/PublicProfile.jsx'));
const Services = lazy(() => import('./pages/Services.jsx'));
const ServicesLanding = lazy(() => import('./pages/ServicesLanding.jsx'));
const ProfessionalDirectory = lazy(() => import('./pages/ProfessionalDirectory.jsx'));
const ProfessionalProfile = lazy(() => import('./pages/ProfessionalProfile.jsx'));
const HomeServices = lazy(() => import('./pages/HomeServices.jsx'));
const HomeBusiness = lazy(() => import('./pages/HomeBusiness.jsx'));
const ServiceCart = lazy(() => import('./pages/ServiceCart.jsx'));
const BookingList = lazy(() => import('./pages/dashboard/services/BookingList.jsx'));
const BookingDetail = lazy(() => import('./pages/dashboard/services/BookingDetail.jsx'));
const ProviderHub = lazy(() => import('./pages/dashboard/services/ProviderHub.jsx'));
const PortfolioEditor = lazy(() => import('./pages/dashboard/services/PortfolioEditor.jsx'));
const PortfolioProjects = lazy(() => import('./pages/dashboard/services/PortfolioProjects.jsx'));
const BusinessEditor = lazy(() => import('./pages/dashboard/services/BusinessEditor.jsx'));
const HomeServicesManager = lazy(() => import('./pages/dashboard/services/HomeServicesManager.jsx'));
const ProviderReviews = lazy(() => import('./pages/dashboard/services/ProviderReviews.jsx'));
const AdminServicesHub = lazy(() => import('./pages/dashboard/admin/AdminServicesHub.jsx'));
const AdminServiceDivisions = lazy(() => import('./pages/dashboard/admin/AdminServiceDivisions.jsx'));
const AdminServiceCategories = lazy(() => import('./pages/dashboard/admin/AdminServiceCategories.jsx'));
const ServiceDetail = lazy(() => import('./pages/ServiceDetail.jsx'));
const Jobs = lazy(() => import('./pages/Jobs.jsx'));
const JobDetail = lazy(() => import('./pages/JobDetail.jsx'));
const MyJobs = lazy(() => import('./pages/dashboard/jobs/MyJobs.jsx'));
const JobForm = lazy(() => import('./pages/dashboard/jobs/JobForm.jsx'));
const JobApplications = lazy(() => import('./pages/dashboard/jobs/JobApplications.jsx'));
const AdminJobs = lazy(() => import('./pages/dashboard/admin/AdminJobs.jsx'));
const AdminFaira = lazy(() => import('./pages/dashboard/admin/AdminFaira.jsx'));
const AdminFairaDetail = lazy(() => import('./pages/dashboard/admin/AdminFairaDetail.jsx'));
const FairaMembership = lazy(() => import('./pages/dashboard/FairaMembership.jsx'));
const JobUpdates = lazy(() => import('./pages/JobUpdates.jsx'));
const About = lazy(() => import('./pages/About.jsx'));
const Contact = lazy(() => import('./pages/Contact.jsx'));
const NotFound = lazy(() => import('./pages/NotFound.jsx'));
const CommunityRoutes = lazy(() => import('./community/CommunityRoutes.jsx'));
const InvestmentMarketplace = lazy(() => import('./pages/InvestmentMarketplace.jsx'));
const InvestmentDetail = lazy(() => import('./pages/InvestmentDetail.jsx'));
const ProviderInvestments = lazy(() => import('./pages/dashboard/investment/ProviderInvestments.jsx'));
const OpportunityForm = lazy(() => import('./pages/dashboard/investment/OpportunityForm.jsx'));
const EnquiryList = lazy(() => import('./pages/dashboard/investment/EnquiryList.jsx'));
const EnquiryDetail = lazy(() => import('./pages/dashboard/investment/EnquiryDetail.jsx'));
const AgreementList = lazy(() => import('./pages/dashboard/investment/AgreementList.jsx'));
const AgreementDetail = lazy(() => import('./pages/dashboard/investment/AgreementDetail.jsx'));
const InvestorUpdates = lazy(() => import('./components/investment/ProjectUpdates.jsx').then((m) => ({ default: m.UpdatesPage })));
const InvestorDashboard = lazy(() => import('./pages/dashboard/investment/InvestorDashboard.jsx'));
const ConsultantDashboard = lazy(() => import('./pages/dashboard/investment/ConsultantDashboard.jsx'));
const Investments = lazy(() => import('./pages/dashboard/investment/Investments.jsx'));
const AdminInvestments = lazy(() => import('./pages/dashboard/admin/AdminInvestments.jsx'));
const AdminCommunity = lazy(() => import('./pages/dashboard/admin/AdminCommunity.jsx'));

const DashboardLayout = lazy(() => import('./pages/dashboard/DashboardLayout.jsx'));
const Overview = lazy(() => import('./pages/dashboard/Overview.jsx'));
const MyProperties = lazy(() => import('./pages/dashboard/MyProperties.jsx'));
const PropertyStatus = lazy(() => import('./pages/dashboard/PropertyStatus.jsx'));
const BulkImport = lazy(() => import('./pages/dashboard/BulkImport.jsx'));
const ImportHistory = lazy(() => import('./pages/dashboard/ImportHistory.jsx'));
const PropertyUnits = lazy(() => import('./pages/dashboard/PropertyUnits.jsx'));
const AdminPropertyReview = lazy(() => import('./pages/dashboard/admin/AdminPropertyReview.jsx'));
const PropertyForm = lazy(() => import('./pages/dashboard/PropertyForm.jsx'));
const PropertyMappingPage = lazy(() => import('./plotmap/pages/PropertyMappingPage.jsx'));
const EmbeddedMap = lazy(() => import('./plotmap/pages/EmbeddedMap.jsx'));
const MyMicrosites = lazy(() => import('./pages/dashboard/MyMicrosites.jsx'));
const ChooseTemplate = lazy(() => import('./pages/dashboard/microsite/ChooseTemplate.jsx'));
const InvestmentMicrositeBuilder = lazy(() => import('./pages/dashboard/investment/InvestmentMicrositeBuilder.jsx'));
const MicrositeBuilder = lazy(() => import('./pages/dashboard/microsite/MicrositeBuilder.jsx'));
const MyProjects = lazy(() => import('./pages/dashboard/MyProjects.jsx'));
const ProjectForm = lazy(() => import('./pages/dashboard/ProjectForm.jsx'));
const MyServices = lazy(() => import('./pages/dashboard/MyServices.jsx'));
const ServiceForm = lazy(() => import('./pages/dashboard/ServiceForm.jsx'));
const Visits = lazy(() => import('./pages/dashboard/Visits.jsx'));
const Leads = lazy(() => import('./pages/dashboard/Leads.jsx'));
const Favorites = lazy(() => import('./pages/dashboard/Favorites.jsx'));
const Profile = lazy(() => import('./pages/dashboard/Profile.jsx'));
const MyEnquiries = lazy(() => import('./pages/MyEnquiries.jsx'));

const AdminOverview = lazy(() => import('./pages/dashboard/admin/AdminOverview.jsx'));
const AdminEmployees = lazy(() => import('./pages/dashboard/admin/AdminEmployees.jsx'));
const AdminTelecallingTeam = lazy(() => import('./pages/dashboard/admin/AdminTelecallingTeam.jsx'));
const AdminTelecallingDashboard = lazy(() => import('./pages/dashboard/admin/AdminTelecallingDashboard.jsx'));
const AdminTelecallingEmployee = lazy(() => import('./pages/dashboard/admin/AdminTelecallingEmployee.jsx'));
const TelecallingMyPerformance = lazy(() => import('./pages/dashboard/telecalling/MyPerformance.jsx'));
const AdminTelecallingQueue = lazy(() => import('./pages/dashboard/admin/AdminTelecallingQueue.jsx'));
const AdminManagedListings = lazy(() => import('./pages/dashboard/admin/AdminManagedListings.jsx'));
const TelecallingMyLeads = lazy(() => import('./pages/dashboard/telecalling/MyLeads.jsx'));
const TelecallingLeadDetail = lazy(() => import('./pages/dashboard/telecalling/LeadDetail.jsx'));
const TelecallingFollowUps = lazy(() => import('./pages/dashboard/telecalling/FollowUps.jsx'));
const TelecallingCalls = lazy(() => import('./pages/dashboard/telecalling/Calls.jsx'));
const TelecallingWorkspace = lazy(() => import('./pages/dashboard/TelecallingWorkspace.jsx'));
const AdminUsers = lazy(() => import('./pages/dashboard/admin/AdminUsers.jsx'));
const AdminUserDetail = lazy(() => import('./pages/dashboard/admin/AdminUserDetail.jsx'));
const AdminProperties = lazy(() => import('./pages/dashboard/admin/AdminProperties.jsx'));
const AdminProjects = lazy(() => import('./pages/dashboard/admin/AdminProjects.jsx'));
const BankAuctions = lazy(() => import('./pages/BankAuctions.jsx'));
const BankAuctionDetail = lazy(() => import('./auction-site/AuctionSite.jsx'));
const MyBankAuctions = lazy(() => import('./pages/dashboard/BankAuctions.jsx'));
const BankAuctionView = lazy(() => import('./pages/dashboard/BankAuctionView.jsx'));
const BankAuctionForm = lazy(() => import('./pages/dashboard/BankAuctionForm.jsx'));
const BankAuctionImport = lazy(() => import('./pages/dashboard/BankAuctionImport.jsx'));
const VideoStudio = lazy(() => import('./pages/dashboard/video/VideoStudio.jsx'));
const NewVideo = lazy(() => import('./pages/dashboard/video/NewVideo.jsx'));
const VideoProject = lazy(() => import('./pages/dashboard/video/VideoProject.jsx'));
const BankAuctionImports = lazy(() => import('./pages/dashboard/BankAuctionImports.jsx'));
const AdminBankAuctionImports = lazy(() => import('./pages/dashboard/admin/AdminBankAuctionImports.jsx'));
const AdminBankAuctions = lazy(() => import('./pages/dashboard/admin/AdminBankAuctions.jsx'));
const AdminBankAuctionDetail = lazy(() => import('./pages/dashboard/admin/AdminBankAuctionDetail.jsx'));
const AdminVideoStudio = lazy(() => import('./pages/dashboard/admin/AdminVideoStudio.jsx'));
const AdminSubscriptions = lazy(() => import('./pages/dashboard/admin/AdminSubscriptions.jsx'));
const AdminHomePage = lazy(() => import('./pages/dashboard/admin/AdminHomePage.jsx'));
const AdminServices = lazy(() => import('./pages/dashboard/admin/AdminServices.jsx'));
const AdminLeads = lazy(() => import('./pages/dashboard/admin/AdminLeads.jsx'));
const AdminMicrosites = lazy(() => import('./pages/dashboard/admin/AdminMicrosites.jsx'));

// Staff Portal — its own sign-in and shell; the review pages inside are the
// same ones the admin dashboard uses.
const StaffLogin = lazy(() => import('./staff/StaffLogin.jsx'));
const StaffLayout = lazy(() => import('./staff/StaffLayout.jsx'));
const StaffDashboard = lazy(() => import('./staff/StaffDashboard.jsx'));
const StaffProfile = lazy(() => import('./staff/StaffProfile.jsx'));

// Rental management (PG, hostel, apartment, co-living) has its own workspace.
const RentalLayout = lazy(() => import('./rentals/RentalLayout.jsx'));
const RentalHome = lazy(() => import('./rentals/RentalHome.jsx'));
const RentalProperties = lazy(() => import('./rentals/RentalProperties.jsx'));
const RentalPropertyForm = lazy(() => import('./rentals/RentalPropertyForm.jsx'));
const RentalPropertyDetail = lazy(() => import('./rentals/RentalPropertyDetail.jsx'));
const RentalTeam = lazy(() => import('./rentals/RentalTeam.jsx'));
const RentalSettings = lazy(() => import('./rentals/RentalAdmin.jsx').then((m) => ({ default: m.RentalSettings })));
const RentalPlatform = lazy(() => import('./rentals/RentalAdmin.jsx').then((m) => ({ default: m.RentalPlatform })));
const RentalLeads = lazy(() => import('./rentals/Leads.jsx'));
const RentalLeadDetail = lazy(() => import('./rentals/LeadDetail.jsx'));
const RentalTenants = lazy(() => import('./rentals/Tenants.jsx'));
const RentalTenantDetail = lazy(() => import('./rentals/TenantDetail.jsx'));
const RentalBookings = lazy(() => import('./rentals/Bookings.jsx'));

/** Buyers have no dashboard of their own. They are let into the shell only for the investment pages, their service bookings and their account. */
function InvArea() { return <Area><Outlet /></Area>; }

function BuyerFence({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const ok = ['/dashboard/investments', '/dashboard/investor', '/dashboard/profile', '/dashboard/my-bookings'].some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (user?.role === 'buyer' && !ok) return <Navigate to="/dashboard/investments" replace />;
  return children;
}

export default function App() {
  // The dashboard is its own app shell (fixed sidebar + topbar) — the
  // marketing site's navbar/footer would just stack a second header above it.
  const pathname = useLocation().pathname;
  const isDashboard = pathname.startsWith('/dashboard') || pathname === '/rentals' || pathname.startsWith('/rentals/') || pathname === '/staff' || pathname.startsWith('/staff/');
  // The microsite is a full-bleed experience with its own sticky nav — the
  // marketing site's Navbar/Footer would double up on chrome.
  // …and so is an embedded map, which runs inside another website's iframe.
  // A service's page is its provider's own microsite, with its own header and footer.
  // sign-in and registration pages are a focused screen: the header stays, the site footer does not
  const isAuthPage = pathname === '/login' || pathname === '/register' || pathname.startsWith('/register/')
    || pathname === '/forgot-password' || pathname === '/reset-password';
  const isMicrosite = pathname === '/property-microsite' || pathname.startsWith('/site/') || pathname.startsWith('/embed/')
    || pathname.startsWith('/service/') || /^\/bank-auction-properties\/[^/]+/.test(pathname);

  return (
    <>
      <ScrollToTop />
      <RouteSeo />
      {!isDashboard && !isMicrosite && <Navbar />}
      <main>
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/login" element={<Login />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/register" element={<Register />} />
            <Route path="/register/owner" element={<RegisterOwner />} />
            <Route path="/register/buyer" element={<RegisterBuyer />} />
            <Route path="/register/agent" element={<RegisterAgent />} />
            <Route path="/register/builder" element={<RegisterBuilder />} />
            <Route path="/register/service" element={<RegisterService />} />

            <Route path="/properties" element={<Properties />} />
            <Route path="/property/:idOrSlug" element={<PropertyDetail />} />
            {/* Cinematic microsite concept — currently static demo data
                (see src/microsite/data/property.js), not wired to a real
                listing yet. Kept as its own route so it doesn't collide
                with the real, data-driven property detail page above. */}
            <Route path="/property-microsite" element={<PropertyMicrosite />} />
            <Route path="/site/:slug" element={<PublicMicrosite />} />
            <Route path="/embed/map/:propertyId" element={<EmbeddedMap />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/project/:idOrSlug" element={<ProjectDetail />} />

            <Route path="/agents" element={<People role="agent" />} />
            <Route path="/builders" element={<People role="builder" />} />
            <Route path="/profile/:id" element={<PublicProfile />} />

            <Route path="/bank-auction-properties" element={<BankAuctions />} />
            <Route path="/bank-auction-properties/:slug" element={<BankAuctionDetail />} />

            <Route path="/services" element={<ServicesLanding />} />
            <Route path="/services/listings" element={<Services />} />
            <Route path="/services/professionals" element={<ProfessionalDirectory />} />
            <Route path="/services/home" element={<HomeServices />} />
            <Route path="/services/home/:slug" element={<HomeBusiness />} />
            <Route path="/services/cart" element={<ProtectedRoute><ServiceCart /></ProtectedRoute>} />
            <Route path="/professionals/:slug" element={<ProfessionalProfile />} />
            <Route path="/service/:idOrSlug" element={<ServiceDetail />} />

            <Route path="/investments" element={<InvestmentMarketplace />} />
            <Route path="/investments/:idOrSlug" element={<InvestmentDetail />} />
            <Route path="/jobs" element={<Jobs />} />
            <Route path="/jobs/:slug" element={<JobDetail />} />

            <Route path="/about" element={<About />} />
            <Route path="/contact" element={<Contact />} />

            {/* anyone may read the posts; the pages inside decide what needs a verified account */}
            <Route path="/community/*" element={<CommunityRoutes />} />

            {/* Buyer has no dashboard shell — lightweight standalone pages
                under the normal site chrome instead (see Navbar's account
                dropdown, which points buyers here rather than /dashboard/*). */}
            <Route path="/account/shortlist" element={
              <ProtectedRoute><div className="container section"><h1 className="sr-only">User account</h1><Favorites /></div></ProtectedRoute>} />
            <Route path="/account/settings" element={
              <ProtectedRoute><div className="container section"><h1 className="sr-only">User account</h1><Profile /></div></ProtectedRoute>} />
            <Route path="/account/visits" element={
              <ProtectedRoute><div className="container section"><h1 className="sr-only">User account</h1><Visits /></div></ProtectedRoute>} />
            <Route path="/account/job-updates" element={
              <ProtectedRoute roles={['buyer']} redirectTo="/"><h1 className="sr-only">User account</h1><JobUpdates /></ProtectedRoute>} />
            <Route path="/account/enquiries" element={
              <ProtectedRoute><h1 className="sr-only">User account</h1><MyEnquiries /></ProtectedRoute>} />

            {/* The plot / flat mapping editor is a full-screen tool, so it sits
                beside the dashboard shell rather than inside it. */}
            <Route path="/dashboard/property/:id/mapping" element={
              <ProtectedRoute roles={['owner', 'agent', 'builder', 'admin', 'employee']} redirectTo="/">
                <RequireApproved><PropertyMappingPage /></RequireApproved>
              </ProtectedRoute>} />

            <Route
              path="/dashboard"
              element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service', 'admin', 'employee', 'telecaller', 'buyer']} redirectTo="/">
                  <BuyerFence><DashboardLayout /></BuyerFence>
                </ProtectedRoute>
              }
            >
              <Route index element={<Overview />} />
              <Route path="properties" element={<MyProperties />} />
              <Route path="property/new" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'admin', 'employee', 'telecaller']}><RequireApproved><PropertyForm /></RequireApproved></ProtectedRoute>} />
              <Route path="property/import" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'admin']}><RequireApproved><BulkImport /></RequireApproved></ProtectedRoute>} />
              <Route path="property/imports" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'admin']}><RequireApproved><ImportHistory /></RequireApproved></ProtectedRoute>} />
              <Route path="property/:id/units" element={<PropertyUnits />} />
              <Route path="property/:id/edit" element={<RequireApproved><PropertyForm /></RequireApproved>} />
              <Route path="property/:id/status" element={<PropertyStatus />} />
              <Route path="microsites" element={<MyMicrosites />} />
              <Route path="microsites/new" element={<RequireApproved><ChooseTemplate /></RequireApproved>} />
              <Route path="microsites/:id/build" element={<RequireApproved><MicrositeBuilder /></RequireApproved>} />
              <Route path="projects" element={
                <ProtectedRoute roles={['builder', 'admin']}><MyProjects /></ProtectedRoute>} />
              <Route path="project/new" element={
                <ProtectedRoute roles={['builder', 'admin']}><RequireApproved><ProjectForm /></RequireApproved></ProtectedRoute>} />
              <Route path="project/:id/edit" element={
                <ProtectedRoute roles={['builder', 'admin']}><RequireApproved><ProjectForm /></RequireApproved></ProtectedRoute>} />
              <Route path="services" element={
                <ProtectedRoute roles={['service', 'admin']}><MyServices /></ProtectedRoute>} />
              <Route path="service/new" element={
                <ProtectedRoute roles={['service', 'admin']}><RequireApproved><ServiceForm /></RequireApproved></ProtectedRoute>} />
              <Route path="service/:id/edit" element={
                <ProtectedRoute roles={['service', 'admin']}><RequireApproved><ServiceForm /></RequireApproved></ProtectedRoute>} />
              <Route path="jobs" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service', 'admin']}><MyJobs /></ProtectedRoute>} />
              <Route path="jobs/new" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service', 'admin']}><RequireApproved><JobForm /></RequireApproved></ProtectedRoute>} />
              <Route path="jobs/applications" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service', 'admin']}><JobApplications /></ProtectedRoute>} />
              <Route path="jobs/:id/edit" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service', 'admin']}><RequireApproved><JobForm /></RequireApproved></ProtectedRoute>} />
              <Route path="jobs/:id/applications" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service', 'admin']}><JobApplications /></ProtectedRoute>} />
              <Route element={<InvArea />}>
              <Route path="investments" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><Investments /></ProtectedRoute>} />
              <Route path="investor" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><InvestorDashboard /></ProtectedRoute>} />
              <Route path="investment-consultant" element={
                <ProtectedRoute roles={['agent']}><ConsultantDashboard /></ProtectedRoute>} />
              <Route path="investment-consultant/referrals" element={
                <ProtectedRoute roles={['agent']}><ConsultantDashboard /></ProtectedRoute>} />
              <Route path="investment-consultant/opportunities" element={<Navigate to="/investments" replace />} />
              <Route path="investor/enquiries" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><EnquiryList side="investor" /></ProtectedRoute>} />
              <Route path="investor/enquiries/:id" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><EnquiryDetail side="investor" /></ProtectedRoute>} />
              <Route path="provider/investments/enquiries" element={
                <ProtectedRoute roles={['owner', 'builder']}><EnquiryList side="provider" /></ProtectedRoute>} />
              <Route path="provider/investments/enquiries/:id" element={
                <ProtectedRoute roles={['owner', 'builder']}><EnquiryDetail side="provider" /></ProtectedRoute>} />
              <Route path="investor/updates/:oppId" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><InvestorUpdates /></ProtectedRoute>} />
              <Route path="investor/agreements" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><AgreementList side="investor" /></ProtectedRoute>} />
              <Route path="investor/agreements/:id" element={
                <ProtectedRoute roles={['owner', 'buyer', 'agent', 'builder', 'service']}><AgreementDetail side="investor" /></ProtectedRoute>} />
              <Route path="provider/investments/agreements" element={
                <ProtectedRoute roles={['owner', 'builder']}><AgreementList side="provider" /></ProtectedRoute>} />
              <Route path="provider/investments/agreements/:id" element={
                <ProtectedRoute roles={['owner', 'builder']}><AgreementDetail side="provider" /></ProtectedRoute>} />
              <Route path="provider/investments" element={
                <ProtectedRoute roles={['owner', 'builder']}><ProviderInvestments /></ProtectedRoute>} />
              <Route path="provider/investments/create" element={
                <ProtectedRoute roles={['owner', 'builder']}><OpportunityForm /></ProtectedRoute>} />
              <Route path="provider/investments/:id/microsite" element={
                <ProtectedRoute roles={['owner', 'builder']}><InvestmentMicrositeBuilder /></ProtectedRoute>} />
              <Route path="provider/investments/:id" element={
                <ProtectedRoute roles={['owner', 'builder']}><OpportunityForm /></ProtectedRoute>} />
              <Route path="admin/investments" element={
                <ProtectedRoute roles={['admin']}><AdminInvestments /></ProtectedRoute>} />
              </Route>
              <Route path="admin/community" element={
                <ProtectedRoute roles={['admin']}><AdminCommunity /></ProtectedRoute>} />
              <Route path="admin/jobs" element={
                <ProtectedRoute roles={['admin']}><AdminJobs /></ProtectedRoute>} />
              <Route path="admin/faira" element={
                <ProtectedRoute roles={['admin']}><AdminFaira /></ProtectedRoute>} />
              <Route path="admin/faira/:userId" element={
                <ProtectedRoute roles={['admin']}><AdminFairaDetail /></ProtectedRoute>} />
              <Route path="faira" element={
                <ProtectedRoute roles={['agent', 'builder']}><FairaMembership /></ProtectedRoute>} />
              <Route path="leads" element={<Leads />} />
              <Route path="visits" element={<Visits />} />
              <Route path="favorites" element={<Favorites />} />
              <Route path="profile" element={<Profile />} />
              <Route path="agent/verification" element={
                <ProtectedRoute roles={['agent']}><AgentVerification /></ProtectedRoute>} />
              <Route path="builder/verification" element={
                <ProtectedRoute roles={['builder']}><BuilderVerification /></ProtectedRoute>} />
              <Route path="service/verification" element={
                <ProtectedRoute roles={['service']}><ServiceProviderVerification /></ProtectedRoute>} />

              <Route path="admin" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminOverview /></ProtectedRoute>} />
              <Route path="telecalling" element={
                <ProtectedRoute roles={['telecaller']}><TelecallingWorkspace /></ProtectedRoute>} />
              <Route path="telecalling/leads" element={
                <ProtectedRoute roles={['telecaller']}><TelecallingMyLeads /></ProtectedRoute>} />
              <Route path="telecalling/leads/:leadId" element={
                <ProtectedRoute roles={['telecaller']}><TelecallingLeadDetail /></ProtectedRoute>} />
              <Route path="telecalling/followups" element={
                <ProtectedRoute roles={['telecaller']}><TelecallingFollowUps /></ProtectedRoute>} />
              <Route path="telecalling/calls" element={
                <ProtectedRoute roles={['telecaller']}><TelecallingCalls /></ProtectedRoute>} />
              <Route path="telecalling/performance" element={
                <ProtectedRoute roles={['telecaller']}><TelecallingMyPerformance /></ProtectedRoute>} />
              <Route path="admin/telecalling" element={
                <ProtectedRoute roles={['admin']}><AdminTelecallingDashboard /></ProtectedRoute>} />
              <Route path="admin/telecalling/employees/:employeeId" element={
                <ProtectedRoute roles={['admin']}><AdminTelecallingEmployee /></ProtectedRoute>} />
              <Route path="admin/telecalling/team" element={
                <ProtectedRoute roles={['admin']}><AdminTelecallingTeam /></ProtectedRoute>} />
              <Route path="admin/telecalling/leads" element={
                <ProtectedRoute roles={['admin']}><AdminTelecallingQueue /></ProtectedRoute>} />
              <Route path="admin/telecalling/listings" element={
                <ProtectedRoute roles={['admin']}><AdminManagedListings /></ProtectedRoute>} />
              <Route path="admin/employees" element={
                <ProtectedRoute roles={['admin']}><AdminEmployees /></ProtectedRoute>} />
              <Route path="admin/users" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminUsers /></ProtectedRoute>} />
              <Route path="admin/users/:id" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminUserDetail /></ProtectedRoute>} />
              <Route path="admin/properties" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminProperties /></ProtectedRoute>} />
              <Route path="admin/properties/:id" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminPropertyReview /></ProtectedRoute>} />
              <Route path="bank-auctions" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><MyBankAuctions /></ProtectedRoute>} />
              <Route path="bank-auctions/:id" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><BankAuctionView /></ProtectedRoute>} />
              <Route path="bank-auction/new" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><RequireApproved><BankAuctionForm /></RequireApproved></ProtectedRoute>} />
              <Route path="bank-auction/:id/edit" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><RequireApproved><BankAuctionForm /></RequireApproved></ProtectedRoute>} />
              <Route path="video-studio" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><VideoStudio /></ProtectedRoute>} />
              <Route path="video-studio/new" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><RequireApproved><NewVideo /></RequireApproved></ProtectedRoute>} />
              <Route path="video-studio/:id" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><RequireApproved><VideoProject /></RequireApproved></ProtectedRoute>} />
              <Route path="bank-auction-imports" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><BankAuctionImports /></ProtectedRoute>} />
              <Route path="bank-auction-imports/new" element={
                <ProtectedRoute roles={['owner', 'agent', 'builder', 'service']}><RequireApproved><BankAuctionImport /></RequireApproved></ProtectedRoute>} />
              <Route path="admin/bank-auction-imports" element={
                <ProtectedRoute roles={['admin']}><AdminBankAuctionImports /></ProtectedRoute>} />
              <Route path="admin/bank-auction-imports/:id" element={
                <ProtectedRoute roles={['admin']}><AdminBankAuctionImports /></ProtectedRoute>} />
              <Route path="admin/bank-auctions" element={
                <ProtectedRoute roles={['admin']}><AdminBankAuctions /></ProtectedRoute>} />
              <Route path="admin/bank-auctions/:id" element={
                <ProtectedRoute roles={['admin']}><AdminBankAuctionDetail /></ProtectedRoute>} />
              <Route path="admin/video-studio" element={
                <ProtectedRoute roles={['admin']}><AdminVideoStudio /></ProtectedRoute>} />
              <Route path="admin/subscriptions" element={
                <ProtectedRoute roles={['admin']}><AdminSubscriptions /></ProtectedRoute>} />
              <Route path="admin/home-page" element={
                <ProtectedRoute roles={['admin']}><AdminHomePage /></ProtectedRoute>} />
              <Route path="admin/projects" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminProjects /></ProtectedRoute>} />
              <Route path="admin/services" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminServices /></ProtectedRoute>} />
              <Route path="admin/services-platform" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminServicesHub /></ProtectedRoute>} />
              <Route path="admin/service-divisions" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminServiceDivisions /></ProtectedRoute>} />
              <Route path="admin/service-categories" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminServiceCategories /></ProtectedRoute>} />
              <Route path="admin/service-bookings" element={
                <ProtectedRoute roles={['admin', 'employee']}><BookingList side="admin" /></ProtectedRoute>} />
              <Route path="admin/service-bookings/:id" element={
                <ProtectedRoute roles={['admin', 'employee']}><BookingDetail side="admin" /></ProtectedRoute>} />
              <Route path="my-bookings" element={<BookingList side="customer" />} />
              <Route path="my-bookings/:id" element={<BookingDetail side="customer" />} />
              <Route path="provider" element={
                <ProtectedRoute roles={['service']}><ProviderHub /></ProtectedRoute>} />
              <Route path="provider/portfolio" element={
                <ProtectedRoute roles={['service']}><PortfolioEditor /></ProtectedRoute>} />
              <Route path="provider/projects" element={
                <ProtectedRoute roles={['service']}><PortfolioProjects /></ProtectedRoute>} />
              <Route path="provider/business" element={
                <ProtectedRoute roles={['service']}><BusinessEditor /></ProtectedRoute>} />
              <Route path="provider/home-services" element={
                <ProtectedRoute roles={['service']}><HomeServicesManager /></ProtectedRoute>} />
              <Route path="provider/bookings" element={
                <ProtectedRoute roles={['service']}><BookingList side="provider" /></ProtectedRoute>} />
              <Route path="provider/bookings/:id" element={
                <ProtectedRoute roles={['service']}><BookingDetail side="provider" /></ProtectedRoute>} />
              <Route path="provider/reviews" element={
                <ProtectedRoute roles={['service']}><ProviderReviews /></ProtectedRoute>} />
              <Route path="admin/leads" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminLeads /></ProtectedRoute>} />
              <Route path="admin/microsites" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminMicrosites /></ProtectedRoute>} />
              <Route path="admin/agents" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminAgentApplications /></ProtectedRoute>} />
              <Route path="admin/agents/:id" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminAgentDetail /></ProtectedRoute>} />
              <Route path="admin/builders" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminBuilderApplications /></ProtectedRoute>} />
              <Route path="admin/builders/:id" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminBuilderDetail /></ProtectedRoute>} />
              <Route path="admin/projects/:id/verification" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminProjectVerification /></ProtectedRoute>} />
              <Route path="admin/service-providers" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminServiceApplications /></ProtectedRoute>} />
              <Route path="admin/service-providers/:id" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminServiceProviderDetail /></ProtectedRoute>} />
              <Route path="admin/audit-log" element={
                <ProtectedRoute roles={['admin', 'employee']}><AdminAuditLog /></ProtectedRoute>} />
            </Route>

            {/* RentalLayout is its own guard: what each person may do comes from their organization */}
            <Route path="/rentals" element={<RentalLayout />}>
              <Route index element={<RentalHome />} />
              <Route path="properties" element={<RentalProperties />} />
              <Route path="properties/new" element={<RentalPropertyForm />} />
              <Route path="properties/:id" element={<RentalPropertyDetail />} />
              <Route path="properties/:id/edit" element={<RentalPropertyForm />} />
              <Route path="leads" element={<RentalLeads />} />
              <Route path="leads/:id" element={<RentalLeadDetail />} />
              <Route path="tenants" element={<RentalTenants />} />
              <Route path="tenants/:id" element={<RentalTenantDetail />} />
              <Route path="bookings" element={<RentalBookings />} />
              <Route path="team" element={<RentalTeam />} />
              <Route path="settings" element={<RentalSettings />} />
              <Route path="platform" element={<RentalPlatform />} />
              <Route path="*" element={<Navigate to="/rentals" replace />} />
            </Route>

            <Route path="/staff/login" element={<StaffLogin />} />
            {/* StaffLayout is its own guard: employees only, everyone else is sent away */}
            <Route path="/staff" element={<StaffLayout />}>
              <Route index element={<StaffDashboard />} />
              <Route path="users" element={<AdminUsers key="all" />} />
              <Route path="users/:id" element={<AdminUserDetail />} />
              <Route path="user-verification" element={<AdminUsers key="queue" queue />} />
              <Route path="properties-under-verification" element={<AdminProperties key="queue" queue />} />
              <Route path="properties" element={<AdminProperties key="all" />} />
              <Route path="properties/:id" element={<AdminPropertyReview />} />
              <Route path="leads" element={<AdminLeads />} />
              <Route path="history" element={<AdminAuditLog />} />
              <Route path="audit-log" element={<AdminAuditLog />} />
              <Route path="profile" element={<StaffProfile />} />
              {/* document review for agents / builders / service providers, reached from a user's page */}
              <Route path="agents" element={<AdminAgentApplications />} />
              <Route path="agents/:id" element={<AdminAgentDetail />} />
              <Route path="builders" element={<AdminBuilderApplications />} />
              <Route path="builders/:id" element={<AdminBuilderDetail />} />
              <Route path="service-providers" element={<AdminServiceApplications />} />
              <Route path="service-providers/:id" element={<AdminServiceProviderDetail />} />
              <Route path="projects" element={<AdminProjects />} />
              <Route path="projects/:id/verification" element={<AdminProjectVerification />} />
              <Route path="*" element={<Navigate to="/staff" replace />} />
            </Route>

            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>
      {!isDashboard && !isMicrosite && !isAuthPage && <Footer />}
    </>
  );
}
