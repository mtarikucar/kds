import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GoogleLogin } from '@react-oauth/google';

interface SocialLoginButtonsProps {
  /**
   * Called with the Google ID token (the GIS `credential`) on a successful
   * sign-in. The backend verifies this JWT (signature + audience + issuer +
   * expiry) — the secure, Google-recommended flow for authentication. No
   * access token ever touches the browser (the old implicit flow did, which
   * Google flagged as an impersonation risk).
   */
  onGoogleSuccess: (credential: string) => void;
  onGoogleError?: () => void;
  disabled?: boolean;
  variant?: 'login' | 'register';
  /**
   * 'after' (default): divider first, Google button below it (the button
   * follows the e-mail form). 'before': Google button first, then an
   * "or with e-mail" divider (the button leads the form).
   */
  placement?: 'before' | 'after';
}

/** GIS renders at a fixed pixel width; it must fit the phone it is on. */
function useFitWidth(min = 200, max = 400) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setWidth(Math.max(min, Math.min(max, w)));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [min, max]);
  return { ref, width };
}

const SocialLoginButtons: React.FC<SocialLoginButtonsProps> = ({
  onGoogleSuccess,
  onGoogleError,
  disabled = false,
  variant = 'login',
  placement = 'after',
}) => {
  const { t } = useTranslation(['auth']);
  const { ref: fitRef, width } = useFitWidth();

  // Only show Google sign-in when a client ID is baked into this build. Staging
  // builds carry no STAGING_GOOGLE_CLIENT_ID → Google is intentionally OFF on
  // staging (it must not use the prod OAuth client) until it has its own client.
  // This also avoids rendering a broken GIS button when clientId is empty.
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
  if (!googleClientId) return null;

  const dividerText =
    placement === 'before'
      ? t('auth:register.orWithEmail', 'or with your e-mail')
      : variant === 'login'
        ? t('auth:login.orContinueWith', 'or continue with')
        : t('auth:register.orSignUpWith', 'or sign up with');

  const divider = (
    <div className="relative">
      <div className="absolute inset-0 flex items-center">
        <div className="w-full border-t border-slate-200" />
      </div>
      <div className="relative flex justify-center text-sm">
        <span className="px-4 bg-white text-slate-500">{dividerText}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-4" ref={fitRef}>
      {placement === 'after' && divider}

      {/* Official "Sign in with Google" button (Google Identity Services).
          Returns an ID token via onSuccess — the secure flow + the
          brand-compliant button Google's OAuth verification requires. */}
      <div
        className={`flex justify-center ${disabled ? 'pointer-events-none opacity-50' : ''}`}
        aria-disabled={disabled}
      >
        <GoogleLogin
          onSuccess={(resp) => {
            if (resp.credential) onGoogleSuccess(resp.credential);
          }}
          onError={() => onGoogleError?.()}
          text={variant === 'login' ? 'signin_with' : 'signup_with'}
          theme="outline"
          size="large"
          shape="rectangular"
          logo_alignment="left"
          width={width}
        />
      </div>
      {placement === 'before' && divider}
    </div>
  );
};

export { SocialLoginButtons };
export default SocialLoginButtons;
