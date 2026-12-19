import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

export interface StampBonusWindow {
  daysOfWeek: number[];
  startTime: string;
  endTime: string;
  multiplier: number;
}

export interface StampCardSettings {
  enabled: boolean;
  stampsRequired: number;
  rewardLabel: string;
  productIds: string[];
  categoryIds: string[];
  maxStampsPerOrder: number;
  bonusWindows: StampBonusWindow[];
}

export interface StampCardView {
  enabled: boolean;
  stampsRequired: number;
  rewardLabel: string;
  stamps: number;
  rewardsAvailable: number;
  progress: number;
  bonusMultiplier: number;
  bonusWindows: StampBonusWindow[];
}

export interface StaffCardLookup {
  customer: { id: string; name: string; phone: string | null; code: string };
  card: StampCardView;
}

export const useStampCardSettings = (enabled = true) =>
  useQuery<StampCardSettings>({
    queryKey: ['stamp-card-settings'],
    queryFn: async () => (await api.get('/stamp-card/settings')).data,
    enabled,
    staleTime: 60_000,
  });

export const useSaveStampCardSettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: StampCardSettings) =>
      (await api.put('/stamp-card/settings', v)).data as StampCardSettings,
    onSuccess: (data) => qc.setQueryData(['stamp-card-settings'], data),
  });
};

export const lookupStampCard = async (code: string) =>
  (await api.get<StaffCardLookup>(`/stamp-card/cards/${encodeURIComponent(code)}`)).data;

export const addStamps = async (code: string, count: number) =>
  (
    await api.post<{ added: number; multiplier: number; card: StampCardView }>(
      `/stamp-card/cards/${encodeURIComponent(code)}/stamps`,
      { count },
    )
  ).data;

export const redeemStampReward = async (code: string) =>
  (
    await api.post<{ redeemed: string; card: StampCardView }>(
      `/stamp-card/cards/${encodeURIComponent(code)}/redeem`,
    )
  ).data;

// ---------------------------------------------------------------- wheel

export interface WheelSlice {
  label: string;
  weight: number;
  win: boolean;
}

export interface WheelSettings {
  enabled: boolean;
  slices: WheelSlice[];
  cooldownDays: number;
  validDays: number;
}

export interface WheelPrize {
  code: string;
  prizeLabel: string;
  customerName: string;
  status: 'ISSUED' | 'REDEEMED' | 'EXPIRED' | 'NONE';
  expiresAt: string | null;
  redeemedAt: string | null;
}

export const useWheelSettings = (enabled = true) =>
  useQuery<WheelSettings>({
    queryKey: ['wheel-settings'],
    queryFn: async () => (await api.get('/wheel/settings')).data,
    enabled,
    staleTime: 60_000,
  });

export const useSaveWheelSettings = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: WheelSettings) => (await api.put('/wheel/settings', v)).data as WheelSettings,
    onSuccess: (data) => qc.setQueryData(['wheel-settings'], data),
  });
};

export const lookupWheelPrize = async (code: string) =>
  (await api.get<WheelPrize>(`/wheel/prizes/${encodeURIComponent(code)}`)).data;

export const redeemWheelPrize = async (code: string) =>
  (await api.post<WheelPrize>(`/wheel/prizes/${encodeURIComponent(code)}/redeem`)).data;
