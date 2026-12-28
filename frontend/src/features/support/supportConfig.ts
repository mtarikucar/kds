/**
 * How a restaurant reaches a human at HummyTummy. One place so the setup
 * page, dashboard, header and e-mails never disagree.
 * WhatsApp runs on the same line as the phone.
 */
export const SUPPORT_PHONE_E164 = '+908503033877';
export const SUPPORT_PHONE_DISPLAY = '0850 303 38 77';
export const SUPPORT_EMAIL = 'contact@hummytummy.com';
export const HELP_CENTER_URL = 'https://help.hummytummy.com/tr';

export function supportWhatsAppUrl(text?: string): string {
  const digits = SUPPORT_PHONE_E164.replace(/\D/g, '');
  const q = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${digits}${q}`;
}
