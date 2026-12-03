import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useForm, FormProvider } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, ChevronLeft, ChevronRight, AlertCircle, RefreshCw } from 'lucide-react';
import {
  usePublicReservationSettings,
  usePublicBranches,
  useAvailableSlots,
  useAvailableTables,
  useCreatePublicReservation,
} from '../publicReservationsApi';
import type { CreateReservationDto, Reservation } from '../../../types';
import { reservationFormSchema } from './schema';
import type { ReservationFormValues, WizardStep } from './types';
import {
  formatReservationDate,
  formatTimeRange,
  mapPublicSubmitError,
  type PublicSubmitError,
} from './utils';
import { BannerHeader, WizardStepper, SuccessCard } from './parts';
import {
  Step1DateAndGuests,
  Step2TimeSlots,
  Step3Table,
  Step4Contact,
  Step5Review,
} from './steps';

/**
 * Public reservation wizard — the rebuilt version of the old 836-line
 * monolithic PublicReservationPage. State lives in a single
 * `useForm<ReservationFormValues>` shared via FormProvider with the
 * step subcomponents. Step gating is done with `form.trigger([fields])`
 * before `setStep`. Inline edit from the review step is implemented as
 * a "jump back, return on Next" flow so we reuse every step UI
 * verbatim — no modal duplicates.
 */
const PublicReservationContainer: React.FC = () => {
  const { tenantId } = useParams<{ tenantId: string }>();
  const { t, i18n } = useTranslation('reservations');
  const queryClient = useQueryClient();

  const [step, setStep] = useState<WizardStep>(1);
  const [furthestReached, setFurthestReached] = useState<WizardStep>(1);
  const returnToReviewRef = useRef(false);
  const [createdReservation, setCreatedReservation] = useState<Reservation | null>(null);
  // Mapped create-mutation failure, rendered as an inline alert on the
  // review step (the mutation hook additionally toasts it). Cleared on
  // any wizard navigation and at the start of every submit.
  const [submitError, setSubmitError] = useState<PublicSubmitError | null>(null);

  const form = useForm<ReservationFormValues>({
    resolver: zodResolver(reservationFormSchema),
    mode: 'onChange',
    defaultValues: {
      date: '',
      guestCount: 2,
      startTime: '',
      endTime: '',
      tableId: '',
      customerName: '',
      customerPhone: '',
      customerEmail: '',
      notes: '',
    },
  });

  const date = form.watch('date');
  const guestCount = form.watch('guestCount');
  const startTime = form.watch('startTime');
  const endTime = form.watch('endTime');
  const tableId = form.watch('tableId');

  const { data: settings, isLoading: settingsLoading, error: settingsError } =
    usePublicReservationSettings(tenantId || '');
  // Bookable branches for multi-branch tenants. branchId scopes availability
  // to one location and is sent with the booking; single-branch tenants get a
  // 1-entry list and the picker stays hidden (unchanged UX).
  const { data: branches } = usePublicBranches(tenantId || '');
  const [branchId, setBranchId] = useState<string | undefined>(undefined);

  // Default to the first (oldest-active) branch once the list loads — matches
  // the backend's resolvePublicBranchId fallback, so behavior is identical
  // until the guest actively switches.
  useEffect(() => {
    if (!branchId && branches && branches.length > 0) {
      setBranchId(branches[0].id);
    }
  }, [branches, branchId]);

  const { data: slots, isLoading: slotsLoading } = useAvailableSlots(
    tenantId || '',
    date,
    guestCount,
    branchId,
  );
  const { data: tables, isLoading: tablesLoading } = useAvailableTables(
    tenantId || '',
    date,
    startTime,
    endTime,
    guestCount,
    branchId,
  );
  const createReservation = useCreatePublicReservation();

  // Today (YYYY-MM-DD) for the <input min> + tenant max-advance for
  // the <input max>. Memoized so the date input doesn't shake on
  // every re-render.
  const minDate = useMemo(() => new Date().toISOString().split('T')[0], []);
  const maxDate = useMemo(() => {
    if (!settings?.maxAdvanceDays) return '';
    const max = new Date();
    max.setDate(max.getDate() + settings.maxAdvanceDays);
    return max.toISOString().split('T')[0];
  }, [settings?.maxAdvanceDays]);

  const selectedTable = useMemo(
    () => (tables ?? []).find((tt) => tt.id === tableId) || null,
    [tables, tableId],
  );

  // Closed-day check for the step-2 empty state: mirrors the backend's
  // operating-hours convention (lowercase en-US weekday keys, local
  // calendar day — see reservations.service.ts parseLocalDate note).
  // Splitting Y-M-D into the numeric Date constructor avoids the
  // UTC-midnight-parses-to-yesterday footgun for negative-offset guests.
  const isClosedDay = useMemo(() => {
    if (!date || !settings?.operatingHours) return false;
    const [y, mo, d] = date.slice(0, 10).split('-').map(Number);
    if (!y || !mo || !d) return false;
    const dayKey = new Date(y, mo - 1, d)
      .toLocaleDateString('en-US', { weekday: 'long' })
      .toLowerCase();
    return Boolean(settings.operatingHours[dayKey]?.closed);
  }, [date, settings?.operatingHours]);

  // Reset downstream choices when an earlier choice changes — picking
  // a new date should invalidate the chosen time, etc.
  useEffect(() => {
    form.setValue('startTime', '');
    form.setValue('endTime', '');
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (startTime && tableId) form.setValue('tableId', '');
  }, [startTime]); // eslint-disable-line react-hooks/exhaustive-deps
  // Switching branch changes which slots/tables exist — clear the
  // downstream time + table picks so a stale selection can't be submitted.
  useEffect(() => {
    form.setValue('startTime', '');
    form.setValue('endTime', '');
    form.setValue('tableId', '');
  }, [branchId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fields each step gates on. Step 3 (table) is optional so it has
  // no required fields — `trigger([])` passes vacuously.
  const stepFields: Record<WizardStep, Array<keyof ReservationFormValues>> = {
    1: ['date', 'guestCount'],
    2: ['startTime', 'endTime'],
    3: [],
    4: ['customerName', 'customerPhone', 'customerEmail'],
    5: [],
  };

  const goTo = (next: WizardStep) => {
    // Any navigation invalidates a previously shown submit failure —
    // the user is changing the request the error was about.
    setSubmitError(null);
    setStep(next);
    if (next > furthestReached) setFurthestReached(next);
  };

  // Recovery CTA for conflict-type submit failures (table taken / slot
  // filled while the guest was reviewing): drop the stale time+table
  // picks, refetch availability, and jump back to step 2. The
  // return-to-review flag makes Next come straight back here.
  const handleRefreshTimes = () => {
    form.setValue('startTime', '');
    form.setValue('endTime', '');
    form.setValue('tableId', '');
    queryClient.invalidateQueries({ queryKey: ['availableSlots'] });
    queryClient.invalidateQueries({ queryKey: ['availableTables'] });
    returnToReviewRef.current = true;
    goTo(2);
  };

  const handleNext = async () => {
    const fields = stepFields[step];
    const valid = fields.length === 0 ? true : await form.trigger(fields);
    if (!valid) return;
    if (returnToReviewRef.current) {
      returnToReviewRef.current = false;
      goTo(5);
      return;
    }
    goTo(Math.min(5, step + 1) as WizardStep);
  };

  const handleBack = () => {
    if (returnToReviewRef.current) {
      // Aborted an edit — drop the flag and return to the review.
      returnToReviewRef.current = false;
      goTo(5);
      return;
    }
    goTo(Math.max(1, step - 1) as WizardStep);
  };

  const handleEditFromReview = async (targetStep: 1 | 2 | 3 | 4) => {
    returnToReviewRef.current = true;
    goTo(targetStep);
  };

  const handleSubmit = form.handleSubmit(async (values) => {
    if (!tenantId) return;
    const payload: CreateReservationDto = {
      date: values.date,
      startTime: values.startTime,
      endTime: values.endTime,
      guestCount: values.guestCount,
      customerName: values.customerName,
      ...(values.customerPhone ? { customerPhone: values.customerPhone } : {}),
      ...(values.customerEmail ? { customerEmail: values.customerEmail } : {}),
      ...(values.notes ? { notes: values.notes } : {}),
      ...(values.tableId ? { tableId: values.tableId } : {}),
      ...(branchId ? { branchId } : {}),
    };
    setSubmitError(null);
    try {
      const reservation = await createReservation.mutateAsync({ tenantId, data: payload });
      setCreatedReservation(reservation);
    } catch (err) {
      // The mutation hook toasts the same mapped message; this inline
      // alert keeps the failure visible on the review step.
      setSubmitError(mapPublicSubmitError(err));
    }
  });

  if (settingsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (settingsError || !settings?.isEnabled) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4">
        <div className="rounded-2xl border border-border bg-card p-8 max-w-md text-center space-y-3">
          <AlertCircle className="h-8 w-8 text-destructive mx-auto" />
          <h1 className="text-lg font-semibold text-foreground">{t('public.unavailable.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('public.unavailable.description')}</p>
        </div>
      </div>
    );
  }

  // Post-submit success view. The form values are still in scope so we
  // can render a rich summary; the createdReservation drives the
  // confirmation number and an "email-only" hint banner.
  if (createdReservation) {
    const isEmailOnly = !form.getValues('customerPhone');
    return (
      <div className="min-h-screen bg-background py-6 px-4">
        <div className="mx-auto max-w-2xl">
          <SuccessCard
            reservationNumber={createdReservation.reservationNumber}
            status={createdReservation.status}
            formattedDate={formatReservationDate(form.getValues('date'), i18n.language)}
            formattedTime={formatTimeRange(
              form.getValues('startTime'),
              form.getValues('endTime'),
            )}
            guestCount={form.getValues('guestCount')}
            tableName={
              selectedTable ? `${t('public.table')} ${selectedTable.number}` : null
            }
            isEmailOnly={isEmailOnly}
            lookupHref={`/reserve/${tenantId}/lookup`}
          />
        </div>
      </div>
    );
  }

  return (
    <FormProvider {...form}>
      <div className="min-h-screen bg-background py-6 px-4">
        <div className="mx-auto max-w-2xl space-y-6">
          <BannerHeader
            imageUrl={settings.bannerImageUrl}
            title={settings.bannerTitle || t('public.title')}
            description={settings.bannerDescription}
            customMessage={settings.customMessage}
          />

          <WizardStepper
            current={step}
            furthestReached={furthestReached}
            onJump={(s) => {
              // Jumping back from review to edit a step counts as an
              // edit — set the flag so Next returns to review.
              if (step === 5 && s < 5) returnToReviewRef.current = true;
              goTo(s);
            }}
          />

          <form onSubmit={handleSubmit} noValidate>
            {step === 1 && (
              <div className="space-y-4">
                {branches && branches.length > 1 && (
                  <div>
                    <label
                      htmlFor="branch-select"
                      className="block text-sm font-medium text-foreground mb-1.5"
                    >
                      {t('public.branch')}
                    </label>
                    <select
                      id="branch-select"
                      value={branchId ?? ''}
                      onChange={(e) => setBranchId(e.target.value)}
                      className="w-full h-12 px-3 rounded-xl border border-border bg-background text-sm text-foreground"
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                <Step1DateAndGuests
                  minDate={minDate}
                  maxDate={maxDate}
                  maxGuests={settings.maxGuestsPerReservation ?? 20}
                />
              </div>
            )}
            {step === 2 && (
              <Step2TimeSlots
                slots={slots}
                isLoading={slotsLoading}
                defaultDuration={settings.defaultDuration ?? 60}
                date={date}
                isClosedDay={isClosedDay}
              />
            )}
            {step === 3 && <Step3Table tables={tables} isLoading={tablesLoading} />}
            {step === 4 && <Step4Contact />}
            {step === 5 && (
              <Step5Review
                tableName={
                  selectedTable ? `${t('public.table')} ${selectedTable.number}` : null
                }
                onEditStep={handleEditFromReview}
              />
            )}
            {step === 5 && submitError && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-destructive/40 bg-destructive/10 p-4 space-y-3"
              >
                <p className="flex items-start gap-2 text-sm font-medium text-destructive">
                  <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                  {t(submitError.messageKey)}
                </p>
                {submitError.canRefreshSlots && (
                  <button
                    type="button"
                    onClick={handleRefreshTimes}
                    className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl border border-destructive/40 bg-background text-sm font-medium text-destructive hover:bg-destructive/5 transition"
                  >
                    <RefreshCw className="h-4 w-4" />
                    {t('public.refreshTimes')}
                  </button>
                )}
              </div>
            )}

            <div className="mt-6 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleBack}
                disabled={step === 1}
                className="inline-flex items-center gap-1.5 h-12 px-4 rounded-xl border border-border bg-background text-sm font-medium text-foreground disabled:opacity-40 hover:bg-muted/50 transition"
              >
                <ChevronLeft className="h-4 w-4" />
                {t('public.back')}
              </button>
              {step < 5 ? (
                <button
                  key="wizard-next"
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 h-12 px-6 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition"
                >
                  {t('public.next')}
                  <ChevronRight className="h-4 w-4" />
                </button>
              ) : (
                // Distinct key so React doesn't reuse the Next button's
                // DOM node. If the same <button> element is recycled,
                // an in-flight click event can bubble to the form
                // AFTER the type attribute has been mutated to
                // "submit", triggering an unintended form submission.
                <button
                  key="wizard-submit"
                  type="submit"
                  disabled={createReservation.isPending}
                  className="inline-flex items-center gap-1.5 h-12 px-6 rounded-xl bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition disabled:opacity-60"
                >
                  {createReservation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : null}
                  {t('public.submit')}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>
    </FormProvider>
  );
};

export default PublicReservationContainer;
