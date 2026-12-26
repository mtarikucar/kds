import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../lib/api';
import { useBranchScopeStore } from '../../store/branchScopeStore';
import type { ScanSpot, ScanView, VenueView } from './types';

const byNumber = new Intl.Collator(undefined, { numeric: true });
/** Table 2 before table 10. */
const inOrder = (view: VenueView): VenueView => ({
  ...view,
  tables: [...view.tables].sort((a, b) => byNumber.compare(a.number, b.number)),
});

const key = (branchId: string | null) => ['venueView', branchId];

export const useVenueView = () => {
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useQuery({
    queryKey: key(branchId),
    enabled: !!branchId,
    queryFn: async () => (await api.get<VenueView>('/venue-view')).data,
    select: inOrder,
  });
};

/** Every change answers with the whole of it. */
function useChange<T>(send: (input: T) => Promise<{ data: VenueView }>) {
  const client = useQueryClient();
  const branchId = useBranchScopeStore((s) => s.branchId);
  return useMutation({
    mutationFn: async (input: T) => (await send(input)).data,
    onSuccess: (view) => client.setQueryData(key(branchId), view),
  });
}

const form = (name: string, file: Blob, fileName: string) => {
  const body = new FormData();
  body.append(name, file, fileName);
  return body;
};
const multipart = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 10 * 60_000 };

export const useUploadScan = () =>
  useChange((file: Blob) => api.post<VenueView>('/venue-view/scan', form('file', file, 'scan.spz'), multipart));

export interface ScanChanges {
  flipped?: boolean;
  /** null: back to the first look over all of it. */
  start?: ScanView | null;
  spots?: ScanSpot[];
  isPublished?: boolean;
}
export const useUpdateScan = () => useChange((dto: ScanChanges) => api.patch<VenueView>('/venue-view/scan', dto));

export const useDeleteScan = () => useChange(() => api.delete<VenueView>('/venue-view/scan'));

export const useUploadViewPhoto = () =>
  useChange(({ tableId, file }: { tableId: string; file: File }) =>
    api.post<VenueView>(`/venue-view/tables/${tableId}/photo`, form('image', file, file.name), multipart),
  );

export const useDeleteViewPhoto = () =>
  useChange((tableId: string) => api.delete<VenueView>(`/venue-view/tables/${tableId}/photo`));
