import { Suspense, lazy, useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { SettingsDivider } from '../../components/settings/SettingsSection';
import { SettingsToggle } from '../../components/settings/SettingsToggle';
import { getApiErrorMessage } from '../../lib/api-error';
import { useFloorPlan } from '../floor-plan/floorPlanApi';
import { menuImageUrl } from '../qr-menu/imageUrl';
import { SCAN_ENDINGS, ScanError, prepareScan } from './prepareScan';
import type { VenueViewTable } from './types';
import {
  useDeleteScan,
  useDeleteViewPhoto,
  useUpdateScan,
  useUploadScan,
  useUploadViewPhoto,
  useVenueView,
} from './venueViewApi';

const ScanEditor = lazy(() => import('./ScanEditor'));

const MAX_PHOTO_BYTES = 15 * 1024 * 1024;
const button =
  'inline-flex min-h-11 cursor-pointer items-center rounded-btn bg-slate-100 px-4 text-sm font-semibold text-slate-900 hover:bg-slate-200 focus-within:ring-2 focus-within:ring-primary-500 disabled:opacity-50';
const quiet =
  'inline-flex min-h-11 items-center rounded-btn px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50';

function Row({ title, text, children }: { title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="px-1 py-3">
      <p className="text-sm font-medium text-slate-900">{title}</p>
      <p className="mt-0.5 text-sm text-slate-500">{text}</p>
      {children}
    </div>
  );
}

/** What guests of this branch see when they pick a table: plan, scan, photos of the view. */
export default function VenueViewSettings() {
  const { t } = useTranslation('reservations');
  const { data: plan } = useFloorPlan();
  const { data: view } = useVenueView();
  const uploadScan = useUploadScan();
  const updateScan = useUpdateScan();
  const deleteScan = useDeleteScan();
  const [work, setWork] = useState<'scanPreparing' | 'scanSending' | null>(null);
  const [marking, setMarking] = useState(false);
  const scanInput = useRef<HTMLInputElement>(null);

  if (!plan || !view) return null;
  const { scan, tables } = view;
  const planReady = plan.zones.some((z) => z.tables.length > 0);
  const failed = (e: unknown) => toast.error(getApiErrorMessage(e, t('view3d.failed')));

  const takeScan = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || (scan?.spots.length && !window.confirm(t('view3d.scanReplaceSure')))) return;
    try {
      setWork('scanPreparing');
      const ready = await prepareScan(file);
      setWork('scanSending');
      await uploadScan.mutateAsync(ready);
      setMarking(true);
    } catch (error) {
      if (error instanceof ScanError)
        toast.error(t({ type: 'view3d.errType', unreadable: 'view3d.errUnreadable', tooLarge: 'view3d.errTooLarge' }[error.problem]));
      else failed(error);
    } finally {
      setWork(null);
    }
  };

  return (
    <>
      <SettingsDivider />
      <Row title={t(planReady ? 'view3d.planReady' : 'view3d.planMissing')} text={t(planReady ? 'view3d.planReadyDesc' : 'view3d.planMissingDesc')}>
        <Link to="/admin/tables" className={`${button} mt-3`}>
          {t('view3d.planOpen')}
        </Link>
      </Row>

      <SettingsDivider />
      <Row title={t('view3d.scanTitle')} text={t('view3d.scanDesc')}>
        {!scan && <p className="mt-2 text-sm text-slate-500">{t('view3d.scanTips')}</p>}
        {scan && (
          <p className="mt-2 text-sm font-medium text-slate-900">
            {t(scan.isPublished ? 'view3d.scanLive' : 'view3d.scanHidden', { count: scan.spots.length })}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          {scan && (
            <button type="button" className={button} disabled={!!work} onClick={() => setMarking(true)}>
              {t('view3d.scanMark')}
            </button>
          )}
          <button type="button" className={scan ? quiet : button} disabled={!!work} onClick={() => scanInput.current?.click()}>
            {t(work ? `view3d.${work}` : scan ? 'view3d.scanChange' : 'view3d.scanAdd')}
          </button>
          <input
            ref={scanInput}
            type="file"
            // Phones do not know these endings and would grey the files out.
            accept={/Android|iPhone|iPad/.test(navigator.userAgent) ? undefined : SCAN_ENDINGS.join(',')}
            className="hidden"
            data-testid="scan-file"
            onChange={takeScan}
          />
          {scan && (
            <button
              type="button"
              className={quiet}
              disabled={!!work || deleteScan.isPending}
              onClick={() => window.confirm(t('view3d.scanDeleteSure')) && deleteScan.mutate(undefined, { onError: failed })}
            >
              {t('view3d.scanDelete')}
            </button>
          )}
        </div>
        {scan && scan.spots.length > 0 && (
          <SettingsToggle
            label={t('view3d.publish')}
            checked={scan.isPublished}
            onChange={(isPublished) => updateScan.mutate({ isPublished }, { onError: failed })}
          />
        )}
      </Row>

      {tables.length > 0 && (
        <>
          <SettingsDivider />
          <Row title={t('view3d.photosTitle')} text={t('view3d.photosDesc')}>
            <ul className="mt-3 grid max-h-[26rem] gap-2 overflow-y-auto sm:grid-cols-2">
              {tables.map((table) => (
                <PhotoRow key={table.id} table={table} />
              ))}
            </ul>
          </Row>
        </>
      )}

      {marking && scan && (
        <Suspense fallback={null}>
          <ScanEditor scan={scan} tables={tables} onClose={() => setMarking(false)} />
        </Suspense>
      )}
    </>
  );
}

function PhotoRow({ table }: { table: VenueViewTable }) {
  const { t } = useTranslation('reservations');
  const upload = useUploadViewPhoto();
  const remove = useDeleteViewPhoto();
  const input = useRef<HTMLInputElement>(null);
  const busy = upload.isPending || remove.isPending;
  const failed = (e: unknown) => toast.error(getApiErrorMessage(e, t('view3d.failed')));

  const take = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_PHOTO_BYTES) return void toast.error(t('view3d.photoTooLarge'));
    upload.mutate({ tableId: table.id, file }, { onError: failed });
  };

  return (
    <li className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
      {table.viewPhotoUrl ? (
        <img src={menuImageUrl(table.viewPhotoUrl)!} alt={t('view3d.photoOf', { number: table.number })} className="h-12 w-16 shrink-0 rounded object-cover" />
      ) : (
        <span className="h-12 w-16 shrink-0 rounded bg-slate-100" aria-hidden="true" />
      )}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-slate-900">
          {t('public.table')} {table.number}
        </p>
        <p className="truncate text-sm text-slate-500">{table.zoneName}</p>
      </div>
      <div className="flex shrink-0">
        <button type="button" className={quiet} disabled={busy} onClick={() => input.current?.click()}>
          {t(upload.isPending ? 'view3d.scanSending' : table.viewPhotoUrl ? 'view3d.photoChange' : 'view3d.photoAdd')}
        </button>
        {table.viewPhotoUrl && (
          <button type="button" className={quiet} disabled={busy} onClick={() => remove.mutate(table.id, { onError: failed })}>
            {t('view3d.photoDelete')}
          </button>
        )}
      </div>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={take} />
    </li>
  );
}
