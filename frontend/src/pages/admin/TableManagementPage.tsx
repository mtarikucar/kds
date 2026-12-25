import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Layers, Loader2, Map as MapIcon, MousePointerClick, Plus, Wand2, X } from 'lucide-react';
import {
  useCreateElement, useCreateZone, useDeleteElement, useDeleteZone, useFloorPlan, useSaveLayout, useUpdateZone,
} from '../../features/floor-plan/floorPlanApi';
import { useCreateTable, useDeleteTable, useUpdateTable, useUpdateTableStatus } from '../../features/tables/tablesApi';
import { useFloorEditorStore, type EditorTable } from '../../features/floor-plan/floorEditorStore';
import { DEFAULT_TABLE_SIZE, ELEMENT_PALETTE } from '../../features/floor-plan/constants';
import { freeSpot, snapPoint } from '../../features/floor-plan/geometry';
import { useElementSize } from '../../features/floor-plan/useElementSize';
import { useFloorPlanSocket } from '../../features/floor-plan/useFloorPlanSocket';
import { useIsPhone } from '../../features/floor-plan/useIsPhone';
import { useLabelWords } from '../../features/floor-plan/useLabelWords';
import { useLiveView } from '../../features/floor-plan/useLiveView';
import { useVenueAlerts } from '../../features/floor-plan/useVenueAlerts';
import { firstAlertByTable } from '../../features/floor-plan/venueAlerts';
import { withShell } from '../../features/floor-plan/shell';
import FloorCanvas from '../../features/floor-plan/components/FloorCanvas';
import InspectorPanel from '../../features/floor-plan/components/InspectorPanel';
import { No3DNote } from '../../features/floor-plan/components/LiveFloorMap';
import PlanBar, { type Armed } from '../../features/floor-plan/components/PlanBar';
import QuickSetup from '../../features/floor-plan/components/QuickSetup';
import { TableDelete, TableForm } from '../../features/floor-plan/components/TableDialogs';
import TableList from '../../features/floor-plan/components/TableList';
import ZoneSettingsModal from '../../features/floor-plan/components/ZoneSettingsModal';
import Venue3D from '../../features/floor-plan/venue3d/Venue3D';
import { PageTitle } from '../../components/layout/PageTitle';
import Button from '../../components/ui/Button';
import Input from '../../components/ui/Input';
import Modal from '../../components/ui/Modal';
import UpgradePrompt from '../../components/subscriptions/UpgradePrompt';
import { useSubscription } from '../../contexts/SubscriptionContext';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { TableShape } from '../../types';

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
};

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);

/** One more than the highest number in use; names such as "B2" do not count. */
const nextNumber = (tables: EditorTable[]) =>
  String(Math.max(0, ...tables.map((tb) => Number(tb.number)).filter(Number.isInteger)) + 1);

/**
 * The tables, all in one place: the live plan fills the page and is itself what
 * is edited, with a compact list of the same tables next to it. Statuses save
 * at once; what moves furniture waits for the save button in the bar.
 */
export default function TableManagementPage() {
  const { t } = useTranslation(['floorPlan', 'common']);
  const phone = useIsPhone();
  const roomy = useMediaQuery('(min-width: 1024px)');
  const { checkLimit } = useSubscription();
  const { data: plan, isError, refetch } = useFloorPlan();
  useFloorPlanSocket();
  const calls = useVenueAlerts();
  const alerts = useMemo(() => firstAlertByTable(calls), [calls]);
  const words = useLabelWords();
  const store = useFloorEditorStore();
  const { sync } = store;

  const createZone = useCreateZone();
  const updateZone = useUpdateZone();
  const deleteZone = useDeleteZone();
  const createElement = useCreateElement();
  const deleteElement = useDeleteElement();
  const saveLayout = useSaveLayout();
  const createTable = useCreateTable();
  const updateTable = useUpdateTable();
  const deleteTable = useDeleteTable();
  const setStatus = useUpdateTableStatus();

  const { ref: canvasRef, size } = useElementSize();
  const { ref: sheetRef, size: sheetSize } = useElementSize();
  const { view, change, no3d, dismiss, insist, leave3d } = useLiveView('floorPlan.liveView', '2d');
  const [split, setSplit] = useState(false);
  const [whole, setWhole] = useState(false);
  const [listOpen, setListOpen] = useState(roomy);
  const [showGrid, setShowGrid] = useState(false);
  const [quickSetup, setQuickSetup] = useState(false);
  const [saving, setSaving] = useState(false);
  const [armed, setArmed] = useState<Armed | null>(null);
  const [hintSeen, setHintSeen] = useState(false);
  const [newTable, setNewTable] = useState<{ shape: TableShape; pos?: { x: number; y: number } } | null>(null);
  const [editing, setEditing] = useState<EditorTable | null>(null);
  const [deleting, setDeleting] = useState<EditorTable | null>(null);
  const [settingsZoneId, setSettingsZoneId] = useState<string | null>(null);
  const [zoneName, setZoneName] = useState<string | null>(null);
  const [zoneDelete, setZoneDelete] = useState(false);
  // An arrow key held down is one step to undo.
  const nudging = useRef(false);

  useEffect(() => {
    if (plan) sync(plan);
  }, [plan, sync]);

  // Everything reads the store when it runs, so nothing here goes stale; quiet
  // while somebody types or a dialog is open.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('[role="dialog"], [role="menu"]')) return;
      const s = useFloorEditorStore.getState();
      const key = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && (key === 'z' || key === 'y')) {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) s.redo();
        else s.undo();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        s.deleteSelected();
      } else if (e.key === 'Escape') {
        setArmed(null);
        s.clearSelection();
      } else if (ARROWS[e.key] && s.selection.length > 0) {
        e.preventDefault();
        const [dx, dy] = ARROWS[e.key];
        // One cell of the grid, or with Shift one unit.
        const step = e.shiftKey ? 1 : Math.max(1, s.zoneMeta[s.activeZoneId ?? '']?.gridSize ?? 1);
        s.nudgeSelected(dx * step, dy * step, { skipHistory: e.repeat && nudging.current });
        nudging.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (ARROWS[e.key]) nudging.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  useEffect(() => {
    if (!store.dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [store.dirty]);

  const tables = useMemo(() => Object.values(store.tables), [store.tables]);
  // The server's areas with the unsaved changes in them.
  const zones = useMemo(() => {
    const elements = Object.values(store.elements);
    return (plan?.zones ?? []).map((z) => ({
      ...z,
      tables: tables.filter((tb) => tb.zoneId === z.id),
      elements: elements.filter((e) => e.zoneId === z.id),
    }));
  }, [plan, tables, store.elements]);
  const rooms = useMemo(() => zones.map(withShell), [zones]);
  const selectedIds = useMemo(() => new Set(store.selection.map((s) => s.id)), [store.selection]);

  const title = t('common:admin.tableManagement');
  // Edge to edge: over the padding of <main> (see Layout), under the menu bar.
  const frame = (children: React.ReactNode) => (
    <section aria-label={title} data-stage="" className="absolute inset-0 flex flex-col overflow-hidden bg-white text-slate-900">
      {phone && <PageTitle>{title}</PageTitle>}
      {children}
    </section>
  );

  if (!plan) {
    return frame(
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-slate-500">
        {isError ? (
          <>
            {t('common:notifications.operationFailed')}
            <Button variant="outline" onClick={() => refetch()}>{t('common:app.retry')}</Button>
          </>
        ) : (
          <span className="flex items-center"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> {t('floorPlan:loading')}</span>
        )}
      </div>,
    );
  }

  const zone = zones.find((z) => z.id === store.activeZoneId) ?? zones[0] ?? null;
  const settingsZone = zones.find((z) => z.id === settingsZoneId) ?? null;
  const both = split && !phone;
  const shows3d = both || view === '3d';
  const showWhole = shows3d && whole && zones.length > 1;
  const limit = checkLimit('maxTables', tables.length);
  // Palette sizes are centimetres; an area may be drawn at another scale.
  const unit = (zone?.unitsPerMeter || 100) / 100;
  const tableSize = { width: DEFAULT_TABLE_SIZE.width * unit, height: DEFAULT_TABLE_SIZE.height * unit };
  const spot = () =>
    freeSpot(zone!, tableSize, [
      ...zone!.tables.map((tb) => ({ x: tb.posX, y: tb.posY, width: tb.width, height: tb.height })),
      ...zone!.elements,
    ]);

  const refresh = async () => {
    const fresh = await refetch();
    if (fresh.data) sync(fresh.data);
    return fresh.data;
  };

  const show2d = () => {
    if (!both && view === '3d') change('2d');
  };
  const arm = (what: Armed) => {
    show2d();
    setArmed((cur) => (JSON.stringify(cur) === JSON.stringify(what) ? null : what));
  };
  const goTo = (zoneId: string) => {
    setWhole(false);
    store.setActiveZone(zoneId);
  };
  const pick = (tb: EditorTable) => {
    if (store.selection.length === 1 && store.selection[0].id === tb.id) return store.clearSelection();
    if (tb.zoneId && tb.zoneId !== zone?.id) goTo(tb.zoneId);
    store.select({ kind: 'table', id: tb.id });
  };

  const handleCanvasClick = (x: number, y: number, { shiftKey }: { shiftKey: boolean }) => {
    if (!armed || !zone) return;
    const at = (width: number, height: number) => snapPoint({ x: x - width / 2, y: y - height / 2 }, zone.gridSize);
    if (armed.kind === 'table') {
      setNewTable({ shape: armed.shape, pos: at(tableSize.width, tableSize.height) });
      setArmed(null);
      return;
    }
    const def = ELEMENT_PALETTE.find((p) => p.type === armed.type)!;
    const width = def.defaultWidth * unit;
    const height = def.defaultHeight * unit;
    store.addElement(armed.type, zone.id, {
      ...at(width, height), width, height,
      style: def.defaultStyle, label: armed.type === 'TEXT' ? t('floorPlan:elements.text') : undefined,
    });
    // Shift keeps it in hand for the next one.
    if (!shiftKey) setArmed(null);
  };

  const handleCreateTable = async (data: { number: string; capacity: number }) => {
    const at = zone && (newTable?.pos ?? spot());
    try {
      const made = await createTable.mutateAsync({
        ...data,
        ...(zone && at ? { zoneId: zone.id, posX: at.x, posY: at.y, ...tableSize, shape: newTable?.shape } : {}),
      });
      setNewTable(null);
      await refresh();
      store.select({ kind: 'table', id: made.id });
    } catch {
      /* the mutation has said so */
    }
  };

  const handleAddZone = async () => {
    const name = zoneName?.trim();
    if (!name) return;
    try {
      const made = await createZone.mutateAsync({ name });
      setZoneName(null);
      await refresh();
      goTo(made.id);
    } catch {
      /* the mutation has said so */
    }
  };

  const handleDeleteZone = async () => {
    if (!settingsZone) return;
    try {
      await deleteZone.mutateAsync(settingsZone.id);
      setZoneDelete(false);
      setSettingsZoneId(null);
      await refresh();
    } catch {
      /* the mutation has said so */
    }
  };

  const handleSave = async () => {
    const { creates, deletes, layout } = store.buildSavePayload();
    setSaving(true);
    try {
      // One at a time, and each is known as saved right away: when a later step
      // fails, trying again does not create the earlier ones twice.
      for (const { tempId, ...element } of creates) {
        store.applyCreated({ [tempId]: await createElement.mutateAsync(element) });
      }
      for (const id of deletes) await deleteElement.mutateAsync(id);
      await saveLayout.mutateAsync(layout);
      store.markSavedClean();
      await refresh();
    } catch {
      toast.error(t('common:notifications.operationFailed'));
    } finally {
      setSaving(false);
    }
  };

  const single = store.selection.length === 1 ? store.selection[0] : null;
  const picked = single?.kind === 'table' ? store.tables[single.id] : undefined;
  const detail = (
    <InspectorPanel
      key={picked?.id}
      selection={store.selection}
      tables={store.tables}
      elements={store.elements}
      zones={zones}
      onSetTableShape={store.setTableShape}
      onSetElementLabel={store.setElementLabel}
      onSetTableGeometry={store.setTableGeometry}
      onSetElementGeometry={store.setElementGeometry}
      onMoveTableToZone={store.moveTableToZone}
      onDuplicateElements={store.duplicateSelectedElements}
      onDeleteSelected={store.deleteSelected}
      onSetStatus={(id, status) => setStatus.mutate({ id, status })}
      onEditTable={setEditing}
      onDeleteTable={setDeleting}
    />
  );
  const list = (
    <TableList
      zones={zones}
      tables={tables}
      selectedId={picked?.id ?? null}
      alerts={alerts}
      onPick={pick}
      onPlace={zone ? (tb) => {
        const at = spot();
        store.assignTableToZone(tb.id, zone.id, at.x, at.y);
      } : undefined}
      detail={detail}
    />
  );
  // A wall or several things at once have no row of their own in the list.
  const loose = store.selection.length > 0 && !(listOpen && picked);
  const card = loose && (
    <>
      <div className="flex items-center border-b border-slate-100 ps-4">
        <h2 className="min-w-0 flex-1 truncate font-semibold">{picked && t('common:admin.tableNumberLabel', { number: picked.number })}</h2>
        <button type="button" onClick={store.clearSelection} aria-label={t('common:app.close')} className="grid h-11 w-11 place-items-center text-slate-500 hover:text-slate-900">
          <X className="h-5 w-5" />
        </button>
      </div>
      {detail}
    </>
  );
  // Not over the table it is about.
  const inLeftHalf = !!picked && !!zone && picked.posX + picked.width / 2 < zone.canvasWidth / 2;
  const aside = !shows3d && inLeftHalf ? 'end-3' : 'start-3';
  const notice = !limit.allowed && (
    <div className="border-b border-slate-200 p-3">
      <UpgradePrompt limitKey="maxTables" currentCount={tables.length} limit={limit.limit} />
    </div>
  );
  const sheet = phone && (listOpen || loose);

  return frame(
    <>
      <PlanBar
        title={phone ? undefined : title}
        zones={zones}
        activeZoneId={showWhole ? null : zone?.id ?? null}
        alerts={alerts}
        onSelectZone={goTo}
        onAddZone={() => setZoneName('')}
        onOpenSettings={setSettingsZoneId}
        listOpen={listOpen}
        onToggleList={() => setListOpen((v) => !v)}
        canAddTable={limit.allowed}
        onAddTable={() => setNewTable({ shape: TableShape.SQUARE })}
        armed={armed}
        onArm={arm}
        view={view}
        onChangeView={(v) => {
          setSplit(false);
          if (v === '3d') setArmed(null);
          change(v);
        }}
        split={phone ? undefined : split}
        onToggleSplit={() => setSplit((v) => !v)}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((v) => !v)}
        onQuickSetup={() => setQuickSetup(true)}
        dirty={store.dirty}
        saving={saving}
        canUndo={store.past.length > 0}
        canRedo={store.future.length > 0}
        onUndo={store.undo}
        onRedo={store.redo}
        onSave={handleSave}
      />

      <div className="relative flex min-h-0 flex-1">
        {!phone && listOpen && (
          <aside aria-label={t('floorPlan:list')} className="w-72 shrink-0 overflow-y-auto border-e border-slate-200 bg-white">
            {notice}
            {loose && <div className="border-b-4 border-slate-100">{card}</div>}
            {list}
          </aside>
        )}

        {!zone ? (
          <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <MapIcon className="h-12 w-12 text-slate-300" />
            <div>
              <h2 className="text-lg font-semibold">{t('floorPlan:venue.emptyTitle')}</h2>
              <p className="mt-1 max-w-md text-sm text-slate-500">{t('floorPlan:venue.emptyBody')}</p>
            </div>
            <Button variant="primary" onClick={() => setQuickSetup(true)}>
              <Wand2 className="mr-2 h-4 w-4" /> {t('floorPlan:venue.quickSetup')}
            </Button>
            <Button variant="ghost" onClick={() => setZoneName('')}>
              <Plus className="mr-2 h-4 w-4" /> {t('floorPlan:addZone')}
            </Button>
          </div>
        ) : (
          <div className="relative flex min-w-0 flex-1">
            {(both || view === '2d') && (
              <div ref={canvasRef} className="relative min-w-0 flex-1">
                {size.width > 0 && (
                  <FloorCanvas
                    zone={zone}
                    tables={zone.tables}
                    elements={zone.elements}
                    selection={store.selection}
                    alerts={alerts}
                    editable
                    showGrid={showGrid || !!armed}
                    width={size.width}
                    height={size.height}
                    cover={sheet ? sheetSize.height : 0}
                    placing={!!armed}
                    onSelect={store.select}
                    onTableDragEnd={(id, x, y) => store.moveTable(id, x, y, zone.gridSize)}
                    onTableTransformEnd={store.transformTable}
                    onElementDragEnd={(id, x, y) => store.moveElement(id, x, y, zone.gridSize)}
                    onElementTransformEnd={store.transformElement}
                    onCanvasClick={handleCanvasClick}
                  />
                )}
                {armed && !hintSeen && (
                  <div className="absolute left-1/2 top-3 z-10 flex w-max max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-2 rounded-lg bg-slate-900/85 py-1.5 pe-2 ps-3 text-xs text-white">
                    <MousePointerClick className="h-4 w-4 shrink-0" />
                    {t('floorPlan:placementHint')}
                    <button type="button" onClick={() => setHintSeen(true)} aria-label={t('common:app.close')} className="p-1 opacity-70 hover:opacity-100">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            )}
            {shows3d && (
              <div className={`relative min-w-0 flex-1 ${both ? 'border-s border-slate-200' : ''}`}>
                <Venue3D
                  alive
                  zones={rooms}
                  focusZoneId={showWhole ? null : zone.id}
                  selectedIds={selectedIds}
                  alerts={alerts}
                  inset={{ bottom: sheet ? sheetSize.height : 0 }}
                  onTableClick={(tb) => {
                    const mine = store.tables[tb.id];
                    if (mine) pick(mine);
                  }}
                  {...words}
                  fallback={null}
                  insist={insist}
                  onUnavailable={(reason) => {
                    setSplit(false);
                    leave3d(reason);
                  }}
                />
                {zones.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setWhole((v) => !v)}
                    aria-pressed={showWhole}
                    className={`absolute end-3 top-3 flex h-10 items-center gap-1.5 rounded-lg border px-3 text-sm ${showWhole ? 'border-primary-600 bg-primary-50 text-primary-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                  >
                    <Layers className="h-4 w-4" /> {t('floorPlan:venue.wholeBuilding')}
                  </button>
                )}
              </div>
            )}
            {no3d && <No3DNote reason={no3d} onClose={dismiss} className="bottom-3" />}
            {!phone && !listOpen && loose && (
              <div className={`absolute ${aside} top-3 z-10 max-h-[calc(100%-1.5rem)] w-72 overflow-y-auto rounded-2xl bg-white shadow-lg`}>{card}</div>
            )}
          </div>
        )}

        {sheet && (
          <div key={listOpen ? 'list' : picked?.id} ref={sheetRef} className="absolute inset-x-0 bottom-0 z-10 max-h-[55%] overflow-y-auto rounded-t-2xl bg-white shadow-lg">
            {listOpen && notice}
            {card}
            {listOpen && list}
          </div>
        )}
      </div>

      {newTable && (
        <TableForm suggestedNumber={nextNumber(tables)} saving={createTable.isPending} onClose={() => setNewTable(null)} onSubmit={handleCreateTable} />
      )}
      {editing && (
        <TableForm
          table={editing}
          suggestedNumber=""
          saving={updateTable.isPending}
          onClose={() => setEditing(null)}
          onSubmit={(data) => updateTable.mutate({ id: editing.id, data }, { onSuccess: () => setEditing(null) })}
        />
      )}
      {deleting && (
        <TableDelete
          table={deleting}
          deleting={deleteTable.isPending}
          onClose={() => setDeleting(null)}
          onConfirm={() => deleteTable.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
        />
      )}

      {settingsZone && (
        <ZoneSettingsModal
          zone={settingsZone}
          isOpen
          onClose={() => setSettingsZoneId(null)}
          saving={updateZone.isPending}
          onSave={async (dto) => {
            await updateZone.mutateAsync({ id: settingsZone.id, dto });
            setSettingsZoneId(null);
            await refresh();
          }}
          onDelete={() => setZoneDelete(true)}
        />
      )}
      <Modal isOpen={zoneDelete && !!settingsZone} onClose={() => setZoneDelete(false)} title={t('floorPlan:zone.deleteTitle')} size="sm">
        <p className="mb-4 text-sm text-slate-600">{t('floorPlan:zone.deleteBody', { name: settingsZone?.name })}</p>
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => setZoneDelete(false)}>{t('common:app.cancel')}</Button>
          <Button variant="danger" onClick={handleDeleteZone} isLoading={deleteZone.isPending}>{t('floorPlan:zone.deleteAction')}</Button>
        </div>
      </Modal>
      <Modal isOpen={zoneName !== null} onClose={() => setZoneName(null)} title={t('floorPlan:addZone')} size="sm">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            handleAddZone();
          }}
        >
          <Input label={t('floorPlan:zone.name')} autoFocus maxLength={64} placeholder={t('floorPlan:newZonePrompt')} value={zoneName ?? ''} onChange={(e) => setZoneName(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setZoneName(null)}>{t('common:app.cancel')}</Button>
            <Button type="submit" isLoading={createZone.isPending} disabled={!zoneName?.trim()}>{t('common:app.add')}</Button>
          </div>
        </form>
      </Modal>

      <QuickSetup
        isOpen={quickSetup}
        onClose={() => setQuickSetup(false)}
        plan={plan}
        onCreated={async (firstZoneId) => {
          setQuickSetup(false);
          const fresh = await refresh();
          goTo(firstZoneId);
          setWhole((fresh?.zones.length ?? 0) > 1);
          change('3d');
        }}
      />
    </>,
  );
}
