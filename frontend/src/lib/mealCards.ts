import type { TFunction } from 'i18next';

/**
 * Yemek kartları taken at the till. The card is drawn on the card company's
 * own terminal; the POS records which card paid. Same codes as the backend's
 * MEAL_VOUCHER_METHODS.
 */
export const MEAL_CARD_LABELS = {
  MULTINET: 'Multinet',
  SODEXO: 'Pluxee (Sodexo)',
  EDENRED: 'Edenred Ticket',
  SETCARD: 'Setcard',
  METROPOL: 'MetropolCard',
  TOKENFLEX: 'TokenFlex',
  PAYE: 'Paye Kart',
  IWALLET: 'iWallet',
  MEAL_OTHER: 'Yemek Kartı',
} as const;

export type MealCard = keyof typeof MEAL_CARD_LABELS;

export const MEAL_CARDS = Object.keys(MEAL_CARD_LABELS) as MealCard[];

export const isMealCard = (method: string | null | undefined): method is MealCard =>
  !!method && Object.prototype.hasOwnProperty.call(MEAL_CARD_LABELS, method);

/** Brand names stay as they are; only "another card" is translated. */
export const mealCardLabel = (card: MealCard, t: TFunction<any, any>): string =>
  card === 'MEAL_OTHER' ? t('pos:payment.mealCard.other') : MEAL_CARD_LABELS[card];

/** The name staff see for a stored payment method; unknown codes as they are. */
export const paymentMethodLabel = (method: string, t: TFunction<any, any>): string =>
  isMealCard(method)
    ? mealCardLabel(method, t)
    : t(`pos:payment.methods.${method.toLowerCase()}`, method);
