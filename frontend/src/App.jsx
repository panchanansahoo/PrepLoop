import { useState, useEffect, Suspense } from 'react';
import {BrowserRouter as Router, Routes, Route, Navigate, useLocation, useParams} from 'react-router-dom';
import Navbar from './components/Navbar';
import Sidebar from './components/Sidebar';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { CoinProvider } from './context/CoinContext';
import { lazyWithRecovery } from './utils/lazyWithRecovery';
import LoadingScreen from './components/LoadingScreen';
import RouteLoadingSkeleton from './components/RouteLoadingSkeleton';
import AppFooter from './components/AppFooter';


import RouteErrorBoundary from './components/RouteErrorBoundary';
import GlobalErrorBoundary from './components/GlobalErrorBoundary';

import { useToast, ToastContainer } from './hooks/useToast';
import { ToastProvider } from './context/ToastContext';
import NetworkStatus from './components/NetworkStatus';
import CookieConsent from './components/CookieConsent';

const AIAssistantOrb = lazyWithRecovery(() => import('./components/AIAssistantOrb'));

const Home = lazyWithRecovery(() => import('./pages/Home'));
const Login = lazyWithRecovery(() => import('./pages/Login'));
const Signup = lazyWithRecovery(() => import('./pages/Signup'));
const Overview = lazyWithRecovery(() => import('./pages/Overview'));
const Dashboard = lazyWithRecovery(() => import('./pages/Dashboard'));
const DSAPatterns = lazyWithRecovery(() => import('./pages/DSAPatterns'));
const PatternDetail = lazyWithRecovery(() => import('./pages/PatternDetail'));
const ProblemSolver = lazyWithRecovery(() => import('./pages/ProblemSolver'));
const CareerRoadmapPage = lazyWithRecovery(() => import('./pages/CareerRoadmapPage'));
const DeveloperPortalPage = lazyWithRecovery(() => import('./pages/DeveloperPortalPage'));
const LanguageRoadmap = lazyWithRecovery(() => import('./pages/LanguageRoadmap'));
const SystemDesignRoadmap = lazyWithRecovery(() => import('./pages/SystemDesignRoadmap'));
const WebDevRoadmap = lazyWithRecovery(() => import('./pages/WebDevRoadmap'));
const Pricing = lazyWithRecovery(() => import('./pages/Pricing'));
const Payment = lazyWithRecovery(() => import('./pages/Payment'));
const BlogList = lazyWithRecovery(() => import('./pages/BlogList'));
const BlogPost = lazyWithRecovery(() => import('./pages/BlogPost'));
const CreateBlog = lazyWithRecovery(() => import('./pages/CreateBlog'));
const PrivacyPolicy = lazyWithRecovery(() => import('./pages/PrivacyPolicy'));
const TermsOfService = lazyWithRecovery(() => import('./pages/TermsOfService'));
const RefundPolicy = lazyWithRecovery(() => import('./pages/RefundPolicy'));
const CookiePolicy = lazyWithRecovery(() => import('./pages/CookiePolicy'));
const About = lazyWithRecovery(() => import('./pages/About'));
const Library = lazyWithRecovery(() => import('./pages/Library'));
const Contact = lazyWithRecovery(() => import('./pages/Contact'));
const VerifyEmailPage = lazyWithRecovery(() => import('./pages/VerifyEmailPage'));
const VerifyEmailDialog = lazyWithRecovery(() => import('./pages/VerifyEmail'));
const Onboarding = lazyWithRecovery(() => import('./pages/Onboarding'));
const Profile = lazyWithRecovery(() => import('./pages/Profile'));
const History = lazyWithRecovery(() => import('./pages/History'));
const CoinWallet = lazyWithRecovery(() => import('./pages/CoinWallet'));
const ResumeAnalyzer = lazyWithRecovery(() => import('./pages/ResumeAnalyzer'));
const Analytics = lazyWithRecovery(() => import('./pages/Analytics'));
const Settings = lazyWithRecovery(() => import('./pages/Settings'));
const ForgotPassword = lazyWithRecovery(() => import('./pages/ForgotPassword'));
const ResetPassword = lazyWithRecovery(() => import('./pages/ResetPassword'));
const DSACodeEditor = lazyWithRecovery(() => import('./pages/DSACodeEditor'));
const SQLProblemExplorer = lazyWithRecovery(() => import('./pages/SQLProblemExplorer'));
const SQLCodeEditor = lazyWithRecovery(() => import('./pages/SQLCodeEditor'));
const InterviewPlatform = lazyWithRecovery(() => import('./components/InterviewPlatform'));
const AptitudeHub = lazyWithRecovery(() => import('./pages/AptitudeHub'));
const AptitudePractice = lazyWithRecovery(() => import('./pages/AptitudePractice'));
const AptitudeResults = lazyWithRecovery(() => import('./pages/AptitudeResults'));
const ExamHub = lazyWithRecovery(() => import('./pages/ExamHub'));
const ExamPractice = lazyWithRecovery(() => import('./pages/ExamPractice'));
const ProblemExplorer = lazyWithRecovery(() => import('./pages/ProblemExplorer'));
const QuizArena = lazyWithRecovery(() => import('./pages/QuizArena'));
const AlgorithmPlayground = lazyWithRecovery(() => import('./pages/AlgorithmPlayground'));
const LearningPath = lazyWithRecovery(() => import('./pages/LearningPath'));
const TopicLearning = lazyWithRecovery(() => import('./pages/TopicLearning'));
const DSALearningPath = lazyWithRecovery(() => import('./pages/DSALearningPath'));
const DSATopicLearning = lazyWithRecovery(() => import('./pages/DSATopicLearning'));
const TechnicalLearningPath = lazyWithRecovery(() => import('./pages/TechnicalLearningPath'));
const TechnicalTopicLearning = lazyWithRecovery(() => import('./pages/TechnicalTopicLearning'));
const AdvancedLearningPathPage = lazyWithRecovery(() => import('./pages/AdvancedLearningPathPage'));
const HRLearningPath = lazyWithRecovery(() => import('./pages/HRLearningPath'));
const HRTopicLearning = lazyWithRecovery(() => import('./pages/HRTopicLearning'));
const SystemDesignPath = lazyWithRecovery(() => import('./pages/SystemDesignPath'));
const SystemDesignTopicLearning = lazyWithRecovery(() => import('./pages/SystemDesignTopicLearning'));
const SQLLearningPath = lazyWithRecovery(() => import('./pages/SQLLearningPath'));
const SQLTopicLearning = lazyWithRecovery(() => import('./pages/SQLTopicLearning'));
const SystemDesignSimulator = lazyWithRecovery(() => import('./pages/SystemDesignSimulator'));
const CompanyPrep = lazyWithRecovery(() => import('./pages/CompanyPrep'));

const MultiRoundInterview = lazyWithRecovery(() => import('./pages/MultiRoundInterview'));
const CodingAssessmentPage = lazyWithRecovery(() => import('./pages/CodingAssessmentPage'));
const InterviewAnalytics = lazyWithRecovery(() => import('./pages/InterviewAnalytics'));
const InterviewHistory = lazyWithRecovery(() => import('./pages/InterviewHistory'));
const PlaybackPage = lazyWithRecovery(() => import('./pages/PlaybackPage'));
const InterviewSuite = lazyWithRecovery(() => import('./pages/InterviewSuite'));
const PeerInterviewRoom = lazyWithRecovery(() => import('./pages/PeerInterviewRoom'));
const DebuggingInterview = lazyWithRecovery(() => import('./pages/DebuggingInterview'));
const CodeReviewInterview = lazyWithRecovery(() => import('./pages/CodeReviewInterview'));
const CodingPlayground = lazyWithRecovery(() => import('./pages/CodingPlayground'));
const DailyChallengesPage = lazyWithRecovery(() => import('./pages/DailyChallengesPage'));
const AdminDashboard = lazyWithRecovery(() => import('./pages/AdminDashboard'));
const AdminLibrary = lazyWithRecovery(() => import('./pages/AdminLibrary'));
const JobUpdates = lazyWithRecovery(() => import('./pages/JobUpdates'));
const JobTracker = lazyWithRecovery(() => import('./pages/JobTracker'));
const AIJobCopilot = lazyWithRecovery(() => import('./pages/AIJobCopilot'));
const HRLogin = lazyWithRecovery(() => import('./pages/HRLogin'));
const HRDashboard = lazyWithRecovery(() => import('./pages/HRDashboard'));
const AIInterviewPage = lazyWithRecovery(() => import('./pages/AIInterviewPage'));
const CandidateFeedbackPortal = lazyWithRecovery(() => import('./pages/CandidateFeedbackPortal'));
const SimpleVoiceTest = lazyWithRecovery(() => import('./pages/SimpleVoiceTest'));
const CommunityHub = lazyWithRecovery(() => import('./pages/CommunityHub'));
const ImprovementPlanPage = lazyWithRecovery(() => import('./pages/ImprovementPlanPage'));
const PublicPortfolioPage = lazyWithRecovery(() => import('./pages/PublicPortfolioPage'));
const PortfolioCreator = lazyWithRecovery(() => import('./pages/PortfolioCreator'));
const CompanyTrack = lazyWithRecovery(() => import('./pages/CompanyTrack'));
const LearningHub = lazyWithRecovery(() => import('./pages/LearningHub'));
const RealInterview = lazyWithRecovery(() => import('./pages/RealInterview'));
const NotesBookmarks = lazyWithRecovery(() => import('./pages/NotesBookmarks'));
const TimedPractice = lazyWithRecovery(() => import('./pages/TimedPractice'));
const LiveCodingCopilot = lazyWithRecovery(() => import('./pages/LiveCodingCopilot'));
const NotFound = lazyWithRecovery(() => import('./pages/NotFound'));

function SkipLink() {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[9999] focus:px-4 focus:py-2 focus:bg-indigo-600 focus:text-white focus:font-medium focus:rounded-lg focus:shadow-xl focus:outline-none focus:ring-2 focus:ring-white"
    >
      Skip to main content
    </a>
  );
}

function PrivateRoute({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <RouteLoadingSkeleton />;
  const redirectTarget = encodeURIComponent(location.pathname + location.search);
  return user ? children : <Navigate to={`/login?redirect=${redirectTarget}`} replace />;
}

function AdminRoute({ children }) {
  const { user, isAdmin, loading } = useAuth();
  if (loading) return <RouteLoadingSkeleton />;
  if (!user) return <Navigate to="/login" replace />;
  if (!isAdmin) return <Navigate to="/dashboard" replace />;
  return children;
}

function HRRoute({ children }) {
  const hrToken = localStorage.getItem('hr_token');
  const hrUser = localStorage.getItem('hr_user');
  if (!hrToken || !hrUser) {
    return <Navigate to="/hr/login" replace />;
  }
  return children;
}

function ProblemRedirect() {
  const { id } = useParams();
  return <Navigate to={`/dsa-editor/${id}`} replace />;
}

// ErrorBoundary imported from GlobalErrorBoundary (premium recovery UI)

function AppContent() {
  const { user } = useAuth();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [_cmdOpen, setCmdOpen] = useState(false);
  const [_shortcutsOpen, setShortcutsOpen] = useState(false);
  const { toasts, toast, removeToast } = useToast();

  // Make toast globally available for legacy code
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.toast = toast;
    }
  }, [toast]);

  // Global Ctrl+K / Cmd+K to open command palette
  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setCmdOpen(prev => !prev);
      }
      // ? key opens shortcuts (only when not typing in an input)
      if (e.key === '?' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault();
        setShortcutsOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Initialize TTS Service Worker
  // useServiceWorkerTTS();

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileSidebarOpen(false);
    if (location.pathname === '/visualizer' || location.pathname === '/system-design-sim' || location.pathname === '/playground') {
      setSidebarCollapsed(true);
    }
  }, [location.pathname]);

  // Handle mobile sidebar state and manage background scroll lock across resize and drawer changes.
  useEffect(() => {
    const syncOverflow = () => {
      const isMobileViewport = window.innerWidth <= 768;
      if (mobileSidebarOpen && isMobileViewport) {
        document.body.style.overflow = 'hidden';
      } else {
        document.body.style.overflow = '';
      }
    };

    const handleResize = () => {
      if (window.innerWidth > 768) {
        setMobileSidebarOpen(false);
      }
      syncOverflow();
    };

    syncOverflow();
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
      document.body.style.overflow = '';
    };
  }, [mobileSidebarOpen]);

  // Public pages that don't show sidebar
  const PUBLIC_PATHS = new Set(['/', '/app', '/login', '/signup', '/pricing', '/blog', '/about', '/contact', '/verify-email', '/check-email', '/privacy', '/terms', '/refund', '/cookies', '/library', '/payment', '/forgot-password', '/reset-password', '/copilot', '/job-updates']);
  const isPublicPortfolioRoute = location.pathname.startsWith('/u/');
  const isCandidateFeedbackRoute = location.pathname.startsWith('/candidate-feedback');
  const isCodeEditorRoute = location.pathname.startsWith('/code-editor') || location.pathname.startsWith('/sql-editor') || location.pathname.startsWith('/dsa-editor');
  const isAIInterviewRoute = location.pathname === '/ai-interview' || location.pathname === '/company-interview' || location.pathname === '/app';
  const isVisualizerRoute = location.pathname === '/visualizer';
  const isPlaygroundRoute = location.pathname === '/playground';
  const isCodingAssessmentRoute = location.pathname.startsWith('/coding-round') || location.pathname.startsWith('/coding-assessment');

  const isSimulatorRoute = location.pathname === '/system-design-sim';

  const isPaymentRoute = location.pathname.startsWith('/payment');
  const isAuthRoute = location.pathname === '/login' || location.pathname === '/signup' || location.pathname === '/forgot-password' || location.pathname === '/reset-password';
  let isPublicPage = PUBLIC_PATHS.has(location.pathname) || location.pathname.startsWith('/blog/') || isPublicPortfolioRoute || isCandidateFeedbackRoute;
  // If the user is logged in and on the Job Updates or Library page, treat it as an internal dashboard page
  if ((location.pathname === '/job-updates' || location.pathname === '/library') && user) {
    isPublicPage = false;
  }

  // Routes that should NOT have any padding/margins (full viewport)
  const isFullBleedRoute = isCodeEditorRoute || isPlaygroundRoute || isVisualizerRoute || isSimulatorRoute || isAIInterviewRoute || isPaymentRoute || isPublicPortfolioRoute || isCodingAssessmentRoute;

  // Routes that should show the global sidebar
  const showSidebar = !isPublicPage && !isAuthRoute && !isAIInterviewRoute && !isCodingAssessmentRoute;

  // Routes that should hide the top navbar
  const hideNavbar = isPaymentRoute || isAuthRoute || isPlaygroundRoute || isAIInterviewRoute || isCodeEditorRoute || isPublicPortfolioRoute || isCodingAssessmentRoute;

  // For backward compatibility with existing class logic
  const isFullScreenRoute = isAIInterviewRoute || isPaymentRoute || isCodingAssessmentRoute;


  return (
    <div className="app-layout">
      <SkipLink />
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      {/* <OfflineBanner /> */}
      {!isFullScreenRoute && !isCodingAssessmentRoute && (
        <Suspense fallback={null}><AIAssistantOrb /></Suspense>
      )}
      {/* <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} /> */}
      {/* <KeyboardShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} /> */}
      {showSidebar && !isFullScreenRoute && (
        <Sidebar
          collapsed={sidebarCollapsed}
          onToggle={() => setSidebarCollapsed(prev => !prev)}
          mobileOpen={mobileSidebarOpen}
          onMobileClose={() => setMobileSidebarOpen(false)}
        />
      )}

      <div className={`main-content ${showSidebar ? (sidebarCollapsed ? 'sidebar-collapsed' : '') : 'no-sidebar'}`}>
        {!hideNavbar && (
          <Navbar
            hasSidebar={showSidebar}
            onMobileMenuToggle={() => setMobileSidebarOpen(prev => !prev)}
            onOpenCommandPalette={() => setCmdOpen(true)}
            onOpenShortcuts={() => setShortcutsOpen(true)}
          />
        )}

        <div className={showSidebar && !isFullBleedRoute ? 'page-content' : ''} id="main-content">

          <RouteErrorBoundary key={location.pathname} routeName="page">
            <Suspense fallback={<RouteLoadingSkeleton />}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/login" element={<Login />} />
                <Route path="/signup" element={<Signup />} />
                <Route path="/forgot-password" element={<ForgotPassword />} />
                <Route path="/reset-password" element={<ResetPassword />} />
                <Route path="/community" element={<CommunityHub />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/overview" element={<PrivateRoute><Overview /></PrivateRoute>} />
                <Route path="/career-roadmap" element={<CareerRoadmapPage />} />
                <Route path="/developer" element={<PrivateRoute><DeveloperPortalPage /></PrivateRoute>} />
                <Route path="/dashboard/developer" element={<PrivateRoute><DeveloperPortalPage /></PrivateRoute>} />
                <Route path="/roadmap" element={<CareerRoadmapPage />} />
                <Route path="/roadmap/dsa" element={<DSAPatterns />} />
                <Route path="/dsa-patterns" element={<Navigate to="/roadmap/dsa" replace />} />
                <Route path="/roadmap/language" element={<LanguageRoadmap />} />
                <Route path="/roadmap/system-design" element={<SystemDesignRoadmap />} />
                <Route path="/roadmap/web-dev" element={<WebDevRoadmap />} />
                <Route path="/patterns/:id" element={<PatternDetail />} />
                <Route
                  path="/problems/:id"
                  element={<ProblemSolver />}
                />
                <Route
                  path="/problem/:id"
                  element={<ProblemRedirect />}
                />
                <Route
                  path="/editor/:id"
                  element={<ProblemRedirect />}
                />

                <Route path="/problems" element={<ProblemExplorer />} />
                <Route path="/code-practice" element={<Navigate to="/problems" replace />} />
                <Route path="/quiz-arena" element={<QuizArena />} />
                <Route path="/code-editor/:problemId" element={<CodingPlayground sidebarCollapsed={sidebarCollapsed} />} />
                <Route path="/dsa-editor/:problemId" element={<DSACodeEditor />} />

                <Route path="/sql-problems" element={<SQLProblemExplorer />} />
                <Route path="/sql-editor/:problemId" element={<SQLCodeEditor />} />
                <Route path="/visualizer" element={<AlgorithmPlayground />} />
                <Route path="/aptitude" element={<AptitudeHub />} />
                <Route path="/aptitude/practice/:category" element={<AptitudePractice />} />
                <Route path="/aptitude/results" element={<AptitudeResults />} />
                <Route path="/exam-hub" element={<ExamHub />} />
                <Route path="/exam-practice/:examId" element={<ExamPractice />} />
                <Route path="/learning-path" element={<LearningPath />} />
                <Route path="/advanced-learning-path" element={<AdvancedLearningPathPage />} />
                <Route path="/learning-path/:topicId" element={<TopicLearning />} />
                <Route path="/dsa-path" element={<DSALearningPath />} />
                <Route path="/dsa-path/:topicId" element={<DSATopicLearning />} />
                <Route path="/technical-path" element={<TechnicalLearningPath />} />
                <Route path="/technical-path/:topicId" element={<TechnicalTopicLearning />} />
                <Route path="/hr-path" element={<HRLearningPath />} />
                <Route path="/hr-path/:topicId" element={<HRTopicLearning />} />
                <Route path="/system-design" element={<SystemDesignPath />} />
                <Route path="/system-design/:topicId" element={<SystemDesignTopicLearning />} />
                <Route path="/sql-path" element={<SQLLearningPath />} />
                <Route path="/sql-path/:topicId" element={<SQLTopicLearning />} />
                <Route path="/system-design-sim" element={<SystemDesignSimulator />} />
                <Route path="/system-design-simulator" element={<Navigate to="/system-design-sim" replace />} />
                <Route path="/company-prep" element={<CompanyPrep />} />
                <Route path="/company-interview" element={<AIInterviewPage />} />
                <Route path="/ai-interview" element={<AIInterviewPage />} />
                <Route path="/app" element={<AIInterviewPage />} />
                <Route path="/voice-test" element={<SimpleVoiceTest />} />
                <Route path="/interview-hub" element={<Navigate to="/interview-suite" replace />} />
                <Route path="/interview" element={<Navigate to="/interview-suite" replace />} />
                <Route path="/settings" element={<Navigate to="/dashboard/settings" replace />} />
                <Route path="/analytics" element={<Navigate to="/dashboard/analytics" replace />} />
                <Route path="/interview-suite" element={<InterviewSuite />} />
                <Route path="/multi-round-interview" element={<MultiRoundInterview />} />
                <Route path="/coding-round" element={<CodingAssessmentPage />} />
                <Route path="/coding-assessment" element={<CodingAssessmentPage />} />
                <Route path="/peer-interview" element={<PeerInterviewRoom />} />
                <Route path="/peer-interview/:roomCode" element={<PeerInterviewRoom />} />
                <Route path="/interview-platform" element={<InterviewPlatform />} />
                <Route path="/interview-analytics" element={<InterviewAnalytics />} />
                <Route path="/interview-history" element={<InterviewHistory />} />
                <Route path="/interview/playback/:sessionId" element={<PrivateRoute><PlaybackPage /></PrivateRoute>} />
                <Route path="/improvement-plan" element={<ImprovementPlanPage />} />

                <Route path="/playground" element={<CodingPlayground sidebarCollapsed={sidebarCollapsed} />} />

                <Route path="/live-coding" element={<LiveCodingCopilot />} />
                <Route path="/portfolio-creator" element={<PortfolioCreator />} />
                <Route path="/company-track" element={<CompanyTrack />} />
                <Route path="/company-track/:id" element={<CompanyTrack />} />
                <Route path="/learning-hub" element={<LearningHub />} />
                <Route path="/real-interview" element={<RealInterview />} />
                <Route path="/candidate-feedback" element={<CandidateFeedbackPortal />} />
                <Route path="/candidate-feedback/:token" element={<CandidateFeedbackPortal />} />
                <Route path="/notes-bookmarks" element={<NotesBookmarks />} />
                <Route path="/timed-practice" element={<TimedPractice />} />

                <Route path="/debugging-interview" element={<DebuggingInterview />} />
                <Route path="/code-review-interview" element={<CodeReviewInterview />} />
                <Route path="/daily-challenges" element={<DailyChallengesPage />} />
                <Route path="/job-updates" element={<JobUpdates />} />
                <Route path="/job-tracker" element={<PrivateRoute><JobTracker /></PrivateRoute>} />

                <Route path="/pricing" element={<Pricing />} />
                <Route path="/payment" element={<PrivateRoute><Payment /></PrivateRoute>} />
                <Route path="/library" element={<Library />} />
                <Route path="/blog" element={<BlogList />} />
                <Route path="/blog/new" element={<PrivateRoute><CreateBlog /></PrivateRoute>} />
                <Route path="/blog/:slug" element={<BlogPost />} />
                <Route path="/about" element={<About />} />
                <Route path="/contact" element={<Contact />} />
                <Route path="/privacy" element={<PrivacyPolicy />} />
                <Route path="/terms" element={<TermsOfService />} />
                <Route path="/refund" element={<RefundPolicy />} />
                <Route path="/cookies" element={<CookiePolicy />} />
                <Route path="/copilot" element={<AIJobCopilot />} />
                <Route path="/verify-email" element={<VerifyEmailPage />} />
                <Route path="/check-email" element={<VerifyEmailDialog />} />
                <Route path="/onboarding" element={<PrivateRoute><Onboarding /></PrivateRoute>} />
                <Route path="/profile" element={<PrivateRoute><Profile /></PrivateRoute>} />
                <Route path="/history" element={<PrivateRoute><History /></PrivateRoute>} />
                <Route path="/wallet" element={<PrivateRoute><CoinWallet /></PrivateRoute>} />
                <Route path="/resume-analyzer" element={<ResumeAnalyzer />} />
                <Route path="/dashboard/analytics" element={<PrivateRoute><Analytics /></PrivateRoute>} />
                <Route path="/dashboard/settings" element={<PrivateRoute><Settings /></PrivateRoute>} />

                <Route path="/dashboard/history" element={<PrivateRoute><History /></PrivateRoute>} />
                <Route path="/hr/login" element={<HRLogin />} />
                <Route path="/hr/dashboard" element={<HRRoute><HRDashboard /></HRRoute>} />
                <Route path="/admin" element={<AdminRoute><AdminDashboard /></AdminRoute>} />
                <Route path="/admin/library" element={<AdminRoute><AdminLibrary /></AdminRoute>} />
                <Route path="/u/:slug" element={<PublicPortfolioPage />} />
                <Route path="*" element={<NotFound />} />

              </Routes>
            </Suspense>
          </RouteErrorBoundary>
        </div>

        {!showSidebar && !isCodeEditorRoute && !isPaymentRoute && !isAuthRoute && !isPublicPortfolioRoute && !isCodingAssessmentRoute && <AppFooter />}
      </div>
    </div>
  );
}



function App() {
  const [appReady, setAppReady] = useState(() => {
    try {
      return Boolean(sessionStorage.getItem('preploop_app_ready'));
    } catch {
      return false;
    }
  });

  const handleAppReady = () => {
    try {
      sessionStorage.setItem('preploop_app_ready', 'true');
    } catch {}
    setAppReady(true);
  };

  return (
    <GlobalErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <CoinProvider>
            {!appReady && <LoadingScreen onFinished={handleAppReady} />}
            <Router
              future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
              }}
            >
              <ToastProvider>
                <NetworkStatus />
                <CookieConsent />
                <AppContent />
              </ToastProvider>
            </Router>
          </CoinProvider>
        </AuthProvider>
      </ThemeProvider>
    </GlobalErrorBoundary>
  );
}

export default App;