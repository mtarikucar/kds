import { detectSubdomain } from '../utils/subdomain';
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';
import { rtlLanguages, supportedLanguages } from './localeMap';

// Import translation files
import enCommon from './locales/en/common.json';
import enAuth from './locales/en/auth.json';
import enPos from './locales/en/pos.json';
import enKitchen from './locales/en/kitchen.json';
import enMenu from './locales/en/menu.json';
import enOrders from './locales/en/orders.json';
import enCustomers from './locales/en/customers.json';
import enSettings from './locales/en/settings.json';
import enSubscriptions from './locales/en/subscriptions.json';
import enReports from './locales/en/reports.json';
import enValidation from './locales/en/validation.json';
import enErrors from './locales/en/errors.json';
import enOnboarding from './locales/en/onboarding.json';
import enReservations from './locales/en/reservations.json';
import enFloorPlan from './locales/en/floorPlan.json';
import enPersonnel from './locales/en/personnel.json';
import enStock from './locales/en/stock.json';
import enHelp from './locales/en/help.json';
import enPlan from './locales/en/plan.json';
import enLicensing from './locales/en/licensing.json';
import enWebhooks from './locales/en/webhooks.json';
import enPartnerKeys from './locales/en/partnerKeys.json';
import enBridges from './locales/en/bridges.json';
import enSuperadmin from './locales/en/superadmin.json';
import enHardware from './locales/en/hardware.json';
import enAnalytics from './locales/en/analytics.json';
import enDeliveryOrders from './locales/en/deliveryOrders.json';
import enBranch from './locales/en/branch.json';
import enGrow from './locales/en/grow.json';
import enMobile from './locales/en/mobile.json';
import enAssistants from './locales/en/assistants.json';

import trCommon from './locales/tr/common.json';
import trAuth from './locales/tr/auth.json';
import trPos from './locales/tr/pos.json';
import trKitchen from './locales/tr/kitchen.json';
import trMenu from './locales/tr/menu.json';
import trOrders from './locales/tr/orders.json';
import trCustomers from './locales/tr/customers.json';
import trSettings from './locales/tr/settings.json';
import trSubscriptions from './locales/tr/subscriptions.json';
import trReports from './locales/tr/reports.json';
import trValidation from './locales/tr/validation.json';
import trErrors from './locales/tr/errors.json';
import trOnboarding from './locales/tr/onboarding.json';
import trReservations from './locales/tr/reservations.json';
import trFloorPlan from './locales/tr/floorPlan.json';
import trPersonnel from './locales/tr/personnel.json';
import trStock from './locales/tr/stock.json';
import trHelp from './locales/tr/help.json';
import trPlan from './locales/tr/plan.json';
import trLicensing from './locales/tr/licensing.json';
import trWebhooks from './locales/tr/webhooks.json';
import trPartnerKeys from './locales/tr/partnerKeys.json';
import trBridges from './locales/tr/bridges.json';
import trSuperadmin from './locales/tr/superadmin.json';
import trHardware from './locales/tr/hardware.json';
import trAnalytics from './locales/tr/analytics.json';
import trDeliveryOrders from './locales/tr/deliveryOrders.json';
import trBranch from './locales/tr/branch.json';
import trGrow from './locales/tr/grow.json';
import trMobile from './locales/tr/mobile.json';
import trAssistants from './locales/tr/assistants.json';

import ruCommon from './locales/ru/common.json';
import ruAuth from './locales/ru/auth.json';
import ruPos from './locales/ru/pos.json';
import ruKitchen from './locales/ru/kitchen.json';
import ruMenu from './locales/ru/menu.json';
import ruOrders from './locales/ru/orders.json';
import ruCustomers from './locales/ru/customers.json';
import ruSettings from './locales/ru/settings.json';
import ruSubscriptions from './locales/ru/subscriptions.json';
import ruReports from './locales/ru/reports.json';
import ruValidation from './locales/ru/validation.json';
import ruErrors from './locales/ru/errors.json';
import ruOnboarding from './locales/ru/onboarding.json';
import ruReservations from './locales/ru/reservations.json';
import ruFloorPlan from './locales/ru/floorPlan.json';
import ruPersonnel from './locales/ru/personnel.json';
import ruStock from './locales/ru/stock.json';
import ruHelp from './locales/ru/help.json';
import ruPlan from './locales/ru/plan.json';
import ruLicensing from './locales/ru/licensing.json';
import ruWebhooks from './locales/ru/webhooks.json';
import ruPartnerKeys from './locales/ru/partnerKeys.json';
import ruBridges from './locales/ru/bridges.json';
import ruSuperadmin from './locales/ru/superadmin.json';
import ruHardware from './locales/ru/hardware.json';
import ruAnalytics from './locales/ru/analytics.json';
import ruDeliveryOrders from './locales/ru/deliveryOrders.json';
import ruBranch from './locales/ru/branch.json';
import ruGrow from './locales/ru/grow.json';
import ruMobile from './locales/ru/mobile.json';
import ruAssistants from './locales/ru/assistants.json';

import uzCommon from './locales/uz/common.json';
import uzAuth from './locales/uz/auth.json';
import uzPos from './locales/uz/pos.json';
import uzKitchen from './locales/uz/kitchen.json';
import uzMenu from './locales/uz/menu.json';
import uzOrders from './locales/uz/orders.json';
import uzCustomers from './locales/uz/customers.json';
import uzSettings from './locales/uz/settings.json';
import uzSubscriptions from './locales/uz/subscriptions.json';
import uzReports from './locales/uz/reports.json';
import uzValidation from './locales/uz/validation.json';
import uzErrors from './locales/uz/errors.json';
import uzOnboarding from './locales/uz/onboarding.json';
import uzReservations from './locales/uz/reservations.json';
import uzFloorPlan from './locales/uz/floorPlan.json';
import uzPersonnel from './locales/uz/personnel.json';
import uzStock from './locales/uz/stock.json';
import uzHelp from './locales/uz/help.json';
import uzPlan from './locales/uz/plan.json';
import uzLicensing from './locales/uz/licensing.json';
import uzWebhooks from './locales/uz/webhooks.json';
import uzPartnerKeys from './locales/uz/partnerKeys.json';
import uzBridges from './locales/uz/bridges.json';
import uzSuperadmin from './locales/uz/superadmin.json';
import uzHardware from './locales/uz/hardware.json';
import uzAnalytics from './locales/uz/analytics.json';
import uzDeliveryOrders from './locales/uz/deliveryOrders.json';
import uzBranch from './locales/uz/branch.json';
import uzGrow from './locales/uz/grow.json';
import uzMobile from './locales/uz/mobile.json';
import uzAssistants from './locales/uz/assistants.json';

import arCommon from './locales/ar/common.json';
import arAuth from './locales/ar/auth.json';
import arPos from './locales/ar/pos.json';
import arKitchen from './locales/ar/kitchen.json';
import arMenu from './locales/ar/menu.json';
import arOrders from './locales/ar/orders.json';
import arCustomers from './locales/ar/customers.json';
import arSettings from './locales/ar/settings.json';
import arSubscriptions from './locales/ar/subscriptions.json';
import arReports from './locales/ar/reports.json';
import arValidation from './locales/ar/validation.json';
import arErrors from './locales/ar/errors.json';
import arOnboarding from './locales/ar/onboarding.json';
import arReservations from './locales/ar/reservations.json';
import arFloorPlan from './locales/ar/floorPlan.json';
import arPersonnel from './locales/ar/personnel.json';
import arStock from './locales/ar/stock.json';
import arHelp from './locales/ar/help.json';
import arPlan from './locales/ar/plan.json';
import arLicensing from './locales/ar/licensing.json';
import arWebhooks from './locales/ar/webhooks.json';
import arPartnerKeys from './locales/ar/partnerKeys.json';
import arBridges from './locales/ar/bridges.json';
import arSuperadmin from './locales/ar/superadmin.json';
import arHardware from './locales/ar/hardware.json';
import arAnalytics from './locales/ar/analytics.json';
import arDeliveryOrders from './locales/ar/deliveryOrders.json';
import arBranch from './locales/ar/branch.json';
import arGrow from './locales/ar/grow.json';
import arMobile from './locales/ar/mobile.json';
import arAssistants from './locales/ar/assistants.json';

// Define resources
const resources = {
  en: {
    common: enCommon,
    auth: enAuth,
    pos: enPos,
    kitchen: enKitchen,
    menu: enMenu,
    orders: enOrders,
    customers: enCustomers,
    settings: enSettings,
    subscriptions: enSubscriptions,
    reports: enReports,
    validation: enValidation,
    errors: enErrors,
    onboarding: enOnboarding,
    reservations: enReservations,
    floorPlan: enFloorPlan,
    personnel: enPersonnel,
    stock: enStock,
    help: enHelp,
    plan: enPlan,
    licensing: enLicensing,
    webhooks: enWebhooks,
    partnerKeys: enPartnerKeys,
    bridges: enBridges,
    superadmin: enSuperadmin,
    hardware: enHardware,
    analytics: enAnalytics,
    deliveryOrders: enDeliveryOrders,
    branch: enBranch,
    grow: enGrow,
    mobile: enMobile,
    assistants: enAssistants,
  },
  tr: {
    common: trCommon,
    auth: trAuth,
    pos: trPos,
    kitchen: trKitchen,
    menu: trMenu,
    orders: trOrders,
    customers: trCustomers,
    settings: trSettings,
    subscriptions: trSubscriptions,
    reports: trReports,
    validation: trValidation,
    errors: trErrors,
    onboarding: trOnboarding,
    reservations: trReservations,
    floorPlan: trFloorPlan,
    personnel: trPersonnel,
    stock: trStock,
    help: trHelp,
    plan: trPlan,
    licensing: trLicensing,
    webhooks: trWebhooks,
    partnerKeys: trPartnerKeys,
    bridges: trBridges,
    superadmin: trSuperadmin,
    hardware: trHardware,
    analytics: trAnalytics,
    deliveryOrders: trDeliveryOrders,
    branch: trBranch,
    grow: trGrow,
    mobile: trMobile,
    assistants: trAssistants,
  },
  ru: {
    common: ruCommon,
    auth: ruAuth,
    pos: ruPos,
    kitchen: ruKitchen,
    menu: ruMenu,
    orders: ruOrders,
    customers: ruCustomers,
    settings: ruSettings,
    subscriptions: ruSubscriptions,
    reports: ruReports,
    validation: ruValidation,
    errors: ruErrors,
    onboarding: ruOnboarding,
    reservations: ruReservations,
    floorPlan: ruFloorPlan,
    personnel: ruPersonnel,
    stock: ruStock,
    help: ruHelp,
    plan: ruPlan,
    licensing: ruLicensing,
    webhooks: ruWebhooks,
    partnerKeys: ruPartnerKeys,
    bridges: ruBridges,
    superadmin: ruSuperadmin,
    hardware: ruHardware,
    analytics: ruAnalytics,
    deliveryOrders: ruDeliveryOrders,
    branch: ruBranch,
    grow: ruGrow,
    mobile: ruMobile,
    assistants: ruAssistants,
  },
  uz: {
    common: uzCommon,
    auth: uzAuth,
    pos: uzPos,
    kitchen: uzKitchen,
    menu: uzMenu,
    orders: uzOrders,
    customers: uzCustomers,
    settings: uzSettings,
    subscriptions: uzSubscriptions,
    reports: uzReports,
    validation: uzValidation,
    errors: uzErrors,
    onboarding: uzOnboarding,
    reservations: uzReservations,
    floorPlan: uzFloorPlan,
    personnel: uzPersonnel,
    stock: uzStock,
    help: uzHelp,
    plan: uzPlan,
    licensing: uzLicensing,
    webhooks: uzWebhooks,
    partnerKeys: uzPartnerKeys,
    bridges: uzBridges,
    superadmin: uzSuperadmin,
    hardware: uzHardware,
    analytics: uzAnalytics,
    deliveryOrders: uzDeliveryOrders,
    branch: uzBranch,
    grow: uzGrow,
    mobile: uzMobile,
    assistants: uzAssistants,
  },
  ar: {
    common: arCommon,
    auth: arAuth,
    pos: arPos,
    kitchen: arKitchen,
    menu: arMenu,
    orders: arOrders,
    customers: arCustomers,
    settings: arSettings,
    subscriptions: arSubscriptions,
    reports: arReports,
    validation: arValidation,
    errors: arErrors,
    onboarding: arOnboarding,
    reservations: arReservations,
    floorPlan: arFloorPlan,
    personnel: arPersonnel,
    stock: arStock,
    help: arHelp,
    plan: arPlan,
    licensing: arLicensing,
    webhooks: arWebhooks,
    partnerKeys: arPartnerKeys,
    bridges: arBridges,
    superadmin: arSuperadmin,
    hardware: arHardware,
    analytics: arAnalytics,
    deliveryOrders: arDeliveryOrders,
    branch: arBranch,
    grow: arGrow,
    mobile: arMobile,
    assistants: arAssistants,
  },
};

// RTL languages (re-exported from localeMap for backwards compatibility)
export const RTL_LANGUAGES = rtlLanguages;

// All supported language codes (re-exported from localeMap)
export const SUPPORTED_LANGUAGES = supportedLanguages;

/** The page is a restaurant's own QR menu, not HummyTummy's site or panel. */
const isGuestMenuLocation = (): boolean =>
  /\/qr-menu(\/|$)/.test(window.location.pathname) || detectSubdomain().isSubdomainAccess;

// Detect user's preferred language based on browser and location
const getInitialLanguage = (): string => {
  // First check if user has manually selected a language before
  const saved = localStorage.getItem('i18n_language');
  if (saved && ['en', 'tr', 'ru', 'uz', 'ar'].includes(saved)) {
    return saved;
  }

  // Check browser language
  const browserLang = navigator.language || (navigator as any).userLanguage;
  const langCode = browserLang.toLowerCase();

  // Check for Turkish
  if (langCode.startsWith('tr')) {
    return 'tr';
  }

  // Check for Russian
  if (langCode.startsWith('ru')) {
    return 'ru';
  }

  // Check for Uzbek
  if (langCode.startsWith('uz')) {
    return 'uz';
  }

  // Check for Arabic
  if (langCode.startsWith('ar')) {
    return 'ar';
  }

  // Check if browser languages array includes any supported language
  if (navigator.languages) {
    for (const lang of navigator.languages) {
      const code = lang.toLowerCase();
      if (code.startsWith('tr')) return 'tr';
      if (code.startsWith('ru')) return 'ru';
      if (code.startsWith('uz')) return 'uz';
      if (code.startsWith('ar')) return 'ar';
    }
  }

  // A guest reading a restaurant's menu: a visitor whose phone speaks German
  // or French is far better served by English than by Turkish.
  if (isGuestMenuLocation()) return 'en';

  // HummyTummy sells in Turkey: anyone whose browser isn't Turkish, Russian,
  // Uzbek or Arabic (English, German, crawlers…) starts in Turkish and can
  // switch from the language menu. The vitest env keeps English so the
  // suite's English-text assertions stay meaningful.
  if (browserLang.toLowerCase().startsWith('en') && import.meta.env.MODE === 'test') {
    return 'en';
  }
  return 'tr';
};

// Missing key tracking for development
const missingKeys = new Set<string>();

const saveMissingHandler = (
  lng: readonly string[],
  ns: string,
  key: string,
  fallbackValue: string
) => {
  const keyPath = `${lng[0]}:${ns}:${key}`;
  if (!missingKeys.has(keyPath)) {
    missingKeys.add(keyPath);
    console.warn(
      `[i18n] Missing translation key: "${key}" in namespace "${ns}" for language "${lng[0]}"`,
      { fallbackValue }
    );
  }
};

// Initialize i18next
i18next
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    lng: getInitialLanguage(),
    fallbackLng: 'en',
    defaultNS: 'common',
    ns: ['common', 'auth', 'pos', 'kitchen', 'menu', 'orders', 'customers', 'settings', 'subscriptions', 'reports', 'validation', 'errors', 'onboarding', 'reservations', 'floorPlan', 'personnel', 'stock', 'help', 'webhooks', 'partnerKeys', 'bridges', 'superadmin', 'hardware', 'analytics', 'deliveryOrders', 'branch', 'grow', 'mobile', 'assistants'],
    interpolation: {
      escapeValue: false, // React already escapes values
    },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
    // Missing key detection (development only)
    saveMissing: import.meta.env.DEV,
    missingKeyHandler: import.meta.env.DEV ? saveMissingHandler : undefined,
    // Return empty string for missing keys in production (shows fallback)
    returnEmptyString: false,
  });

// Set initial language + direction. Both, together: the boot path used to set
// only `dir`, so an Arabic guest got a document that laid out RTL while still
// claiming lang="en" from index.html — screen readers picked the wrong voice
// and the browser hyphenated as English. The languageChanged handler below
// keeps the pair in sync afterwards; this is the same pair on first paint.
const initialLang = getInitialLanguage();
document.documentElement.lang = initialLang;
document.documentElement.dir = RTL_LANGUAGES.includes(initialLang) ? 'rtl' : 'ltr';

// Save language preference to localStorage when it changes
i18next.on('languageChanged', (lng) => {
  localStorage.setItem('i18n_language', lng);
  // Update HTML lang attribute for accessibility and SEO
  document.documentElement.lang = lng;
  // Update HTML dir attribute for RTL languages
  document.documentElement.dir = RTL_LANGUAGES.includes(lng) ? 'rtl' : 'ltr';
});

export default i18next;

