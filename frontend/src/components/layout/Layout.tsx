import OfflineBanner from '../../features/offline/OfflineBanner';
import { useCallback, useMemo, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import InstallAppBanner from './InstallAppBanner';
import Header from './Header';
import Sidebar, { TabBar, TopNav } from './Sidebar';
import { HeaderSlotsContext } from './PageTitle';
import { SubscriptionProvider } from '../../contexts/SubscriptionContext';
import { OnboardingProvider } from '../../features/onboarding';
import { DemoBanner } from '../../features/demo';
import RenewalBanner from '../subscriptions/SubscriptionStatusBanner';
import ProfileCompletionGate from '../onboarding/ProfileCompletionGate';
import BranchSelectionGate from '../branches/BranchSelectionGate';
import FirstOrderCoach from '../../features/onboarding/FirstOrderCoach';
import DesktopHardwareBoot from '../../features/devices/DesktopHardwareBoot';

/** What a full-screen page (the POS) needs from the shell around it. */
export interface ShellContext {
  openMenu: () => void;
}

const Layout = () => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const openMenu = useCallback(() => setIsMenuOpen(true), []);
  const closeMenu = useCallback(() => setIsMenuOpen(false), []);
  const [titleSlot, setTitleSlot] = useState<HTMLElement | null>(null);
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);
  const slots = useMemo(
    () => ({ title: titleSlot, actions: actionsSlot }),
    [titleSlot, actionsSlot],
  );

  // The POS brings its own top bar and needs every pixel of a till screen: no
  // header, and the menu is a drawer it opens itself.
  const isFullScreen = useLocation().pathname.replace(/\/$/, '') === '/pos';

  return (
    <SubscriptionProvider>
      <OnboardingProvider>
      {/* The shell owns the viewport: body never scrolls, <main> below is the
          one and only scroll container. h-dvh, not h-screen — on iOS/Android
          100vh is taller than the visible viewport by the URL-bar height, and
          since body can't scroll, that difference used to park the bottom of
          every page permanently under the browser chrome. */}
      {/* Desktop app: printers, cash drawer, Çağrı-ID box. Renders nothing. */}
      <DesktopHardwareBoot />
      <div className="group/shell flex h-dvh overflow-hidden ground">
        {isMenuOpen && (
          <div className="fixed inset-0 z-40 bg-slate-900/50" onClick={closeMenu} aria-hidden />
        )}
        <Sidebar isOpen={isMenuOpen} onClose={closeMenu} />

        {/* min-w-0 so this column may shrink below the intrinsic width of its
            widest child. Without it the header's action cluster pushed the
            column wider than the viewport and — since the column clips —
            the logout button simply disappeared off the right edge at
            tablet widths. */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {!isFullScreen && (
            <Header nav={<TopNav onOpenMenu={openMenu} />} titleRef={setTitleSlot} actionsRef={setActionsSlot} />
          )}
          {/* Demo-mode banner — renders null unless authStore.demoMode is on. */}
          <DemoBanner />
          {/* Status banner — sits between header and main content. Renders
              null when there's nothing to surface, so layout doesn't shift. */}
          <RenewalBanner />
          {/* Offline POS: connection lost / writes waiting to be sent. */}
          <OfflineBanner />
          {/* Phone browsers: offer "add to home screen" (waiter app). */}
          <InstallAppBanner />
          {/* THE PAGE-HEIGHT CONTRACT.
              This element is the app's only scroll container, and its height
              is 100dvh minus the header minus whichever of the banners above
              happen to be rendering — a number no page can compute for
              itself. So a page that wants to fill the content area exactly
              (POS, KDS, floor plan, the menu workspace) must NOT guess with
              `h-[calc(100vh-Xrem)]`; it puts `h-full min-h-0` on its root
              instead. height:100% resolves against this box's content area,
              which stays correct at every breakpoint, with or without the
              banners, and on mobile where 100vh lies.
              min-h-0 keeps this a shrinkable flex item so tall page content
              scrolls here rather than pushing the box past the shell. */}
          <main className="flex-1 min-h-0 min-w-0 relative overflow-y-auto px-3 pb-6 pt-3 sm:px-4 md:px-6"
            style={isFullScreen ? { padding: 0 } : undefined}
          >
            {/* Onboarding gates: first ensure the account is complete (phone —
                e.g. a social signup → /welcome), then enforce the trial lock
                (TRIAL_ENDED → plan selection). */}
            <HeaderSlotsContext.Provider value={isFullScreen ? null : slots}>
            <ProfileCompletionGate>
              <BranchSelectionGate>
                  <Outlet context={{ openMenu } satisfies ShellContext} />
                </BranchSelectionGate>
            </ProfileCompletionGate>
            </HeaderSlotsContext.Provider>
          </main>
          {!isFullScreen && <TabBar onOpenMenu={openMenu} />}
        </div>
      </div>
      <FirstOrderCoach />
      </OnboardingProvider>
    </SubscriptionProvider>
  );
};

export default Layout;
