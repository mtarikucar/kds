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

// ---- Buying a domain through HummyTummy (domain_registration add-on) ----

export interface RegisteredDomainView {
  domain: string | null;
  status: 'NONE' | 'RESERVED' | 'REGISTERING' | 'REGISTERED' | 'FAILED';
  error: string | null;
  registeredAt: string | null;
  expiresAt: string | null;
  autoRenew: boolean;
  paid: boolean;
  providerReady: boolean;
  tlds: string[];
  priceCents: number | null;
}

export interface DomainSearchResult {
  domain: string;
  available: boolean;
  reason?: 'taken' | 'premium' | 'unsupported' | 'too_expensive';
}

const REG_KEY = ['custom-domain', 'registration'];

export const useRegisteredDomain = () =>
  useQuery<RegisteredDomainView>({
    queryKey: REG_KEY,
    queryFn: async () => (await api.get('/custom-domain/registration')).data,
    refetchInterval: (q) => (q.state.data?.status === 'REGISTERING' ? 15_000 : false),
  });

export const useSearchDomains = () =>
  useMutation({
    mutationFn: async (q: string) =>
      (await api.get<DomainSearchResult[]>('/custom-domain/registration/search', { params: { q } }))
        .data,
  });

export const useReserveDomain = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (domain: string) =>
      (await api.post<RegisteredDomainView>('/custom-domain/registration/reserve', { domain })).data,
    onSuccess: (d) => {
      qc.setQueryData(REG_KEY, d);
      // A paid pick connects the domain at once.
      void qc.invalidateQueries({ queryKey: KEY, exact: true });
    },
  });
};

export const useReleaseDomain = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await api.delete<RegisteredDomainView>('/custom-domain/registration')).data,
    onSuccess: (d) => qc.setQueryData(REG_KEY, d),
  });
};
