import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Loader2 } from 'lucide-react';
import {
  classifyCreateReservationError,
  createReservationErrorKey,
  useAvailableSlots,
  useAvailableTables,
  useCreatePublicReservation,
  usePublicBranches,
  usePublicReservationSettings,
  usePublicVenue,
  type GuestReservation,
} from '../publicReservationsApi';
import { addDays, addMinutes, formatDay, hoursOn, isClosed, localToday, nextOpenDay } from './days';
import { DetailsForm, emptyDetails } from './DetailsForm';
import { GuestNotice, GuestShell, mainButton, quietButton } from './GuestShell';
import { BranchPicker, DayPicker, PartyPicker, TimePicker } from './pickers';
import { readBooking, saveBooking } from './savedBooking';
import { Ticket } from './Ticket';

const TablePicker3D = lazy(() => import('./TablePicker3D'));

const DEFAULT_DURATION = 60;

/**
 * Booking a table, as a guest does it: how many, which day, what time, all on
 * one screen with the free times already there; then who is coming.
 *
 * What was picked is state; everything that follows from it (the last day, the
 * largest party, whether the time is still free) is worked out on each render,
 * so changing one answer can never leave a stale one behind another.
 */
const PublicReservationContainer: React.FC = () => {
  const { tenantId = '' } = useParams<{ tenantId: string }>();
  const { t, i18n } = useTranslation('reservations');

  const { data: settings, isLoading, error } = usePublicReservationSettings(tenantId);
  const { data: branches } = usePublicBranches(tenantId);
  const create = useCreatePublicReservation();

  const [pickedBranch, setBranch] = useState<string>();
  const [pickedGuests, setGuests] = useState(2);
  const [pickedDay, setDay] = useState<string>();
  const [pickedTime, setTime] = useState('');
  const [details, setDetails] = useState(emptyDetails);
  const [step, setStep] = useState<'when' | 'who'>('when');
  const [seeing, setSeeing] = useState(false);
  const [booked, setBooked] = useState<GuestReservation | null>(null);

  const branch = branches?.find((b) => b.id === pickedBranch) ?? branches?.[0];
  const maxGuests = Math.max(
    1,
    Math.min(settings?.maxGuestsPerReservation ?? 20, branch?.largestTable ?? Infinity),
  );
  const guests = Math.min(pickedGuests, maxGuests);
  const hours = settings?.operatingHours;
  const today = settings?.today ?? localToday();
  const last = addDays(today, settings?.maxAdvanceDays || 365);
  const day = pickedDay ?? nextOpenDay(today, last, hours) ?? today;

  const ready = !!settings?.isEnabled && !!branches;
  const slotsQuery = useAvailableSlots(tenantId, ready ? day : '', guests, branch?.id);
  const slots = slotsQuery.data;
  const time = slots?.some((s) => s.time === pickedTime && s.available) ? pickedTime : '';
  const endTime = time ? addMinutes(time, settings?.defaultDuration ?? DEFAULT_DURATION) : '';
  const lostTime = !!pickedTime && !!slots && !slotsQuery.isFetching && !time;

  const tables = useAvailableTables(
    tenantId,
    step === 'who' ? day : '',
    time,
    endTime,
    guests,
    branch?.id,
  );
  const freeTables = useMemo(() => tables.data ?? [], [tables.data]);
  const tableId = freeTables.some((x) => x.id === details.tableId) ? details.tableId : '';

  const { data: venue } = usePublicVenue(tenantId, branch?.id, step === 'who' && !!settings?.tablePicker3d);
  const canSee = !!venue && (venue.zones.length > 0 || !!venue.scan?.spots.length);

  const failure = create.isError ? classifyCreateReservationError(create.error) : null;
  const saved = useMemo(() => readBooking(tenantId), [tenantId]);

  useEffect(() => {
    window.scrollTo?.({ top: 0 });
  }, [step, booked]);

  const repick = () => {
    create.reset();
    setTime('');
    setStep('when');
    void slotsQuery.refetch();
  };

  const submit = async () => {
    if (!time) return repick();
    const email = details.customerEmail.trim();
    const notes = details.notes.trim();
    try {
      const reservation = await create.mutateAsync({
        tenantId,
        data: {
          date: day,
          startTime: time,
          endTime,
          guestCount: guests,
          customerName: details.customerName.trim(),
          ...(details.customerPhone && { customerPhone: details.customerPhone }),
          ...(email && { customerEmail: email }),
          ...(notes && { notes }),
          ...(tableId && { tableId }),
          ...(branch && { branchId: branch.id }),
        },
      });
      saveBooking(tenantId, {
        reservationNumber: reservation.reservationNumber,
        contact: details.customerPhone || email,
      });
      setBooked(reservation);
    } catch {
      // Shown above the button, from `failure`.
    }
  };

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status" aria-label={t('settings.loading')}>
        <Loader2 className="h-8 w-8 animate-spin" aria-hidden="true" />
      </div>
    );
  }

  if (error || !settings?.isEnabled) {
    return (
      <GuestShell settings={settings} branch={branch}>
        <GuestNotice title={t('public.unavailable.title')} description={t('public.unavailable.description')} />
      </GuestShell>
    );
  }

  const longDay = formatDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' });
  const guestsLabel = t('public.guestsCount', { count: guests });
  const lookupPath = `/reserve/${tenantId}/lookup`;

  if (booked) {
    const waiting = booked.status === 'PENDING';
    return (
      <GuestShell settings={settings} branch={branch}>
        <h2 className="text-balance text-[26px] font-semibold leading-tight">
          {waiting ? t('public.doneRequested') : t('public.doneConfirmed')}
        </h2>
        <p className="mb-6 mt-2 text-[17px] leading-relaxed text-qr-muted">
          {waiting
            ? t('public.doneRequestedText')
            : t('public.doneConfirmedText', { restaurant: settings.restaurant?.name })}
        </p>
        <Ticket reservation={booked} restaurant={settings.restaurant?.name ?? ''} branch={branch} />
        <Link to={lookupPath} className={`${quietButton} mt-4 w-full`}>
          {settings.allowCancellation ? t('public.manage') : t('public.checkYourReservation')}
        </Link>
      </GuestShell>
    );
  }

  const dayHours = hoursOn(day, hours);
  const summary = (
    <div aria-hidden="true">
      <p className="text-[15px] opacity-80">{t('public.summary')}</p>
      <p className="mt-3 text-balance text-[34px] font-semibold leading-[1.25]">
        {guestsLabel}
        <br />
        {longDay}
        {time && (
          <>
            <br />
            <span className="tabular-nums">{time}</span>
          </>
        )}
      </p>
    </div>
  );

  return (
    <GuestShell
      settings={settings}
      branch={branch}
      aside={summary}
      openHours={dayHours && !dayHours.closed ? `${dayHours.open} - ${dayHours.close}` : undefined}
      headerLink={
        <Link to={lookupPath} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
          {saved ? t('public.myReservation') : t('public.haveReservation')}
        </Link>
      }
    >
      {step === 'when' ? (
        <>
          {settings.customMessage && (
            <p className="mb-7 whitespace-pre-line rounded-2xl bg-qr-soft px-5 py-4 text-[16px] leading-relaxed">
              {settings.customMessage}
            </p>
          )}
          <div className="space-y-8">
            {branches && branches.length > 1 && (
              <BranchPicker branches={branches} value={branch?.id} onChange={setBranch} />
            )}
            <PartyPicker value={guests} max={maxGuests} phone={branch?.phone} onChange={setGuests} />
            <DayPicker value={day} today={today} last={last} hours={hours} onChange={setDay} />
            <TimePicker
              slots={slots}
              isLoading={slotsQuery.isLoading}
              isToday={day === today}
              value={time}
              emptyText={
                slotsQuery.isError
                  ? t('public.slotsError')
                  : isClosed(day, hours)
                    ? t('public.slots.closed')
                    : t('public.dayFull', { day: longDay, guests: guestsLabel })
              }
              onNextDay={
                nextOpenDay(addDays(day, 1), last, hours)
                  ? () => setDay(nextOpenDay(addDays(day, 1), last, hours)!)
                  : undefined
              }
              onChange={setTime}
            />
          </div>
          {lostTime && (
            <p role="status" className="mt-4 text-[15px] text-qr-muted">
              {t('public.timeLost', { time: pickedTime })}
            </p>
          )}
          <div
            className="sticky bottom-0 -mx-5 mt-8 border-t border-qr-line bg-qr-bg px-5 pt-3 lg:static lg:mx-0 lg:border-0 lg:px-0"
            style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom, 0px))' }}
          >
            <p className="mb-2 text-center text-[15px] lg:hidden">
              {guestsLabel}, {formatDay(day, i18n.language, { weekday: 'short', day: 'numeric', month: 'long' })}
              {time && <strong className="font-semibold">, {time}</strong>}
            </p>
            <button type="button" disabled={!time} onClick={() => setStep('who')} className={mainButton}>
              {time ? t('public.continue') : t('public.pickTimeFirst')}
            </button>
          </div>
        </>
      ) : (
        <>
          <button
            type="button"
            onClick={() => {
              create.reset();
              setStep('when');
            }}
            className="mb-5 flex w-full items-center gap-3 rounded-2xl bg-qr-soft px-4 py-3.5 text-start"
          >
            <ArrowLeft className="rtl-flip h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            <span className="min-w-0 flex-1 text-[16px] font-medium">
              {guestsLabel}, {longDay}
              {time && `, ${time}`}
            </span>
            <span className="text-[15px] font-semibold text-qr-accent">{t('public.change')}</span>
          </button>
          <h2 className="mb-5 text-2xl font-semibold leading-tight">{t('public.yourInfo')}</h2>
          <DetailsForm
            value={{ ...details, tableId }}
            onChange={setDetails}
            tables={freeTables}
            onSee3d={canSee ? () => setSeeing(true) : undefined}
            isSubmitting={create.isPending}
            submitLabel={settings.needsApproval ? t('public.sendRequest') : t('public.submit')}
            footnote={settings.needsApproval ? t('public.approvalNote') : undefined}
            onSubmit={submit}
            error={
              failure && (
                <div role="alert" className="rounded-2xl border border-red-600 px-5 py-4 text-[16px]">
                  <p>{t(createReservationErrorKey(failure.code))}</p>
                  {failure.isConflict && (
                    <button type="button" onClick={repick} className="mt-1 flex h-11 items-center font-semibold underline underline-offset-4">
                      {t('public.pickAnotherTime')}
                    </button>
                  )}
                </div>
              )
            }
          />
          {seeing && venue && (
            <Suspense fallback={null}>
              <TablePicker3D
                venue={venue}
                freeTables={freeTables}
                guests={guests}
                when={`${guestsLabel}, ${longDay}, ${time}`}
                value={tableId}
                onPick={(id) => {
                  setDetails((d) => ({ ...d, tableId: id }));
                  setSeeing(false);
                }}
                onClose={() => setSeeing(false)}
              />
            </Suspense>
          )}
        </>
      )}
    </GuestShell>
  );
};

export default PublicReservationContainer;
