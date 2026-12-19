import { lazy, Suspense } from 'react';
import { LoginView } from './components/LoginView';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';

const AccountStatusGate = lazy(() =>
  import('./components/AccountStatusGate').then((m) => ({ default: m.AccountStatusGate }))
);
const ResetPasswordView = lazy(() =>
  import('./components/ResetPasswordView').then((m) => ({ default: m.ResetPasswordView }))
);
const WorkspaceShell = lazy(() =>
  import('./components/WorkspaceShell').then((m) => ({ default: m.WorkspaceShell }))
);

function PageFallback() {
  return (
    <main className="min-h-dvh flex items-center justify-center bg-[var(--km-bg)] text-xs font-medium text-[var(--km-text-muted)]">
      Initializing KM100 workspace…
    </main>
  );
}

function AppGate() {
  const { user, loading, isPasswordRecovery } = useAuth();

  if (isPasswordRecovery) {
    return (
      <Suspense fallback={<PageFallback />}>
        <ResetPasswordView />
      </Suspense>
    );
  }

  if (loading) {
    return <PageFallback />;
  }

  if (!user) {
    return <LoginView />;
  }

  if (
    user.is_active === false ||
    user.approval_status === 'rejected' ||
    (user.role === 'instructor' && user.approval_status !== 'approved')
  ) {
    return (
      <Suspense fallback={<PageFallback />}>
        <AccountStatusGate user={user} />
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<PageFallback />}>
      <WorkspaceShell user={user} />
    </Suspense>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <AppGate />
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
