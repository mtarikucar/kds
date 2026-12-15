import { useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api';

export interface CallerEvent {
  id: string;
  tenantId: string;
  providerId: string;
  callId: string;
  kind: 'incoming' | 'answered' | 'ended' | 'missed';
  e164: string | null;
  customerId: string | null;
  durationMs: number | null;
  occurredAt: string;
}

export const callerKeys = {
  recent: ['caller', 'recent'] as const,
};

export const useListCallerEvents = (limit = 50) =>
  useQuery({
    queryKey: [...callerKeys.recent, limit],
    queryFn: async (): Promise<CallerEvent[]> => {
      const r = await api.get('/v1/caller/recent', { params: { limit } });
      return r.data;
    },
    refetchInterval: 10_000,
  });

// ── Live popup + settings ───────────────────────────────────────────────

export interface IncomingCall {
  callerEventId: string;
  callId: string;
  providerId: string;
  kind: 'incoming' | 'answered' | 'ended' | 'missed';
  phone: string | null;
  occurredAt: string;
  customer: { id: string; name: string; address: string | null; notes: string | null } | null;
  orderCount: number;
  recentOrders: Array<{ id: string; orderNumber: string; finalAmount: string; createdAt: string; type: string }>;
}

/** Tell the server which order was taken on a call (best-effort). */
export const linkCallToOrder = (callerEventId: string, orderId: string) =>
  api.post(`/v1/caller/events/${callerEventId}/order`, { orderId }).catch(() => undefined);

export const callerSettingsKey = ['caller', 'settings'] as const;

export const useCallerSettings = (enabled = true) =>
  useQuery({
    queryKey: callerSettingsKey,
    queryFn: async (): Promise<{ configured: boolean; rotatedAt: string | null }> =>
      (await api.get('/v1/caller/settings')).data,
    enabled,
  });

export const rotateCallerToken = async (): Promise<{ token: string }> =>
  (await api.post('/v1/caller/settings/rotate')).data;

export const sendTestCall = async (phone: string) =>
  (await api.post('/v1/caller/local-call', { phone, test: true })).data;
