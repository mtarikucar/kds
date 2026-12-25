import './lib/native/webGapsFirst';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { clearQueryCache, restoreQueryCache, startQueryCachePersistence } from './lib/offline/queryPersistence';
import { useAuthStore } from './store/authStore';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GoogleOAuthProvider } from '@react-oauth/google';
import AppToaster from './components/ui/AppToaster';
import { OrderControlDialog } from './features/orderControls/OrderControlDialog';
import { I18nextProvider } from 'react-i18next';
import * as Sentry from '@sentry/react';
import ErrorBoundary from './components/ErrorBoundary';
import { ActionableErrorProvider } from './components/common/actionable-errors/ActionableErrorProvider';
import App from './App';
import i18n from './i18n/config';
import { initSentry } from './sentry.config';
import { detectSubdomain } from './utils/subdomain';
import { installChunkErrorReload } from './utils/lazyWithReload';
import { isNativeApp } from './lib/native/platform';
import { finishedProducts, releaseFirstPaint } from './prerender/firstPaint';
import { licensingKeys } from './features/licensing/licensingApi';
import './index.css';

// Initialize Sentry as early as possible
initSentry();

// Recover from stale code-split chunks after a deploy: if Vite's module-preload
// helper fails to fetch a route chunk (old hash 404s because the deploy replaced
// the bundle), hard-reload once onto the fresh index.html instead of throwing.
// The lazyWithReload route wrappers handle the import() rejection path; this
// catches the preload-helper path. See utils/lazyWithReload.ts.
installChunkErrorReload();

// React's <ErrorBoundary> only catches errors thrown during render. Promise
// rejections and async listener exceptions slip past it entirely. Forward
// both to Sentry so async failures surface in the same dashboard as render
// errors instead of disappearing into the console.
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const err = reason instanceof Error ? reason : new Error(String(reason));
  Sentry.captureException(err, { tags: { source: 'unhandledrejection' } });
});
window.addEventListener('error', (event) => {
  // event.error can be null if a non-Error was thrown (e.g. a string).
  const err = event.error instanceof Error ? event.error : new Error(event.message);
  Sentry.captureException(err, { tags: { source: 'window.onerror' } });
});

// Google OAuth Client ID
const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

// Detect if we're accessing via subdomain
const subdomainInfo = detectSubdomain();

// Router basename - subdomain access uses root path, normal access uses /app
const routerBasename = subdomainInfo.isSubdomainAccess
  ? undefined
  : (import.meta.env.BASE_URL === '/' ? undefined : import.meta.env.BASE_URL.replace(/\/$/, ''));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
      staleTime: 5 * 60 * 1000, // 5 minutes
    },
  },
});

// Prices already on the page stay there while the current ones load.
{
  const products = finishedProducts();
  if (products) queryClient.setQueryData(licensingKeys.pricing(), products, { updatedAt: 0 });
}

// Offline POS: keep the menu, tables and settings in localStorage so a
// terminal started without internet still has them. The copy is tied to the
// signed-in user and the build, and dropped on logout.
const queryCacheBuster = (): string | null => {
  const user = useAuthStore.getState().user;
  return user ? `${import.meta.env.VITE_APP_VERSION || 'dev'}:${user.tenantId ?? ''}:${user.id}` : null;
};
{
  const buster = queryCacheBuster();
  if (buster) restoreQueryCache(queryClient, buster);
  startQueryCachePersistence(queryClient, queryCacheBuster);
  useAuthStore.subscribe((state, prev) => {
    if (prev.user && !state.user) clearQueryCache();
  });
}

// The phone app around the panel; the web never downloads it.
const NativeAppHost = isNativeApp() ? React.lazy(() => import('./features/nativeApp/NativeAppHost')) : null;

releaseFirstPaint();
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nextProvider i18n={i18n}>
      <GoogleOAuthProvider clientId={googleClientId}>
        <ErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <BrowserRouter basename={routerBasename}>
              <ActionableErrorProvider>
                <App />
              </ActionableErrorProvider>
              <OrderControlDialog />
              {NativeAppHost && (
                <React.Suspense fallback={null}>
                  <NativeAppHost />
                </React.Suspense>
              )}
              <AppToaster />
            </BrowserRouter>
          </QueryClientProvider>
        </ErrorBoundary>
      </GoogleOAuthProvider>
    </I18nextProvider>
  </React.StrictMode>
);
