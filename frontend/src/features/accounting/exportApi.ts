import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { useBranchScopeStore } from '../../store/branchScopeStore';

export interface ExportRange {
  startDate: string;
  endDate: string;
}

export type ExportFormat = 'luca' | 'general';

export interface ExportPreview {
  vouchers: number;
  lucaFiles: number;
  kinds: { kind: string; records: number; amount: number }[];
  warnings: { code: string; records: number; amount: number }[];
}

export interface AccountCodes {
  codes: Record<string, string>;
  defaults: Record<string, string>;
}

export const useExportPreview = (range: ExportRange, enabled: boolean) => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery<ExportPreview>({
    queryKey: ['accountingExport', branchId, range.startDate, range.endDate],
    queryFn: async () =>
      (await api.get('/accounting-export/preview', { params: range })).data,
    enabled,
  });
};

export const fetchExportFile = async (
  params: ExportRange & { format: ExportFormat; part?: number },
): Promise<Blob> =>
  (await api.get('/accounting-export/file', { params, responseType: 'blob' }))
    .data;

export const useAccountCodes = () =>
  useQuery<AccountCodes>({
    queryKey: ['accountingExportCodes'],
    queryFn: async () => (await api.get('/accounting-export/account-codes')).data,
  });

export const useSaveAccountCodes = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (codes: Record<string, string>): Promise<AccountCodes> =>
      (await api.patch('/accounting-export/account-codes', { codes })).data,
    onSuccess: (data) => qc.setQueryData(['accountingExportCodes'], data),
  });
};
