import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Box, Loader2 } from 'lucide-react';
import type { AvailableTable } from '../../../types';
import PhoneInput from '../../../components/ui/PhoneInput';
import { fieldClass, mainButton, quietButton } from './GuestShell';

export interface GuestDetails {
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  tableId: string;
  notes: string;
}

export const emptyDetails: GuestDetails = {
  customerName: '',
  customerPhone: '',
  customerEmail: '',
  tableId: '',
  notes: '',
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Problem = 'name' | 'contact' | 'phone' | 'email';

/** `phoneTyped` tells a half-typed number (the field hands over '') from none. */
export function findProblems(details: GuestDetails, phoneTyped: boolean): Problem[] {
  const problems: Problem[] = [];
  const email = details.customerEmail.trim();
  if (!details.customerName.trim()) problems.push('name');
  if (!details.customerPhone && phoneTyped) problems.push('phone');
  else if (!details.customerPhone && !email) problems.push('contact');
  if (email && !EMAIL.test(email)) problems.push('email');
  return problems;
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | false;
  children: ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[15px] font-medium">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1.5 text-[15px] text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

export function DetailsForm({
  value,
  onChange,
  tables,
  onSee3d,
  submitLabel,
  isSubmitting,
  footnote,
  error,
  onSubmit,
}: {
  value: GuestDetails;
  onChange: (next: GuestDetails) => void;
  tables: AvailableTable[];
  /** Opens the venue in 3D to pick a table there; absent when there is nothing to see. */
  onSee3d?: () => void;
  submitLabel: string;
  isSubmitting: boolean;
  footnote?: string;
  error?: ReactNode;
  onSubmit: () => void;
}) {
  const { t } = useTranslation('reservations');
  const [asked, setAsked] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const phoneText = () =>
    form.current?.querySelector<HTMLInputElement>('#guest-phone')?.value.trim() ?? '';
  const [phoneTyped, setPhoneTyped] = useState(false);

  const problems = asked ? findProblems(value, phoneTyped) : [];
  const has = (p: Problem) => problems.includes(p);
  const set = (patch: Partial<GuestDetails>) => onChange({ ...value, ...patch });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const typed = !!phoneText();
    setPhoneTyped(typed);
    setAsked(true);
    const [first] = findProblems(value, typed);
    if (!first) return onSubmit();
    const field = { name: 'guest-name', contact: 'guest-phone', phone: 'guest-phone', email: 'guest-email' }[first];
    form.current?.querySelector<HTMLElement>(`#${field}`)?.focus();
  };

  return (
    <form ref={form} onSubmit={submit} noValidate className="space-y-5">
      <Field id="guest-name" label={t('public.name')} error={has('name') && t('public.validation.nameRequired')}>
        <input
          id="guest-name"
          autoComplete="name"
          maxLength={100}
          value={value.customerName}
          onChange={(e) => set({ customerName: e.target.value })}
          aria-invalid={has('name') || undefined}
          aria-describedby={has('name') ? 'guest-name-error' : undefined}
          className={`${fieldClass} h-[52px]`}
        />
      </Field>
      <Field
        id="guest-phone"
        label={t('public.phone')}
        error={
          (has('phone') && t('public.validation.phoneInvalid')) ||
          (has('contact') && t('public.validation.contactRequired'))
        }
      >
        <div className="[&_input]:py-3 [&_input]:text-[17px] [&>div>div]:rounded-xl [&>div>div]:border-qr-line [&>div>div]:shadow-none">
          <PhoneInput
            id="guest-phone"
            value={value.customerPhone}
            onChange={(customerPhone) => {
              set({ customerPhone });
              setPhoneTyped(!!phoneText());
            }}
          />
        </div>
      </Field>
      <Field id="guest-email" label={t('public.email')} error={has('email') && t('public.validation.emailInvalid')}>
        <input
          id="guest-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          maxLength={254}
          value={value.customerEmail}
          onChange={(e) => set({ customerEmail: e.target.value })}
          aria-invalid={has('email') || undefined}
          aria-describedby={has('email') ? 'guest-email-error' : undefined}
          className={`${fieldClass} h-[52px]`}
        />
      </Field>
      {tables.length > 1 && (
        <Field id="guest-table" label={t('public.selectTable')}>
          <select
            id="guest-table"
            value={value.tableId}
            onChange={(e) => set({ tableId: e.target.value })}
            className={`${fieldClass} h-[52px]`}
          >
            <option value="">{t('public.anyTable')}</option>
            {tables.map((table) => (
              <option key={table.id} value={table.id}>
                {[table.section, `${t('public.table')} ${table.number}`].filter(Boolean).join(', ')} (
                {t('public.guestsCount', { count: table.capacity })})
              </option>
            ))}
          </select>
          {onSee3d && (
            <button type="button" onClick={onSee3d} className={`${quietButton} mt-2 w-full`}>
              <Box className="h-5 w-5 text-qr-accent" aria-hidden="true" />
              {t('picker.open')}
            </button>
          )}
        </Field>
      )}
      <Field id="guest-notes" label={t('public.notes')}>
        <textarea
          id="guest-notes"
          rows={3}
          maxLength={500}
          value={value.notes}
          placeholder={t('public.notesPlaceholder')}
          onChange={(e) => set({ notes: e.target.value })}
          className={`${fieldClass} py-3`}
        />
      </Field>
      {error}
      <div>
        <button type="submit" disabled={isSubmitting} className={mainButton}>
          {isSubmitting && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
          {submitLabel}
        </button>
        {footnote && <p className="mt-3 text-center text-[15px] text-qr-muted">{footnote}</p>}
      </div>
    </form>
  );
}
