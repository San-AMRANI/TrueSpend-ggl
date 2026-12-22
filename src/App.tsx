import React, { Suspense, lazy } from 'react';
import { useAuth } from './context/AuthContext';
import { AppProviders } from './app/providers/AppProviders';
import { AppShell } from './app/AppShell';
import { AppShellSkeleton } from './app/AppShellSkeleton';

const AuthPortal = lazy(() =>
  import('./components/auth/AuthPortal').then((m) => ({ default: m.AuthPortal }))
);

const appIconSrc = `${(import.meta as any).env?.BASE_URL || '/'}app-icon.png?v=transparent`;

function AppRoot() {
  const { user, loading } = useAuth();

  if (loading) {
    return <AppShellSkeleton appIconSrc={appIconSrc} />;
  }

  if (!user) {
    return (
      <Suspense fallback={<AppShellSkeleton appIconSrc={appIconSrc} />}>
        <AuthPortal appIconSrc={appIconSrc} />
      </Suspense>
    );
  }

  return <AppShell appIconSrc={appIconSrc} />;
}

export default function App() {
  return (
    <AppProviders>
      <AppRoot />
    </AppProviders>
  );
}
