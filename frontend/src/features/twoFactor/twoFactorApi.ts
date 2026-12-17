import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

export interface TwoFactorStatus {
  enabled: boolean;
  backupCodesLeft: number;
}
export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
  qrDataUrl: string;
}

const KEY = ['twoFactor'];

export const useTwoFactorStatus = () =>
  useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<TwoFactorStatus> => (await api.get('/auth/2fa')).data,
  });

export const useTwoFactorSetup = () =>
  useMutation({
    mutationFn: async (): Promise<TwoFactorSetup> => (await api.post('/auth/2fa/setup')).data,
  });

export const useTwoFactorEnable = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string): Promise<{ backupCodes: string[] }> =>
      (await api.post('/auth/2fa/enable', { code })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};

export const useTwoFactorDisable = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => (await api.post('/auth/2fa/disable', { code })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
};
