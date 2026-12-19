import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

export interface PushCampaign {
  id: string;
  title: string;
  body: string;
  status: 'SCHEDULED' | 'SENDING' | 'SENT' | 'CANCELLED';
  scheduledAt: string;
  sentAt: string | null;
  sentCount: number;
  failedCount: number;
}

export interface QuietSlot {
  dayOfWeek: number;
  hour: number;
  orders: number;
  nextAt: string;
}

export interface PushOverview {
  audience: number;
  campaigns: PushCampaign[];
  quietSlots: QuietSlot[];
  dailyLimit: number;
}

const KEY = ['push-campaigns'];

export const usePushOverview = (enabled: boolean) =>
  useQuery<PushOverview>({
    queryKey: KEY,
    queryFn: async () => (await api.get('/push-campaigns')).data,
    enabled,
    refetchInterval: (q) =>
      q.state.data?.campaigns.some((c) => c.status === 'SENDING') ? 3000 : false,
  });

export const useCreatePushCampaign = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: { title: string; body: string; scheduledAt?: string }) =>
      (await api.post<PushCampaign>('/push-campaigns', body)).data,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      // A "send now" finishes in the background; refresh once it likely has.
      setTimeout(() => void qc.invalidateQueries({ queryKey: KEY }), 2500);
    },
  });
};

export const useCancelPushCampaign = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => (await api.delete(`/push-campaigns/${id}`)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: KEY }),
  });
};
