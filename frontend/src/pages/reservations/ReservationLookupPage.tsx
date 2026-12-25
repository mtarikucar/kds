import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import {
  cancelReservationErrorKey,
  classifyCancelError,
  classifyLookupError,
  useCancelPublicReservation,
  useLookupReservation,
  usePublicBranches,
  usePublicReservationSettings,
  type GuestReservation,
} from '../../features/reservations/publicReservationsApi';
import {
  GuestShell,
  fieldClass,
  mainButton,
  quietButton,
} from '../../features/reservations/public/GuestShell';
import { forgetBooking, readBooking } from '../../features/reservations/public/savedBooking';
import { Ticket } from '../../features/reservations/public/Ticket';
import BottomSheet from '../../components/qr-menu/BottomSheet';

/** "My reservation": find it, see where it stands, cancel it. */
const ReservationLookupPage: React.FC = () => {
  const { tenantId = '' } = useParams<{ tenantId: string }>();
  const { t } = useTranslation('reservations');
  const { data: settings } = usePublicReservationSettings(tenantId);
  const { data: branches } = usePublicBranches(tenantId);
  const lookup = useLookupReservation();
  const cancel = useCancelPublicReservation();

  const [saved] = useState(() => readBooking(tenantId));
  const [contact, setContact] = useState(saved?.contact ?? '');
  const [number, setNumber] = useState(saved?.reservationNumber ?? '');
  const [reservation, setReservation] = useState<GuestReservation | null>(null);
  const [asking, setAsking] = useState(false);

  const find = async () => {
    try {
      setReservation(
        await lookup.mutateAsync({
          tenantId,
          contact: contact.trim(),
          reservationNumber: number.trim().toUpperCase(),
        }),
      );
    } catch {
      setReservation(null);
    }
  };

  // Booked on this phone: show it straight away.
  const opened = useRef(false);
  useEffect(() => {
    if (saved && !opened.current) {
      opened.current = true;
      void find();
    }
  }, [saved]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (contact.trim() && number.trim() && !lookup.isPending) void find();
  };

  const confirmCancel = async () => {
    if (!reservation) return;
    try {
      const updated = await cancel.mutateAsync({
        tenantId,
        id: reservation.id,
        contact: contact.trim(),
        reservationNumber: reservation.reservationNumber,
      });
      setReservation({ ...reservation, ...updated, cancellable: false });
      forgetBooking(tenantId);
      setAsking(false);
    } catch {
      // Shown in the sheet, from `cancel.error`.
    }
  };

  const branch = branches?.find((b) => b.id === reservation?.branchId) ?? (branches?.length === 1 ? branches[0] : undefined);
  const active = reservation?.status === 'PENDING' || reservation?.status === 'CONFIRMED';

  return (
    <GuestShell
      settings={settings}
      branch={branch}
      headerLink={
        <Link
          to={`/reserve/${tenantId}`}
          className="inline-flex min-h-11 items-center underline-offset-4 hover:underline"
        >
          {t('public.newReservation')}
        </Link>
      }
    >
      <h2 className="text-[26px] font-semibold leading-tight">{t('public.myReservation')}</h2>

      {reservation ? (
        <div className="mt-5">
          <Ticket reservation={reservation} restaurant={settings?.restaurant?.name ?? ''} branch={branch}>
            {reservation.rejectionReason && (
              <p className="border-t border-qr-line px-5 py-4 text-[16px] sm:px-7">{reservation.rejectionReason}</p>
            )}
          </Ticket>
          {active && !reservation.cancellable && (
            <p className="mt-4 text-[15px] leading-relaxed text-qr-muted">
              {settings?.allowCancellation ? t('lookup.tooLateToCancel') : t('lookup.cancelDisabled')}
            </p>
          )}
          <div className="mt-4 grid gap-2 sm:auto-cols-fr sm:grid-flow-col">
            {reservation.cancellable && (
              <button
                type="button"
                className={quietButton}
                onClick={() => {
                  cancel.reset();
                  setAsking(true);
                }}
              >
                {t('lookup.cancel')}
              </button>
            )}
            <button
              type="button"
              className={quietButton}
              onClick={() => {
                setReservation(null);
                setContact('');
                setNumber('');
                lookup.reset();
              }}
            >
              {t('lookup.another')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="mt-2 text-[17px] leading-relaxed text-qr-muted">{t('lookup.description')}</p>
          <form onSubmit={submit} noValidate className="mt-6 space-y-5">
            <div>
              <label htmlFor="lookup-number" className="mb-1.5 block text-[15px] font-medium">
                {t('lookup.reservationNumber')}
              </label>
              <input
                id="lookup-number"
                autoComplete="off"
                autoCapitalize="characters"
                maxLength={32}
                placeholder="R-20261226-0001"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className={`${fieldClass} h-[52px]`}
              />
            </div>
            <div>
              <label htmlFor="lookup-contact" className="mb-1.5 block text-[15px] font-medium">
                {t('lookup.contact')}
              </label>
              <input
                id="lookup-contact"
                maxLength={254}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className={`${fieldClass} h-[52px]`}
              />
            </div>
            {lookup.isError && (
              <p role="alert" className="rounded-2xl border border-red-600 px-5 py-4 text-[16px]">
                {classifyLookupError(lookup.error) === 'temporary' ? t('lookup.tempError') : t('lookup.notFoundHelp')}
              </p>
            )}
            <button
              type="submit"
              disabled={!contact.trim() || !number.trim() || lookup.isPending}
              className={mainButton}
            >
              {lookup.isPending && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
              {t('lookup.search')}
            </button>
          </form>
        </>
      )}

      <BottomSheet isOpen={asking} onClose={() => setAsking(false)} title={t('lookup.cancelTitle')}>
        <div className="space-y-4 px-5 pb-6">
          <p className="text-[17px] leading-relaxed text-qr-muted">{t('lookup.cancelText')}</p>
          {cancel.isError && (
            <p role="alert" className="rounded-2xl border border-red-600 px-5 py-4 text-[16px]">
              {t(cancelReservationErrorKey(classifyCancelError(cancel.error)))}
            </p>
          )}
          <button type="button" disabled={cancel.isPending} onClick={confirmCancel} className={mainButton}>
            {cancel.isPending && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
            {t('lookup.confirmCancel')}
          </button>
          <button type="button" onClick={() => setAsking(false)} className={`${quietButton} w-full`}>
            {t('lookup.keepReservation')}
          </button>
        </div>
      </BottomSheet>
    </GuestShell>
  );
};

export default ReservationLookupPage;
