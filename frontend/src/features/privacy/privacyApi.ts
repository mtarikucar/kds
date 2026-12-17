import { useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';

/** Saves a JSON response from the API as a file (auth header included). */
async function downloadJson(path: string, fallbackName: string) {
  const res = await api.get(path, { responseType: 'blob' });
  const disposition: string = res.headers?.['content-disposition'] ?? '';
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(res.data as Blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const downloadCustomerData = (customerId: string) =>
  downloadJson(`/privacy/customers/${customerId}/export`, 'musteri-verileri.json');

export const downloadBusinessData = () =>
  downloadJson('/privacy/business-export', 'hummytummy-verileri.json');

export const useAnonymizeCustomer = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (customerId: string) =>
      (await api.post(`/privacy/customers/${customerId}/anonymize`)).data,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['customer'] });
    },
  });
};

export const useRequestClosure = () =>
  useMutation({
    mutationFn: async (body: { password: string; reason?: string }) =>
      (await api.post('/privacy/close-account', body)).data,
  });
