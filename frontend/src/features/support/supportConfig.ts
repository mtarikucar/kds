/**
 * How a restaurant reaches a human at HummyTummy. One place so the setup
 * page, dashboard, header and e-mails never disagree.
 *
 * WhatsApp is optional: set VITE_SUPPORT_WHATSAPP (digits, country code
 * first, e.g. 905xxxxxxxxx) at build time and the button appears.
 */
export const SUPPORT_PHONE_E164 = '+908508407303';
export const SUPPORT_PHONE_DISPLAY = '0850 840 73 03';
export const SUPPORT_EMAIL = 'contact@hummytummy.com';
export const HELP_CENTER_URL = 'https://help.hummytummy.com/tr';

export function supportWhatsAppUrl(text?: string): string | null {
  const raw = (import.meta.env.VITE_SUPPORT_WHATSAPP as string | undefined) ?? '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return null;
  const q = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${digits}${q}`;
}
