import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

export interface DnsRecord {
  type: string;
  name: string;
  value: string;
  purpose: 'route' | 'verify';
}

export interface CustomDomainView {
  domain: string | null;
  status: 'NONE' | 'PENDING' | 'ACTIVE' | 'FAILED';
  records: DnsRecord[];
  error: string | null;
  checkedAt: string | null;
  apexLike: boolean;
  providerReady: boolean;
  target: string;
}

const KEY = ['custom-domain'];

export const useCustomDomain = () =>
  useQuery<CustomDomainView>({
    queryKey: KEY,
    queryFn: async () => (await api.get('/custom-domain')).data,
    // While DNS is propagating, keep asking (the server re-checks at most
    // every 30 s).
    refetchInterval: (q) => (q.state.data?.status === 'PENDING' ? 30_000 : false),
  });

export const useSetCustomDomain = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (domain: string) =>
      (await api.put<CustomDomainView>('/custom-domain', { domain })).data,
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
};

export const useCheckCustomDomain = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.post<CustomDomainView>('/custom-domain/check')).data,
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
};

export const useRemoveCustomDomain = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.delete<CustomDomainView>('/custom-domain')).data,
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
};
