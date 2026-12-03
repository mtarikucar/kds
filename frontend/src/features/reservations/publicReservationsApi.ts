import { useQuery, useMutation } from '@tanstack/react-query';
import axios from 'axios';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import { mapPublicSubmitError } from './public/utils';
import type {
  Reservation,
  ReservationSettings,
  AvailableSlot,
  AvailableTable,
  CreateReservationDto,
} from '../../types';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3000/api';

const publicApi = axios.create({
  baseURL: API_URL,
});

export const usePublicReservationSettings = (tenantId: string) => {
  return useQuery<Partial<ReservationSettings>>({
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

export const useCreatePublicReservation = () => {
  return useMutation({
    mutationFn: async ({ tenantId, data }: { tenantId: string; data: CreateReservationDto }) => {
      const response = await publicApi.post(`/public/reservations/${tenantId}`, data);
      return response.data as Reservation;
    },
    // Submit failures used to be 100% silent (audit top finding): toast a
    // localized message here; the wizard container additionally renders an
    // inline alert + recovery CTA on the review step from the same mapping.
    onError: (error) => {
      toast.error(i18n.t(`reservations:${mapPublicSubmitError(error).messageKey}`));
    },
  });
};

export const useLookupReservation = () => {
  return useMutation({
    mutationFn: async ({ tenantId, phone, reservationNumber }: { tenantId: string; phone: string; reservationNumber: string }) => {
      const response = await publicApi.get(`/public/reservations/${tenantId}/lookup`, {
        params: { phone, reservationNumber },
      });
      return response.data as Reservation;
    },
  });
};

export const useCancelPublicReservation = () => {
  return useMutation({
    mutationFn: async ({
      tenantId,
      id,
      customerPhone,
      reservationNumber,
    }: {
      tenantId: string;
      id: string;
      customerPhone: string;
      reservationNumber: string;
    }) => {
      const response = await publicApi.patch(
        `/public/reservations/${tenantId}/${id}/cancel`,
        { customerPhone, reservationNumber },
      );
      return response.data as Reservation;
    },
  });
};
