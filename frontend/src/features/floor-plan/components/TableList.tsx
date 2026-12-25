import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Clock, MapPin, Users } from 'lucide-react';
import type { FloorZone } from '../../../types';
import { getTableStatusLabel } from '../../../lib/tableStatus';
import { STATUS_DOT } from '../constants';
import type { EditorTable } from '../floorEditorStore';
import type { AlertKind } from '../venueAlerts';

interface Props {
  zones: FloorZone[];
  tables: EditorTable[];
  selectedId: string | null;
  alerts?: ReadonlyMap<string, AlertKind>;
  onPick: (table: EditorTable) => void;
  /** Puts a table that is not on the plan yet into the area shown; without it there is none. */
  onPlace?: (table: EditorTable) => void;
  /** What can be done with the selected table: opens under its row. */
  detail: ReactNode;
}

const byNumber = (a: EditorTable, b: EditorTable) => a.number.localeCompare(b.number, undefined, { numeric: true });

/** Every table in one narrow column, by area; the same tables as on the plan next to it. */
export default function TableList({ zones, tables, selectedId, alerts, onPick, onPlace, detail }: Props) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const picked = useRef<HTMLLIElement>(null);
  // A table picked on the plan has to show up here.
  useEffect(() => {
    if (selectedId) picked.current?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedId]);

  const unplaced = tables.filter((tb) => !tb.zoneId).sort(byNumber);
  const groups = [
    ...(unplaced.length ? [{ id: '', name: t('common:admin.zoneUnplaced'), tables: unplaced }] : []),
    ...zones.map((z) => ({ id: z.id, name: z.name, tables: tables.filter((tb) => tb.zoneId === z.id).sort(byNumber) })).filter((g) => g.tables.length),
  ];
  if (groups.length === 0) return <p className="p-4 text-sm text-slate-500">{t('common:admin.noTables')}</p>;

  return (
    <>
      {groups.map((g) => (
        <section key={g.id} aria-label={g.name}>
          <h2 className="sticky top-0 z-10 truncate border-b border-slate-100 bg-white px-4 py-1.5 text-xs font-medium text-slate-500">{g.name}</h2>
          <ul>
            {g.tables.map((tb) => {
              const on = tb.id === selectedId;
              return (
                <li key={tb.id} ref={on ? picked : undefined} className={`scroll-mt-8 border-b border-slate-100 ${on ? 'bg-slate-50' : ''}`}>
                  <div className="flex items-center">
                    <button type="button" onClick={() => onPick(tb)} aria-expanded={on} className="flex h-11 min-w-0 flex-1 items-center gap-2.5 px-4 text-start text-sm hover:bg-slate-50">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[tb.status]}`} aria-hidden />
                      <strong className="min-w-6 truncate font-semibold tabular-nums text-slate-900">{tb.number}</strong>
                      <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-slate-500">
                        <Users className="h-3.5 w-3.5" aria-label={t('common:admin.people')} /> {tb.capacity}
                      </span>
                      {alerts?.has(tb.id) && <span className="h-2 w-2 shrink-0 rounded-full bg-pink-600" aria-hidden />}
                      <span className="ms-auto flex min-w-0 items-center gap-1 truncate text-xs text-slate-600">
                        {tb.upcomingReservation ? (
                          <>
                            <Clock className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden />
                            {tb.upcomingReservation.startTime}
                          </>
                        ) : (
                          getTableStatusLabel(tb.status, t)
                        )}
                      </span>
                    </button>
                    {!tb.zoneId && onPlace && (
                      <button type="button" onClick={() => onPlace(tb)} aria-label={t('floorPlan:placeOnZone')} title={t('floorPlan:placeOnZone')} className="me-1.5 grid h-10 w-10 shrink-0 place-items-center rounded-lg text-primary-700 hover:bg-slate-100">
                        <MapPin className="h-5 w-5" aria-hidden />
                      </button>
                    )}
                  </div>
                  {on && detail}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
