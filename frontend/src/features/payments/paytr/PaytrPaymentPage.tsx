import { FormEvent, ReactNode, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, CreditCard, Lock, ShieldCheck } from 'lucide-react';
import Button from '../../../components/ui/Button';
import Input from '../../../components/ui/Input';
import Checkbox from '../../../components/ui/Checkbox';
import { getApiErrorCode, getApiErrorStatus } from '../../../lib/api-error';
import { formatCents } from '../../licensing/licensingApi';
import {
  cvvValid,
  digitsOnly,
  formatCardNumber,
  formatExpiry,
  luhnValid,
  ownerValid,
  parseExpiry,
} from './cardValidation';
import { fetchPaytrSession, postToPaytr, submitPaytrSession } from './paytrPayApi';

/**
 * Public payment page for the PayTR Direkt API (`/pay/:sessionId`).
 *
 * The page shows the order, collects the card and posts a real HTML form to
 * PayTR, which runs 3D Secure and redirects back. Our API only ever sees the
 * store-card choice: card number, expiry, CVV and holder name go from the
 * browser straight to PayTR and are never sent to us or logged.
 */

type FieldErrors = Partial<Record<'owner' | 'number' | 'expiry' | 'cvv', string>>;

/** PayTR's form only speaks Turkish and English. */
function paytrLang(language: string | undefined): 'tr' | 'en' {
  return language && !language.toLowerCase().startsWith('tr') ? 'en' : 'tr';
}

/** "4990.00" → "4.990,00" — the amount as the consent text quotes it. */
function plainAmount(cents: number): string {
  return new Intl.NumberFormat('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

/** Basket prices arrive as PayTR strings ("4990.00", major units). */
function linePrice(price: string, currency: string): string {
  const n = Number(price);
  return Number.isFinite(n) ? formatCents(Math.round(n * 100), currency) : price;
}

function errorKey(err: unknown): string {
  const status = getApiErrorStatus(err);
  const code = getApiErrorCode(err);
  if (code === 'PAYMENT_SESSION_COMPLETED') return 'pay.errors.completed';
  if (code === 'PAYMENT_SESSION_FAILED') return 'pay.errors.failed';
  if (status === 410 || code === 'PAYMENT_SESSION_EXPIRED') return 'pay.errors.expired';
  if (status === 404 || status === 400) return 'pay.errors.notFound';
  return 'pay.errors.generic';
}

const PaytrPaymentPage = () => {
  const { sessionId = '' } = useParams<{ sessionId: string }>();
  const { t, i18n } = useTranslation('licensing');
  const lang = paytrLang(i18n.language);

  const session = useQuery({
    queryKey: ['paytr-session', sessionId, lang],
    queryFn: () => fetchPaytrSession(sessionId, lang),
    enabled: !!sessionId,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const [owner, setOwner] = useState('');
  const [number, setNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvv, setCvv] = useState('');
  const [storeCard, setStoreCard] = useState(true);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const offer = session.data?.storeCard;
  const offered = !!offer?.offered;
  // Monthly is charged from the stored card every month: no card, no monthly.
  const storeRequired = offered && !!offer?.required;
  const monthly = offer?.billingInterval === 'monthly';

  const renewalDate = useMemo(() => {
    if (!offer?.renewalChargeAt) return null;
    return new Date(offer.renewalChargeAt).toLocaleDateString(
      lang === 'tr' ? 'tr-TR' : 'en-GB',
    );
  }, [offer?.renewalChargeAt, lang]);

  const validate = (): { month: string; year: string } | null => {
    const next: FieldErrors = {};
    if (!ownerValid(owner)) next.owner = t('pay.errors.owner');
    if (!luhnValid(number)) next.number = t('pay.errors.number');
    const exp = parseExpiry(expiry);
    if (!exp) next.expiry = t('pay.errors.expiry');
    if (!cvvValid(cvv, number)) next.cvv = t('pay.errors.cvv');
    setErrors(next);
    return Object.keys(next).length === 0 ? exp : null;
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || !session.data) return;
    const exp = validate();
    if (!exp) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      // Only the store-card choice goes to our API.
      const form = await submitPaytrSession(
        sessionId,
        offered && (storeRequired || storeCard),
        lang,
      );
      postToPaytr(form, {
        ccOwner: owner,
        cardNumber: number,
        expiryMonth: exp.month,
        expiryYear: exp.year,
        cvv: digitsOnly(cvv),
      });
      // The browser is navigating to PayTR; keep the button disabled.
    } catch (err) {
      setSubmitError(t(errorKey(err)));
      setSubmitting(false);
    }
  };

  if (session.isLoading) {
    return (
      <Shell>
        <p className="text-center text-sm text-slate-500">{t('pay.loading')}</p>
      </Shell>
    );
  }

  if (session.isError || !session.data) {
    return (
      <Shell>
        <div role="alert" className="flex flex-col items-center gap-3 text-center">
          <AlertTriangle className="text-amber-500" size={32} />
          <p className="font-medium text-slate-900">{t(errorKey(session.error))}</p>
        </div>
      </Shell>
    );
  }

  const data = session.data;

  return (
    <Shell>
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CreditCard className="text-primary-600" size={22} />
          <h1 className="text-lg font-semibold text-slate-900">{t('pay.title')}</h1>
        </div>
        {data.testMode && (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
            {t('pay.testMode')}
          </span>
        )}
      </header>

      {/* Order summary */}
      <section aria-label={t('pay.summary')} className="mb-5 rounded-xl bg-slate-50 p-4">
        <ul className="space-y-1 text-sm text-slate-700">
          {data.basket.map((line, i) => (
            <li key={`${line.name}-${i}`} className="flex justify-between gap-3">
              <span>
                {line.name}
                {line.qty > 1 ? ` × ${line.qty}` : ''}
              </span>
              <span className="tabular-nums">{linePrice(line.price, data.currency)}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex justify-between border-t border-slate-200 pt-3 font-semibold text-slate-900">
          <span>{t('pay.total')}</span>
          <span data-testid="pay-total" className="tabular-nums">
            {formatCents(data.amountCents, data.currency)}
          </span>
        </div>
      </section>

      <form onSubmit={onSubmit} noValidate autoComplete="on" className="space-y-4">
        <Input
          label={t('pay.fields.owner')}
          autoComplete="cc-name"
          value={owner}
          onChange={(e) => setOwner(e.target.value)}
          error={errors.owner}
          maxLength={50}
        />
        <Input
          label={t('pay.fields.number')}
          inputMode="numeric"
          autoComplete="cc-number"
          value={number}
          onChange={(e) => setNumber(formatCardNumber(e.target.value))}
          error={errors.number}
          placeholder="0000 0000 0000 0000"
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label={t('pay.fields.expiry')}
            inputMode="numeric"
            autoComplete="cc-exp"
            value={expiry}
            onChange={(e) => setExpiry(formatExpiry(e.target.value))}
            error={errors.expiry}
            placeholder={t('pay.fields.expiryPlaceholder')}
          />
          <Input
            label={t('pay.fields.cvv')}
            inputMode="numeric"
            autoComplete="cc-csc"
            type="password"
            value={cvv}
            onChange={(e) => setCvv(digitsOnly(e.target.value).slice(0, 4))}
            error={errors.cvv}
            placeholder="•••"
          />
        </div>

        {offered && offer?.renewalCents != null && (
          <div className="rounded-xl border border-primary-200 bg-primary-50/60 p-3">
            <Checkbox
              id="paytr-store-card"
              checked={storeRequired || storeCard}
              disabled={storeRequired}
              aria-readonly={storeRequired || undefined}
              onChange={(e) => {
                if (storeRequired) return;
                setStoreCard(e.target.checked);
              }}
              label={t(monthly ? 'pay.storeCard.monthlyLabel' : 'pay.storeCard.label', {
                amount: plainAmount(offer.renewalCents),
              })}
              description={
                renewalDate ? t('pay.storeCard.when', { date: renewalDate }) : undefined
              }
            />
            {storeRequired && (
              <p
                data-testid="paytr-store-card-locked"
                className="mt-2 text-xs text-slate-600"
              >
                {t('pay.storeCard.monthlyLocked')}
              </p>
            )}
          </div>
        )}

        {submitError && (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {submitError}
          </p>
        )}

        <Button type="submit" className="w-full" size="lg" isLoading={submitting} disabled={submitting}>
          <Lock size={16} className="mr-1" />
          {t('pay.submit', { amount: formatCents(data.amountCents, data.currency) })}
        </Button>

        <p className="flex items-start gap-2 text-xs text-slate-500">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-emerald-600" />
          <span>{t('pay.secureNote')}</span>
        </p>
      </form>
    </Shell>
  );
};

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh items-start justify-center bg-slate-100 px-4 py-8 sm:items-center">
      <main className="w-full max-w-md rounded-2xl bg-white p-6 shadow-lg sm:p-8">{children}</main>
    </div>
  );
}

export default PaytrPaymentPage;
