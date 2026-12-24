import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import type { ReactElement } from 'react';
import i18n from '../i18n/config';
import { licensingKeys, type PricingProduct } from '../features/licensing/licensingApi';
import { legalKeys, type LegalDocument, type LegalDocumentKind } from '../features/legal/legalApi';
import { PUBLIC_PAGES, type PublicPage } from '../marketing/publicPages';
import LandingPage from '../pages/LandingPage';
import PricingPage from '../pages/marketing/PricingPage';
import IntegrationsPage from '../pages/marketing/IntegrationsPage';
import CorporatePage from '../pages/marketing/CorporatePage';
import PrivacyPolicyPage from '../pages/legal/PrivacyPolicyPage';
import TermsOfServicePage from '../pages/legal/TermsOfServicePage';
import KvkkPage from '../pages/legal/KvkkPage';
import DistanceSalesPage from '../pages/legal/DistanceSalesPage';
import RefundPolicyPage from '../pages/legal/RefundPolicyPage';
import { structuredData } from './structuredData';

/**
 * Run at build time by scripts/prerender.mjs: the public pages as finished
 * HTML, drawn by the same components the visitor's browser draws. Search
 * engines and AI crawlers that do not run JavaScript read this; everyone else
 * sees it for the moment before the app takes over.
 */

const PAGES: Record<string, ReactElement> = {
  '/': <LandingPage />,
  '/fiyatlandirma': <PricingPage />,
  '/entegrasyonlar': <IntegrationsPage />,
  '/kurumsal': <CorporatePage />,
  '/privacy': <PrivacyPolicyPage />,
  '/terms': <TermsOfServicePage />,
  '/legal/kvkk': <KvkkPage />,
  '/legal/distance-sales': <DistanceSalesPage />,
  '/legal/refund-policy': <RefundPolicyPage />,
};

/** Pages whose text is a document published in the panel. */
export const LEGAL_KINDS: Record<string, LegalDocumentKind> = {
  '/legal/kvkk': 'KVKK',
  '/legal/distance-sales': 'DISTANCE_SALES',
  '/legal/refund-policy': 'REFUND_POLICY',
};

/** What the live API answered at build time. Anything missing is left out of the page. */
export interface LiveData {
  products?: PricingProduct[];
  legal: Partial<Record<LegalDocumentKind, LegalDocument>>;
}

export interface FinishedPage extends PublicPage {
  body: string;
  structuredData: object[];
}

export async function renderPages(live: LiveData): Promise<FinishedPage[]> {
  await i18n.changeLanguage('tr');
  const done: FinishedPage[] = [];
  for (const page of PUBLIC_PAGES) {
    const kind = LEGAL_KINDS[page.path];
    // Without its document or its prices the page would be a loading line.
    if (kind && !live.legal[kind]) continue;
    if (page.path === '/fiyatlandirma' && !live.products) continue;

    const client = new QueryClient();
    if (live.products) client.setQueryData(licensingKeys.pricing(), live.products);
    if (kind) client.setQueryData(legalKeys.current(kind, 'tr'), live.legal[kind]);

    const body = renderToString(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <StaticRouter location={page.path}>{PAGES[page.path]}</StaticRouter>
        </QueryClientProvider>
      </I18nextProvider>,
    );
    client.clear();
    done.push({
      ...page,
      // The feature and sector pages live under /tr; skip the redirect.
      body: body.replace(/href="\/(ozellikler|cozumler)/g, 'href="/tr/$1'),
      structuredData: structuredData(page.path, live.products ?? []),
    });
  }
  return done;
}
