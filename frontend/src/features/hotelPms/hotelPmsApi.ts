import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import i18n from '../../i18n/config';
import { api } from '../../lib/api';
import { getApiErrorMessage } from '../../lib/api-error';

export interface InHouseGuest {
  roomId: number | string;
  roomNumber: string;
  reservationRef: string;
  guestName: string;
}

export interface HotelPmsSettings {
  provider: 'hotelrunner';
  enabled: boolean;
  hrId: string;
  posId: string;
  hasToken: boolean;
  departmentId: string;
  revenueAccountId: string;
  lastSyncedAt: string | null;
}

export interface SaveHotelPmsSettings {
  hrId: string;
  posId: string;
  token?: string;
  departmentId?: string;
  revenueAccountId?: string;
  enabled?: boolean;
}

export interface HotelRunnerCode {
  id: string;
  name: string;
  type?: string;
  typeCode?: string;
}

export interface PmsPosting {
  id: string;
  orderId: string;
  paymentId: string | null;
  transactionId: string;
  roomNumber: string | null;
  guestName: string | null;
  amount: string | number;
  status: 'POSTED' | 'CANCELLED' | 'CANCEL_FAILED';
  lastError: string | null;
  createdAt: string;
}

export const hotelPmsKeys = {
  status: ['hotel-pms', 'status'] as const,
  inHouse: ['hotel-pms', 'in-house'] as const,
  settings: ['hotel-pms', 'settings'] as const,
  postings: ['hotel-pms', 'postings'] as const,
};

export const useHotelPmsStatus = () =>
  useQuery({
    queryKey: hotelPmsKeys.status,
    queryFn: async () => (await api.get('/v1/hotel-pms/status')).data as { enabled: boolean },
    staleTime: 5 * 60_000,
  });

export const useInHouseGuests = (enabled: boolean) =>
  useQuery({
    queryKey: hotelPmsKeys.inHouse,
    queryFn: async () => (await api.get('/v1/hotel-pms/in-house')).data as InHouseGuest[],
    enabled,
    staleTime: 30_000,
    retry: false,
  });

export const useHotelPmsSettings = () =>
  useQuery({
    queryKey: hotelPmsKeys.settings,
    queryFn: async () => (await api.get('/v1/hotel-pms/settings')).data as HotelPmsSettings,
  });

export const useSaveHotelPmsSettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: SaveHotelPmsSettings) =>
      (await api.put('/v1/hotel-pms/settings', input)).data as HotelPmsSettings,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hotel-pms'] });
      toast.success(i18n.t('settings:hotelPms.saved'));
    },
    onError: (e) => toast.error(getApiErrorMessage(e, i18n.t('settings:hotelPms.saveFailed'))),
  });
};

/** Fetching codes doubles as the connection test. */
export const useHotelPmsCodes = () =>
  useMutation({
    mutationFn: async () =>
      (await api.get('/v1/hotel-pms/codes')).data as {
        departments: HotelRunnerCode[];
        revenueAccounts: HotelRunnerCode[];
      },
    onError: (e) => toast.error(getApiErrorMessage(e, i18n.t('settings:hotelPms.testFailed'))),
  });

export const useHotelPmsPostings = (enabled: boolean) =>
  useQuery({
    queryKey: hotelPmsKeys.postings,
    queryFn: async () => (await api.get('/v1/hotel-pms/postings')).data as PmsPosting[],
    enabled,
  });

export const useRetryPmsCancel = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      (await api.post(`/v1/hotel-pms/postings/${id}/retry-cancel`)).data as PmsPosting,
    onSuccess: () => qc.invalidateQueries({ queryKey: hotelPmsKeys.postings }),
    onError: (e) => toast.error(getApiErrorMessage(e, i18n.t('settings:hotelPms.cancelFailed'))),
  });
};
