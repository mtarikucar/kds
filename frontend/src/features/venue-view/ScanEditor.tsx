import { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Check, Eye, X } from 'lucide-react';
import { toast } from 'sonner';
import { getApiErrorMessage } from '../../lib/api-error';
import { cn } from '../../lib/utils';
import ScanView, { type ScanHandle } from './ScanView';
import type { Point, ScanSpot, VenueScan, VenueViewTable } from './types';
import { useUpdateScan } from './venueViewApi';

const tool = 'min-h-11 rounded-btn bg-white px-4 text-sm font-semibold text-slate-900 shadow-sm hover:bg-slate-50';

/** The restaurant shows where its tables are in the scan, and where a visit starts. */
export default function ScanEditor({ scan, tables, onClose }: { scan: VenueScan; tables: VenueViewTable[]; onClose: () => void }) {
  const { t } = useTranslation('reservations');
  const update = useUpdateScan();
  const stage = useRef<ScanHandle>(null);
  const [spots, setSpots] = useState<ScanSpot[]>(scan.spots);
  const [start, setStart] = useState(scan.start);
  const [flipped, setFlipped] = useState(scan.flipped);
  const [published, setPublished] = useState(scan.isPublished);
  const [picked, setPicked] = useState<string | null>(null);
  const [changed, setChanged] = useState(false);

  const table = tables.find((x) => x.id === picked);
  const spot = spots.find((s) => s.tableId === picked);
  const pins = useMemo(
    () => tables.map((x) => ({ tableId: x.id, number: x.number, label: `${t('public.table')} ${x.number}` })),
    [tables, t],
  );
  const change = <T,>(set: (value: T) => void, value: T) => {
    set(value);
    setChanged(true);
  };

  const put = (at: Point) => {
    if (!picked) return;
    // Its view stays: it is a place of its own.
    change(setSpots, [...spots.filter((s) => s.tableId !== picked), { ...spot, tableId: picked, at }]);
  };
  const close = () => {
    if (!changed || window.confirm(t('view3d.unsaved'))) onClose();
  };
  const save = async () => {
    try {
      await update.mutateAsync({ spots, flipped, isPublished: published && spots.length > 0, start });
      toast.success(t('view3d.saved'));
      onClose();
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('view3d.failed')));
    }
  };

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('view3d.editorTitle')} className="fixed inset-0 z-[60] flex flex-col bg-white">
      <header className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-200 px-4 py-2">
        <h2 className="min-w-0 flex-1 text-lg font-semibold text-slate-900">{t('view3d.editorTitle')}</h2>
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-slate-900" title={spots.length ? undefined : t('view3d.publishNeeds')}>
          <input
            type="checkbox"
            className="h-5 w-5 rounded border-slate-300 text-primary-600"
            checked={published && spots.length > 0}
            disabled={!spots.length}
            onChange={(e) => change(setPublished, e.target.checked)}
          />
          {t('view3d.publish')}
        </label>
        <button type="button" onClick={save} disabled={update.isPending} className="btn-main min-h-11 rounded-btn px-5 text-sm font-semibold disabled:opacity-50">
          {t('view3d.save')}
        </button>
        <button type="button" onClick={close} aria-label={t('view3d.close')} className="grid h-11 w-11 place-items-center rounded-btn text-slate-600 hover:bg-slate-100">
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <ul className="flex shrink-0 gap-1 overflow-auto border-slate-200 p-2 max-md:border-t md:w-60 md:flex-col md:border-e">
          {tables.map((x) => {
            const s = spots.find((p) => p.tableId === x.id);
            return (
              <li key={x.id} className="shrink-0">
                <button
                  type="button"
                  aria-pressed={x.id === picked}
                  onClick={() => setPicked(x.id)}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2 rounded-btn px-3 text-start text-sm',
                    x.id === picked ? 'bg-primary-100 font-semibold text-primary-800' : 'text-slate-900 hover:bg-slate-100',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate">
                    {t('public.table')} {x.number}
                    {x.zoneName && <span className="text-slate-500 max-md:hidden">, {x.zoneName}</span>}
                  </span>
                  {s && <span className="sr-only">{t(s.view ? 'view3d.markedView' : 'view3d.marked')}</span>}
                  {s?.view && <Eye className="h-4 w-4" aria-hidden="true" />}
                  {s && <Check className="h-4 w-4" aria-hidden="true" />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="relative min-h-0 flex-1">
          <ScanView
            ref={stage}
            url={scan.fileUrl}
            sizeBytes={scan.sizeBytes}
            flipped={flipped}
            start={start}
            spots={spots}
            pins={pins}
            selectedId={picked}
            onPick={setPicked}
            onTap={put}
            onFail={() => {
              toast.error(t('view3d.noShow'));
              onClose();
            }}
          />
          <p role="status" className="pointer-events-none absolute left-3 top-3 max-w-[calc(100%-1.5rem)] rounded-lg bg-slate-900/85 px-3 py-2 text-sm text-white">
            {table ? t(spot ? 'view3d.editorPlaced' : 'view3d.editorPlace', { number: table.number }) : t('view3d.editorStep')}
          </p>
          <div className="absolute bottom-3 left-3 right-3 flex flex-wrap gap-2">
            {spot && (
              <>
                <button type="button" className={tool} onClick={() => stage.current?.sit(spot)}>
                  {t('view3d.sit')}
                </button>
                <button
                  type="button"
                  className={tool}
                  onClick={() => {
                    const view = stage.current?.view();
                    if (!view) return;
                    change(setSpots, spots.map((s) => (s === spot ? { ...s, view } : s)));
                    toast.success(t('view3d.viewSet'));
                  }}
                >
                  {t('view3d.setView')}
                </button>
                <button type="button" className={tool} onClick={() => change(setSpots, spots.filter((s) => s !== spot))}>
                  {t('view3d.removeSpot')}
                </button>
              </>
            )}
            <button
              type="button"
              className={tool}
              onClick={() => {
                const view = stage.current?.view();
                if (!view) return;
                change(setStart, view);
                toast.success(t('view3d.startSet'));
              }}
            >
              {t('view3d.setStart')}
            </button>
            <button
              type="button"
              className={tool}
              onClick={() => {
                // Standing upright it is another room: the first look has to be chosen again.
                setStart(null);
                change(setFlipped, !flipped);
              }}
            >
              {t('view3d.turnOver')}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
