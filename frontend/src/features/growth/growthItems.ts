import type { GrowthSignals } from './growthApi';

export const GOALS = ['attract', 'basket', 'return', 'expand'] as const;
export type Goal = (typeof GOALS)[number];

export interface GrowthItem {
  id: string;
  goal: Goal;
  /** The screen where this is really done. */
  to: string;
  /** Already working for the restaurant. */
  on: boolean;
  /** Say `now.<note>` with these numbers: where it stands, from its own data. */
  note?: { key: string; values?: Record<string, number> };
  /** Entitlement it needs, when the restaurant's package has none. */
  needs?: string;
  /** How much it would help right now; the highest ones open the page. */
  weight: number;
}

interface Access {
  hasFeature: (feature: string) => boolean;
  hasIntegration: (domain: string) => boolean;
  /** Loyalty tools and new branches are the owner's to change. */
  isAdmin: boolean;
  canOpenBranch: boolean;
}

/**
 * The ways to grow that exist in the product today, in the light of the
 * restaurant's own numbers. Setting up the till, the kitchen or the invoices
 * is not growth and doesn't belong here: that lives on the branch page.
 */
export function growthItems(s: GrowthSignals, access: Access): GrowthItem[] {
  const bare = s.menu.products - s.menu.withPhoto;
  const bareShare = s.menu.products ? bare / s.menu.products : 0;
  const selling = s.sales.orders >= 20;
  const lock = (feature: string) => (access.hasFeature(feature) ? {} : { needs: feature, weight: 0 });

  const all: GrowthItem[] = [
    {
      id: 'online',
      goal: 'attract',
      to: '/admin/settings/pos#online-orders',
      on: s.online.delivery || s.online.pickup,
      note: s.online.delivery || s.online.pickup ? { key: 'online', values: { count: s.online.orders } } : undefined,
      weight: 80,
    },
    {
      id: 'reviews',
      goal: 'attract',
      to: '/admin/settings/pos#google-reviews',
      on: s.googleReviews,
      weight: selling ? 75 : 55,
    },
    {
      id: 'photos',
      goal: 'attract',
      to: '/admin/menu',
      on: s.menu.products > 0 && bare <= 0,
      note: bare > 0 ? { key: 'photos', values: { count: bare, total: s.menu.products } } : undefined,
      weight: bare > 0 ? 50 + 40 * bareShare : 0,
    },
    {
      id: 'tableOrders',
      goal: 'basket',
      to: '/admin/settings/qr-menu',
      on: s.tableOrdering.enabled,
      note: s.tableOrdering.enabled ? { key: 'tableOrders', values: { count: s.tableOrdering.orders } } : undefined,
      weight: 65,
    },
    {
      id: 'combos',
      goal: 'basket',
      to: '/admin/menu/products/new?type=combo',
      on: s.menu.combos > 0,
      note: s.menu.combos ? { key: 'combos', values: { count: s.menu.combos } } : undefined,
      weight: selling ? 70 : 40,
    },
    {
      id: 'extras',
      goal: 'basket',
      to: '/admin/menu',
      on: s.menu.extras > 0,
      note: s.menu.extras ? { key: 'extras', values: { count: s.menu.extras } } : undefined,
      weight: 45,
    },
    {
      id: 'happyHours',
      goal: 'basket',
      to: '/admin/menu?open=happy-hours',
      on: s.happyHours > 0,
      note: s.quietDay
        ? { key: 'quietDay', values: { dow: s.quietDay.dow, percent: s.quietDay.belowPercent } }
        : s.happyHours
          ? { key: 'happyHours', values: { count: s.happyHours } }
          : undefined,
      weight: s.quietDay ? 95 : 35,
    },
    {
      id: 'stamp',
      goal: 'return',
      to: '/customers?open=stamp',
      on: s.stampCard,
      note: s.customers.total ? { key: 'returning', values: { count: s.customers.returning, total: s.customers.total } } : undefined,
      weight: 60,
    },
    {
      id: 'winBack',
      goal: 'return',
      to: '/customers?open=push',
      on: s.pushSent > 0,
      note: s.customers.away ? { key: 'away', values: { count: s.customers.away, reach: s.customers.pushReach } } : undefined,
      // Nobody has allowed notifications yet: a message would reach no one.
      weight: s.customers.pushReach > 0 ? (s.customers.away > 0 ? 85 : 50) : 5,
    },
    {
      id: 'wheel',
      goal: 'return',
      to: '/customers?open=wheel',
      on: s.wheel,
      weight: 38,
    },
    {
      id: 'app',
      goal: 'return',
      to: '/admin/settings/qr-menu#customer-app',
      on: s.customerApp,
      note: s.customers.pushReach ? { key: 'reach', values: { count: s.customers.pushReach } } : undefined,
      weight: 42,
    },
    {
      id: 'reservations',
      goal: 'expand',
      to: '/admin/reservations',
      on: s.reservations > 0,
      note: s.reservations ? { key: 'reservations', values: { count: s.reservations } } : undefined,
      weight: 30,
      ...lock('reservationSystem'),
    },
    {
      id: 'platforms',
      goal: 'expand',
      to: '/admin/settings/online-orders',
      on: s.platforms > 0,
      note: s.platforms ? { key: 'platforms', values: { count: s.platforms } } : undefined,
      weight: 30,
      ...(access.hasIntegration('delivery') ? {} : { needs: 'deliveryIntegration', weight: 0 }),
    },
    {
      id: 'kiosk',
      goal: 'expand',
      to: '/admin/kiosk',
      on: false,
      weight: 15,
    },
    {
      id: 'branch',
      goal: 'expand',
      to: access.canOpenBranch ? '/admin/branches?new=1' : '/admin/store?tab=catalog&focus=extra_branch',
      on: s.branches > 1,
      note: s.branches > 1 ? { key: 'branches', values: { count: s.branches } } : undefined,
      weight: 10,
    },
  ];
  return access.isAdmin ? all : all.filter((i) => !OWNER_ONLY.includes(i.id));
}

const OWNER_ONLY = ['stamp', 'winBack', 'wheel', 'branch'];

/** The few things most worth doing next: open, within the package, and at most one per goal. */
export function nextMoves(items: GrowthItem[], max = 3): GrowthItem[] {
  const seen = new Set<Goal>();
  return items
    .filter((i) => !i.on && !i.needs)
    .sort((a, b) => b.weight - a.weight)
    .filter((i) => i.weight >= 30 && !seen.has(i.goal) && seen.add(i.goal))
    .slice(0, max);
}
