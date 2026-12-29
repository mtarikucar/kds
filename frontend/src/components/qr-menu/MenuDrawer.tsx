import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ChevronRight, Trophy } from 'lucide-react';
import type { WifiInfo, SocialMedia } from '../../pages/qr-menu/QRMenuLayout';
import { buildQRMenuUrl } from '../../utils/subdomain';
import BottomSheet from './BottomSheet';
import WifiCard from './WifiCard';
import { rewardsHere } from '../../features/nativeApp/appPages';

// Social media icons type
interface IconProps {
  className?: string;
  style?: React.CSSProperties;
}

const InstagramIcon: React.FC<IconProps> = ({ className, style }) => (
  <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z"/>
  </svg>
);

const FacebookIcon: React.FC<IconProps> = ({ className, style }) => (
  <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
  </svg>
);

const TwitterIcon: React.FC<IconProps> = ({ className, style }) => (
  <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
  </svg>
);

const TikTokIcon: React.FC<IconProps> = ({ className, style }) => (
  <svg className={className} style={style} viewBox="0 0 24 24" fill="currentColor">
    <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/>
  </svg>
);

// Helper to build social media URL
const buildSocialUrl = (platform: string, value: string): string => {
  if (value.startsWith('http://') || value.startsWith('https://')) {
    return value;
  }
  const username = value.startsWith('@') ? value.slice(1) : value;

  switch (platform) {
    case 'instagram':
      return `https://instagram.com/${username}`;
    case 'facebook':
      return `https://facebook.com/${username}`;
    case 'twitter':
      return `https://x.com/${username}`;
    case 'tiktok':
      return `https://tiktok.com/@${username}`;
    default:
      return value;
  }
};

interface MenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  tenant: {
    id: string;
    name: string;
    wifi?: WifiInfo | null;
    socialMedia?: SocialMedia;
  };
  tableId?: string | null;
  sessionId: string | null;
  subdomain?: string;
  /**
   * Mirrors the persisted QrMenuSettings.showRestaurantInfo toggle. When
   * the operator turns it OFF the public menu must hide the WiFi block
   * (SSID + copyable password) and the social-media links. Defaults to
   * `true` so legacy callers / rows without the field keep their old
   * always-visible behavior.
   */
  showRestaurantInfo?: boolean;
}

/** About the restaurant: Wi-Fi, rewards, social accounts, legal notice. */
const MenuDrawer: React.FC<MenuDrawerProps> = ({
  isOpen,
  onClose,
  tenant,
  tableId,
  sessionId,
  subdomain,
  showRestaurantInfo = true,
}) => {
  const { t } = useTranslation('common');
  const navigate = useNavigate();

  const socialLinks = [
    { key: 'instagram', label: 'Instagram', value: tenant.socialMedia?.instagram, Icon: InstagramIcon },
    { key: 'facebook', label: 'Facebook', value: tenant.socialMedia?.facebook, Icon: FacebookIcon },
    { key: 'twitter', label: 'X', value: tenant.socialMedia?.twitter, Icon: TwitterIcon },
    { key: 'tiktok', label: 'TikTok', value: tenant.socialMedia?.tiktok, Icon: TikTokIcon },
  ].filter((link) => link.value);

  const openRewards = () => {
    onClose();
    navigate(buildQRMenuUrl('loyalty', { subdomain, tenantId: tenant.id, tableId }));
  };

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={tenant.name}>
      <div className="space-y-5 px-5 pb-6">
        {showRestaurantInfo && tenant.wifi?.ssid && <WifiCard wifi={tenant.wifi} />}

        {sessionId && rewardsHere() && (
          <button
            type="button"
            onClick={openRewards}
            className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-qr-soft px-4 py-3 text-start"
          >
            <Trophy className="h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t('loyalty.rewards', 'Rewards')}</span>
              <span className="block text-sm text-qr-muted">
                {t('loyalty.viewRewards', 'View your rewards')}
              </span>
            </span>
            <ChevronRight className="rtl-flip h-5 w-5 shrink-0 text-qr-muted" aria-hidden="true" />
          </button>
        )}

        {showRestaurantInfo && socialLinks.length > 0 && (
          <div>
            <h3 className="mb-2 text-sm font-semibold">
              {t('qrMenu.socialMedia', 'Social Media')}
            </h3>
            <div className="flex flex-wrap gap-2">
              {socialLinks.map(({ key, label, value, Icon }) => (
                <a
                  key={key}
                  href={buildSocialUrl(key, value!)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  className="flex h-12 w-12 items-center justify-center rounded-full border border-qr-line text-qr-ink"
                >
                  <Icon className="h-5 w-5" />
                </a>
              ))}
            </div>
          </div>
        )}

        <p className="border-t border-qr-line pt-4 text-sm leading-6 text-qr-muted">
          {t('qrMenu.legalNotice')}
        </p>
      </div>
    </BottomSheet>
  );
};

export default MenuDrawer;
