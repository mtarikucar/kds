import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarDays, ChevronLeft, ChevronRight, Minus, Plus } from 'lucide-react';
import type { AvailableSlot, ReservationSettings } from '../../../types';
import type { PublicBranch } from '../publicReservationsApi';
import { cn } from '../../../lib/utils';
import { readablePhone } from './utils';
import BottomSheet from '../../../components/qr-menu/BottomSheet';
import {
  addDays,
  addMonths,
  formatDay,
  groupSlots,
  isClosed,
  monthGrid,
  type DayPart,
} from './days';

const chip = (selected: boolean) =>
  cn(
    'rounded-xl border text-center tabular-nums transition-colors',
    selected
      ? 'border-qr-primary bg-qr-primary font-semibold text-qr-on-primary'
      : 'border-qr-line bg-qr-surface text-qr-ink enabled:hover:border-qr-accent',
  );

export function Question({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-lg ltr:float-left rtl:float-right font-semibold leading-8">{title}</legend>
      {aside && <div className="flex justify-end">{aside}</div>}
      <div className="clear-both pt-3">{children}</div>
    </fieldset>
  );
}

export function BranchPicker({
  branches,
  value,
  onChange,
}: {
  branches: PublicBranch[];
  value?: string;
  onChange: (id: string) => void;
}) {
  const { t } = useTranslation('reservations');
  return (
    <Question title={t('public.branch')}>
      <div className="grid gap-2 sm:grid-cols-2">
        {branches.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={b.id === value}
            onClick={() => onChange(b.id)}
            className={cn(chip(b.id === value), 'px-4 py-3 text-start')}
          >
            <span className="block text-[17px]">{b.name}</span>
            {b.address && <span className="mt-0.5 block text-sm font-normal opacity-80">{b.address}</span>}
          </button>
        ))}
      </div>
    </Question>
  );
}

const CHIPS = 8;

export function PartyPicker({
  value,
  max,
  phone,
  onChange,
}: {
  value: number;
  max: number;
  phone?: string | null;
  onChange: (guests: number) => void;
}) {
  const { t } = useTranslation('reservations');
  const chips = Math.min(max, max === CHIPS + 1 ? CHIPS + 1 : CHIPS);
  const large = value > chips;
  return (
    <Question title={t('public.selectGuests')}>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(3.25rem,1fr))] gap-2">
        {Array.from({ length: chips }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            aria-pressed={n === value}
            aria-label={t('public.guestsCount', { count: n })}
            onClick={() => onChange(n)}
            className={cn(chip(n === value), 'h-12 text-[17px]')}
          >
            {n}
          </button>
        ))}
        {max > chips && (
          <button
            type="button"
            aria-pressed={large}
            onClick={() => !large && onChange(chips + 1)}
            className={cn(chip(large), 'h-12 text-[17px]')}
          >
            {chips + 1}+
          </button>
        )}
      </div>
      {large && (
        <div className="mt-3 flex items-center gap-4">
          <button
            type="button"
            aria-label={t('public.fewerGuests')}
            onClick={() => onChange(value - 1)}
            className={cn(chip(false), 'flex h-12 w-12 items-center justify-center')}
          >
            <Minus className="h-5 w-5" aria-hidden="true" />
          </button>
          <output className="min-w-20 text-center text-lg font-semibold tabular-nums">
            {t('public.guestsCount', { count: value })}
          </output>
          <button
            type="button"
            aria-label={t('public.moreGuests')}
            disabled={value >= max}
            onClick={() => onChange(value + 1)}
            className={cn(chip(false), 'flex h-12 w-12 items-center justify-center disabled:opacity-40')}
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}
      {value >= max && (
        <p className="mt-3 text-[15px] text-qr-muted">
          {phone ? t('public.largerPartyCall', { max, phone: `\u2066${readablePhone(phone)}\u2069` }) : t('public.largerParty', { max })}
        </p>
      )}
    </Question>
  );
}

const STRIP_DAYS = 14;

export function DayPicker({
  value,
  today,
  last,
  hours,
  onChange,
}: {
  value: string;
  today: string;
  last: string;
  hours: ReservationSettings['operatingHours'];
  onChange: (day: string) => void;
}) {
  const { t, i18n } = useTranslation('reservations');
  const [calendarOpen, setCalendarOpen] = useState(false);
  const strip = useRef<HTMLDivElement>(null);

  // The strip starts today, unless a day further out came from the calendar.
  const start = value > addDays(today, STRIP_DAYS - 1) ? addDays(value, -3) : today;
  const days = useMemo(
    () => Array.from({ length: STRIP_DAYS }, (_, i) => addDays(start, i)).filter((d) => d <= last),
    [start, last],
  );

  useEffect(() => {
    const box = strip.current;
    const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !chosen) return;
    // Only the strip moves; scrollIntoView would also move the page.
    box.scrollLeft += chosen.getBoundingClientRect().left - box.getBoundingClientRect().left - 76;
  }, [value, start]);

  const nameOf = (day: string) => {
    if (day === today) return t('day.today');
    if (day === addDays(today, 1)) return t('public.tomorrow');
    return formatDay(day, i18n.language, { weekday: 'short' });
  };

  return (
    <Question
      title={t('public.selectDate')}
      aside={
        <button
          type="button"
          onClick={() => setCalendarOpen(true)}
          className="-my-1.5 flex h-11 items-center gap-1.5 rounded-xl px-2 text-[15px] font-medium text-qr-accent"
        >
          <CalendarDays className="h-[18px] w-[18px]" aria-hidden="true" />
          {t('public.calendar')}
        </button>
      }
    >
      <div
        ref={strip}
        className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-1 [scrollbar-width:none] lg:mx-0 lg:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {days.map((day) => {
          const closed = isClosed(day, hours);
          return (
            <button
              key={day}
              type="button"
              disabled={closed}
              aria-pressed={day === value}
              aria-label={formatDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}
              onClick={() => onChange(day)}
              className={cn(
                chip(day === value),
                'w-[4.75rem] shrink-0 py-2.5 leading-tight disabled:border-dashed disabled:bg-transparent disabled:text-qr-muted',
              )}
            >
              <span className="block truncate px-1 text-[13px]">{nameOf(day)}</span>
              <span className="mt-0.5 block text-xl font-semibold">{Number(day.slice(8))}</span>
              <span className="mt-0.5 block text-[13px]">
                {closed ? t('settings.closed') : formatDay(day, i18n.language, { month: 'short' })}
              </span>
            </button>
          );
        })}
      </div>
      <CalendarSheet
        isOpen={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        value={value}
        today={today}
        last={last}
        hours={hours}
        onChange={(day) => {
          onChange(day);
          setCalendarOpen(false);
        }}
      />
    </Question>
  );
}

function CalendarSheet({
  isOpen,
  onClose,
  value,
  today,
  last,
  hours,
  onChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  value: string;
  today: string;
  last: string;
  hours: ReservationSettings['operatingHours'];
  onChange: (day: string) => void;
}) {
  const { t, i18n } = useTranslation('reservations');
  const [month, setMonth] = useState(value);
  useEffect(() => {
    if (isOpen) setMonth(value);
  }, [isOpen, value]);

  const grid = monthGrid(month);
  // 1 Jan 2024 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    formatDay(addDays('2024-01-01', i), i18n.language, { weekday: 'short' }),
  );
  const step = (by: number, label: string, disabled: boolean) => (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={() => setMonth(addMonths(month, by))}
      className="flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-30"
    >
      {by < 0 ? (
        <ChevronLeft className="rtl-flip h-5 w-5" aria-hidden="true" />
      ) : (
        <ChevronRight className="rtl-flip h-5 w-5" aria-hidden="true" />
      )}
    </button>
  );

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={t('public.selectDate')}>
      <div className="px-4 pb-6">
        <div className="flex items-center justify-between">
          {step(-1, t('public.previousMonth'), month.slice(0, 7) <= today.slice(0, 7))}
          <p className="text-[17px] font-semibold" aria-live="polite">
            {formatDay(month, i18n.language, { month: 'long', year: 'numeric' })}
          </p>
          {step(1, t('public.nextMonth'), month.slice(0, 7) >= last.slice(0, 7))}
        </div>
        <div className="mt-2 grid grid-cols-7 text-center text-[13px] text-qr-muted" aria-hidden="true">
          {weekdays.map((w) => (
            <span key={w} className="py-1.5">
              {w}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {grid.map((day, i) =>
            day ? (
              <button
                key={day}
                type="button"
                disabled={day < today || day > last || isClosed(day, hours)}
                aria-pressed={day === value}
                aria-label={formatDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}
                onClick={() => onChange(day)}
                className={cn(
                  'h-11 rounded-xl text-[17px] tabular-nums disabled:text-qr-muted disabled:line-through disabled:opacity-50',
                  day === value ? 'bg-qr-primary font-semibold text-qr-on-primary' : 'enabled:hover:bg-qr-soft',
                )}
              >
                {Number(day.slice(8))}
              </button>
            ) : (
              <span key={`pad-${i}`} />
            ),
          )}
        </div>
      </div>
    </BottomSheet>
  );
}

const PART_KEYS: Record<DayPart, string> = {
  morning: 'public.morning',
  afternoon: 'public.afternoon',
  evening: 'public.evening',
};

export function TimePicker({
  slots,
  isLoading,
  isToday,
  value,
  emptyText,
  onNextDay,
  onChange,
}: {
  slots?: AvailableSlot[];
  isLoading: boolean;
  isToday: boolean;
  value: string;
  emptyText: string;
  /** Jumps to the next open day; absent when there is none. */
  onNextDay?: () => void;
  onChange: (time: string) => void;
}) {
  const { t } = useTranslation('reservations');
  const anyFree = (slots ?? []).some((s) => s.available);

  return (
    <Question title={t('public.selectTime')}>
      {isLoading ? (
        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="status" aria-label={t('settings.loading')}>
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} className="h-12 animate-pulse rounded-xl bg-qr-line" />
          ))}
        </div>
      ) : !anyFree ? (
        <div className="rounded-2xl border border-dashed border-qr-line px-5 py-6">
          <p className="text-[17px]">{emptyText}</p>
          {onNextDay && (
            <button type="button" onClick={onNextDay} className="mt-2 flex h-11 items-center gap-1 font-semibold text-qr-accent">
              {t('public.tryNextDay')}
              <ChevronRight className="rtl-flip h-5 w-5" aria-hidden="true" />
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {groupSlots(slots ?? [], isToday).map((group) => (
            <div key={group.part}>
              <h3 className="mb-2 text-[15px] text-qr-muted">{t(PART_KEYS[group.part])}</h3>
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {group.slots.map((slot) => (
                  <button
                    key={slot.time}
                    type="button"
                    disabled={!slot.available}
                    aria-pressed={slot.time === value}
                    aria-label={slot.available ? slot.time : t('public.slotTaken', { time: slot.time })}
                    onClick={() => onChange(slot.time)}
                    className={cn(
                      chip(slot.time === value),
                      'h-12 text-[17px] disabled:border-transparent disabled:bg-transparent disabled:text-qr-muted disabled:line-through disabled:opacity-60',
                    )}
                  >
                    {slot.time}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Question>
  );
}
