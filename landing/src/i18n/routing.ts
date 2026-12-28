import { defineRouting } from 'next-intl/routing';
import { createNavigation } from 'next-intl/navigation';
import { locales, defaultLocale } from './config';

export const routing = defineRouting({
  locales,
  defaultLocale,
  localePrefix: 'always',
  // Off: next-intl would send a `Link` header naming every page in all five
  // languages plus one address without a language. Turkish-only pages have no
  // other languages and hummytummy.com has no address without one, so Google
  // collected 135 redirects and 13 empty pages from it. Each page declares its
  // real languages itself (lib/seo.ts), and so does the sitemap.
  alternateLinks: false,
});

export const { Link, redirect, usePathname, useRouter, getPathname } =
  createNavigation(routing);
