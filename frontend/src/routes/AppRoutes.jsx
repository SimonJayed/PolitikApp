import { lazy, Suspense } from 'react'
import { profilePath } from '../config/appRoutes'
import RestrictedModerationAccess from '../components/moderation/RestrictedModerationAccess'
import Account from '../pages/Account/Account'
import Authentication from '../pages/Authentication/Authentication'
import ComparisonPanel from '../pages/Compare/Compare'
import Dashboard from '../pages/Dashboard/Dashboard'
import Landing from '../pages/Landing/Landing'
import PoliticiansLoaderPanel from '../pages/Politicians/Politicians'
import PoliticianProfilePage from '../pages/Profile/Profile'
import ProfileMatrix from '../pages/ProfileMatrix/ProfileMatrix'
import SubmitContribution from '../pages/SubmitContribution/SubmitContribution'
import { AdminPageSkeleton } from '../pages/pageHelpers'

const AdminNews = lazy(() => import('../pages/AdminNews/AdminNews'))
const AdminActivityLogs = lazy(() => import('../pages/AdminNews/AdminActivityLogs'))
const OpenCongress = lazy(() => import('../pages/OpenCongress/OpenCongress'))
const ModerationPanel = lazy(() => import('../components/ModerationPanel'))

function AdminRoute({ children, fallback }) {
  return <Suspense fallback={fallback ?? <section className="adminPageFrame"><p role="status">Loading admin workspace…</p></section>}>
    {children}
  </Suspense>
}

function AuthRequiredSubmit({ onSignIn }) {
  return (
    <section className="workspace">
      <div style={{
        textAlign: 'center',
        padding: '48px 32px',
        background: 'var(--bg-surface)',
        border: '1px solid var(--info-border)',
        borderRadius: 'var(--radius-lg)',
      }}>
        <h2 className="ty-section-title" style={{ margin: '0 0 10px' }}>Authentication Required</h2>
        <p className="ty-body" style={{ color: 'var(--text-muted)', margin: '0 auto 20px', maxWidth: '460px' }}>
          Evidence submission requires an active civic contributor account to maintain provenance and verification records.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="btn-landing-primary"
        >
          Sign In to Submit Evidence
        </button>
      </div>
    </section>
  )
}

export default function AppRoutes({
  activeUser,
  activeView,
  authMode,
  compareIds,
  comparisonState,
  currentRole,
  currentUser,
  exitSubmission,
  dashboardState,
  handleComparisonLookup,
  handlePoliticianLocalCreate,
  handlePoliticianLocalUpdate,
  isAuthenticated,
  navigateTo,
  loadPoliticians,
  profileSection,
  reloadProfile,
  newsArticleId,
  newsOriginal,
  openNewsArticle,
  onUserUpdate,
  openPoliticianProfile,
  openSubmitContributionForPolitician,
  politiciansState,
  selectedPoliticianId,
  registerSubmissionGuard,
  selectView,
  setAuthMode,
  setCompareIds,
  setIsAppealModalOpen,
  setIsCompareModalOpen,
  setIsPoliticiansModalOpen,
  setIsProfileModalOpen,
  setWgiMethodologyOpen,
  token,
  triggerAuthPrompt,
}) {
  if (activeView === 'openCongress') return currentRole === 'ADMIN'
    ? <AdminRoute><OpenCongress token={token} politicians={politiciansState.data} /></AdminRoute> : null
  if (activeView === 'landing') {
    return (
      <Landing
        isAuthenticated={isAuthenticated}
        politicians={politiciansState.data}
        onAuthPrompt={triggerAuthPrompt}
        onExplorePoliticians={() => selectView('politicians')}
        onExploreDashboard={() => selectView('dashboard')}
        onSelectPolitician={(id) => openPoliticianProfile(id)}
        onCompare={() => selectView('compare')}
        onMethodologyClick={() => setWgiMethodologyOpen(true)}
      />
    )
  }

  if (activeView === 'auth') {
    return (
      <Authentication
        initialMode={authMode}
        onBack={() => navigateTo('landing')}
      />
    )
  }

  if (activeView === 'politicians') {
    return (
      <PoliticiansLoaderPanel
        dbUser={currentUser}
        onViewProfile={openPoliticianProfile}
        onRetry={loadPoliticians}
        politicians={politiciansState.data}
        politiciansState={politiciansState}
        state={dashboardState}
        onPoliticianUpdate={handlePoliticianLocalUpdate}
        onPoliticianCreate={handlePoliticianLocalCreate}
        onModalOpenChange={setIsPoliticiansModalOpen}
        token={token}
      />
    )
  }

  if (activeView === 'submit') {
    return currentRole === 'ADMIN' ? (
      <SubmitContribution
        politicianId={selectedPoliticianId}
        politiciansState={politiciansState}
        onSelectPolitician={(id) => navigateTo('submit', id, true)}
        onExit={exitSubmission}
        registerNavigationGuard={registerSubmissionGuard}
        onPublished={loadPoliticians}
        token={token}
      />
    ) : (
      <AuthRequiredSubmit
        onSignIn={() => {
          setAuthMode('login')
          navigateTo('auth')
        }}
      />
    )
  }

  if (activeView === 'profile') {
    return (
      <PoliticianProfilePage
        onAddContribution={openSubmitContributionForPolitician}
        onPoliticianUpdate={handlePoliticianLocalUpdate}
        key={selectedPoliticianId}
        onReload={reloadProfile}
        section={profileSection}
        onSectionChange={section => navigateTo('profile', selectedPoliticianId, false, section)}
        profileHref={section => profilePath(selectedPoliticianId, section) + window.location.search}
        onDirectory={() => navigateTo('politicians')}
        onUserUpdate={onUserUpdate}
        onAppealModalOpenChange={setIsAppealModalOpen}
        onModalOpenChange={setIsProfileModalOpen}
        onAuthPrompt={triggerAuthPrompt}
        politicianId={selectedPoliticianId}
        politicians={politiciansState.data}
        state={dashboardState}
        dbUser={currentUser}
        token={token}
        user={activeUser}
      />
    )
  }

  if (activeView === 'dashboard') {
    return (
      <Dashboard
        isLoading={politiciansState.status === 'loading'}
        loadPoliticians={loadPoliticians}
        articleId={newsArticleId}
        original={newsOriginal}
        onOpenArticle={openNewsArticle}
        onAuthPrompt={triggerAuthPrompt}
        onOpenProfile={openPoliticianProfile}
        politicians={politiciansState.data}
        user={activeUser}
      />
    )
  }

  if (activeView === 'compare') {
    return (
      <ComparisonPanel
        compareIds={compareIds}
        onChange={setCompareIds}
        onModalOpenChange={setIsCompareModalOpen}
        onSubmit={handleComparisonLookup}
        politicians={politiciansState.data}
        politiciansState={politiciansState}
        state={comparisonState}
      />
    )
  }

  if (activeView === 'profileMatrix') {
    return <ProfileMatrix token={token} user={activeUser} onNavigate={navigateTo} />
  }

  if (activeView === 'adminNews') {
    return currentRole === 'ADMIN'
      ? <AdminRoute fallback={<AdminPageSkeleton label="Loading News Review" />}><AdminNews token={token} user={activeUser} politicians={politiciansState.data} /></AdminRoute>
      : <Dashboard onNavigate={navigateTo} onOpenProfile={openPoliticianProfile} politicians={politiciansState.data} user={activeUser} />
  }

  if (activeView === 'adminActivityLogs') {
    return isAuthenticated && currentRole === 'ADMIN' && token
      ? <AdminRoute fallback={<AdminPageSkeleton label="Loading Activity Logs" />}><AdminActivityLogs token={token} /></AdminRoute>
      : null
  }

  if (activeView === 'account') {
    return <Account token={token} user={activeUser} onNavigate={navigateTo} />
  }


  if (activeView === 'moderation') {
    return currentRole !== 'ADMIN'
      ? <RestrictedModerationAccess />
      : <AdminRoute><ModerationPanel token={token} user={activeUser} /></AdminRoute>
  }

  return <section className="workspace"><h1>Page not found</h1>
    <button type="button" onClick={() => navigateTo('politicians')}>Browse politicians</button>
    <button type="button" onClick={() => navigateTo('dashboard')}>Browse government news</button>
  </section>
}
