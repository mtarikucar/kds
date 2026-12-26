import { useQuery, useMutation } from '@tanstack/react-query';
import axios from 'axios';
import type {
  Reservation,
  ReservationSettings,
  AvailableSlot,
  AvailableTable,
  CreateReservationDto,
} from '../../types';
import type { GuestVenue } from '../venue-view/types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const publicApi = axios.create({
  baseURL: API_URL,
});

// ----------------------------------------------------------------------
// Error classification — turn opaque axios rejections into stable codes
// the public flow can map to translated, actionable copy. The backend
// speaks English exception messages (NestJS BadRequest/Conflict); we
// match on stable substrings + HTTP status so a guest never sees a raw
// server string or (the audit's top finding) a silent no-op.
// ----------------------------------------------------------------------

function extractError(error: unknown): { status?: number; message: string } {
  if (axios.isAxiosError(error)) {
    const status = error.response?.status;
    const raw = (error.response?.data as { message?: string | string[] } | undefined)?.message;
    const message = Array.isArray(raw)
      ? raw.join(' ')
      : typeof raw === 'string'
        ? raw
        : '';
    return { status, message };
  }
  return { message: error instanceof Error ? error.message : '' };
}

export type CreateReservationErrorCode =
  | 'tableTaken'
  | 'slotFull'
  | 'duplicate'
  | 'tooSoon'
  | 'rateLimited'
  | 'generic';

/**
 * Classify a failed public-create. `isConflict` marks the codes a guest
 * can recover from by re-picking a time (the table/slot filled while they
 * were booking) — those get the "refresh times" affordance.
 */
export function classifyCreateReservationError(error: unknown): {
  code: CreateReservationErrorCode;
  isConflict: boolean;
} {
  const { status, message } = extractError(error);
  if (status === 429) return { code: 'rateLimited', isConflict: false };
  const m = message.toLowerCase();
  if (m.includes('already reserved')) return { code: 'tableTaken', isConflict: true };
  if (m.includes('fully booked') || m.includes('no free table') || m.includes('no table can seat'))
    return { code: 'slotFull', isConflict: true };
  if (m.includes('too soon') || m.includes('in the past') || m.includes('past dates'))
    return { code: 'tooSoon', isConflict: true };
  if (m.includes('already have a reservation'))
    return { code: 'duplicate', isConflict: false };
  return { code: 'generic', isConflict: false };
}

const CREATE_ERROR_KEYS: Record<CreateReservationErrorCode, string> = {
  tableTaken: 'public.errorTableTaken',
  slotFull: 'public.errorSlotFull',
  duplicate: 'public.errorDuplicate',
  tooSoon: 'public.errors.tooSoon',
  rateLimited: 'public.errorRateLimited',
  generic: 'public.errorGeneric',
};

export function createReservationErrorKey(code: CreateReservationErrorCode): string {
  return CREATE_ERROR_KEYS[code];
}

export type CancelReservationErrorCode =
  | 'deadline'
  | 'disabled'
  | 'cannotCancel'
  | 'rateLimited'
  | 'generic';

/** Classify a failed cancel so the lookup modal can explain WHY inline. */
export function classifyCancelError(error: unknown): CancelReservationErrorCode {
  const { status, message } = extractError(error);
  if (status === 429) return 'rateLimited';
  const m = message.toLowerCase();
  if (m.includes('deadline')) return 'deadline';
  if (m.includes('not allowed')) return 'disabled';
  if (m.includes('cannot be cancelled')) return 'cannotCancel';
  return 'generic';
}

const CANCEL_ERROR_KEYS: Record<CancelReservationErrorCode, string> = {
  deadline: 'lookup.deadlinePassed',
  disabled: 'lookup.cancelDisabled',
  cannotCancel: 'lookup.cannotCancel',
  rateLimited: 'lookup.tempError',
  generic: 'lookup.cancelError',
};

export function cancelReservationErrorKey(code: CancelReservationErrorCode): string {
  return CANCEL_ERROR_KEYS[code];
}

/**
 * A lookup failing 429/5xx (or a transport error the throttle/server threw)
 * is TEMPORARY — the reservation may well exist. Only a definitive 4xx
 * (404 not-found, 400 bad verification) means "no such reservation". This
 * keeps a rate-limited guest from being falsely told their booking is gone.
 */
export function classifyLookupError(error: unknown): 'notFound' | 'temporary' {
  const { status } = extractError(error);
  if (status === 429 || (status !== undefined && status >= 500)) return 'temporary';
  return 'notFound';
}

/** What the public page needs: the booking rules plus the restaurant's look. */
export interface PublicReservationSettings extends Partial<ReservationSettings> {
  needsApproval?: boolean;
  /** Guests may pick their table in 3D. */
  tablePicker3d?: boolean;
  /** `YYYY-MM-DD` at the restaurant. */
  today?: string;
  restaurant?: {
    name: string;
    logoUrl: string | null;
    primaryColor: string | null;
    secondaryColor: string | null;
    backgroundColor: string | null;
    fontFamily: string | null;
  };
}

/** A booking as its own guest sees it. */
export type GuestReservation = Pick<
  Reservation,
  | 'id'
  | 'reservationNumber'
  | 'status'
  | 'date'
  | 'startTime'
  | 'endTime'
  | 'guestCount'
  | 'customerName'
> & {
  notes?: string | null;
  rejectionReason?: string | null;
  branchId?: string;
  cancellable?: boolean;
};

/** The guest types whichever contact they booked with into one field. */
const contactParam = (contact: string, phoneKey: string, emailKey: string) =>
  contact.includes('@') ? { [emailKey]: contact.trim() } : { [phoneKey]: contact.trim() };

export const usePublicReservationSettings = (tenantId: string) => {
  return useQuery<PublicReservationSettings>({
    queryKey: ['publicReservationSettings', tenantId],
    queryFn: async () => {
      const response = await publicApi.get(`/public/reservations/${tenantId}/settings`);
      return response.data;
    },
    enabled: !!tenantId,
  });
};

export interface PublicBranch {
  id: string;
  name: string;
  address?: string | null;
  phone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  largestTable?: number | null;
}

/** Bookable (active) branches for the public branch picker. */
export const usePublicBranches = (tenantId: string) => {
  return useQuery<PublicBranch[]>({
    queryKey: ['publicBranches', tenantId],
    queryFn: async () => {
      const response = await publicApi.get(`/public/reservations/${tenantId}/branches`);
      return response.data;
    },
    enabled: !!tenantId,
  });
};

export const useAvailableSlots = (
  tenantId: string,
  date: string,
  guestCount?: number,
  branchId?: string,
) => {
  return useQuery<AvailableSlot[]>({
    queryKey: ['availableSlots', tenantId, date, guestCount, branchId],
    queryFn: async () => {
      const response = await publicApi.get(`/public/reservations/${tenantId}/available-slots`, {
        params: { date, guestCount, branchId },
      });
      return response.data;
    },
    enabled: !!tenantId && !!date,
  });
};

export const useAvailableTables = (
  tenantId: string,
  date: string,
  startTime: string,
  endTime: string,
  guestCount?: number,
  branchId?: string,
) => {
  return useQuery<AvailableTable[]>({
    queryKey: ['availableTables', tenantId, date, startTime, endTime, guestCount, branchId],
    queryFn: async () => {
      const response = await publicApi.get(`/public/reservations/${tenantId}/tables`, {
        params: { date, startTime, endTime, guestCount, branchId },
      });
      return response.data;
    },
    enabled: !!tenantId && !!date && !!startTime && !!endTime,
  });
};

/** What there is to see of a branch while picking a table. */
export const usePublicVenue = (tenantId: string, branchId: string | undefined, enabled: boolean) =>
  useQuery<GuestVenue>({
    queryKey: ['publicVenue', tenantId, branchId],
    queryFn: async () =>
      (await publicApi.get(`/public/reservations/${tenantId}/venue`, { params: { branchId } })).data,
    enabled: enabled && !!tenantId,
    staleTime: 5 * 60_000,
  });

export const useCreatePublicReservation = () => {
  // No toast: the page shows the failure where the guest is looking, with the
  // way out next to it.
  return useMutation({
    mutationFn: async ({ tenantId, data }: { tenantId: string; data: CreateReservationDto }) => {
      const response = await publicApi.post(`/public/reservations/${tenantId}`, data);
      return response.data as GuestReservation;
    },
  });
};

export const useLookupReservation = () => {
  return useMutation({
    mutationFn: async ({
      tenantId,
      contact,
      reservationNumber,
    }: {
      tenantId: string;
      contact: string;
      reservationNumber: string;
    }) => {
      const response = await publicApi.get(`/public/reservations/${tenantId}/lookup`, {
        params: { ...contactParam(contact, 'phone', 'email'), reservationNumber },
      });
      return response.data as GuestReservation;
    },
  });
};

export const useCancelPublicReservation = () => {
  return useMutation({
    mutationFn: async ({
      tenantId,
      id,
      contact,
      reservationNumber,
    }: {
      tenantId: string;
      id: string;
      contact: string;
      reservationNumber: string;
    }) => {
      const response = await publicApi.patch(`/public/reservations/${tenantId}/${id}/cancel`, {
        ...contactParam(contact, 'customerPhone', 'customerEmail'),
        reservationNumber,
      });
      return response.data as GuestReservation;
    },
  });
};
