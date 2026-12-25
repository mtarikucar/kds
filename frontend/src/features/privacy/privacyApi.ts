import { useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { saveBlob } from '../../lib/saveBlob';

/** Saves a JSON response from the API as a file (auth header included). */
async function downloadJson(path: string, fallbackName: string) {
  const res = await api.get(path, { responseType: 'blob' });
  const disposition: string = res.headers?.['content-disposition'] ?? '';
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
  await saveBlob(res.data as Blob, name);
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
