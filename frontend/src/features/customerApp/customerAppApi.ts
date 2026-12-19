import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

export interface CustomerAppSettings {
  enabled: boolean;
  name: string;
  shortName: string;
  themeColor: string;
  backgroundColor: string;
  shortcuts: { orders: boolean; loyalty: boolean };
  publishedAt: string | null;
  restaurantName: string;
  hasIcon: boolean;
}

const KEY = ['customer-app'];

export const useCustomerAppSettings = () =>
  useQuery<CustomerAppSettings>({
    queryKey: KEY,
    queryFn: async () => (await api.get('/customer-app')).data,
  });

export const useSaveCustomerApp = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      body: Pick<CustomerAppSettings, 'enabled' | 'name' | 'shortName' | 'themeColor' | 'backgroundColor' | 'shortcuts'>,
    ) => (await api.put<CustomerAppSettings>('/customer-app', body)).data,
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
};

export const useUploadAppIcon = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const fd = new FormData();
      fd.append('icon', file);
      return (
        await api.post<CustomerAppSettings>('/customer-app/icon', fd, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      ).data;
    },
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
};

export const useRemoveAppIcon = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => (await api.delete<CustomerAppSettings>('/customer-app/icon')).data,
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
};
