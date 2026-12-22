import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Layers, Map as MapIcon, Loader2, MousePointerClick, Wand2, X } from 'lucide-react';
import {
  useFloorPlan, useCreateZone, useUpdateZone, useDeleteZone,
  useCreateElement, useDeleteElement, useSaveLayout,
} from '../../features/floor-plan/floorPlanApi';
import { useCreateTable } from '../../features/tables/tablesApi';
import { useFloorEditorStore } from '../../features/floor-plan/floorEditorStore';
import { ELEMENT_PALETTE, DEFAULT_TABLE_SIZE } from '../../features/floor-plan/constants';
import { snapPoint } from '../../features/floor-plan/geometry';
import { useElementSize } from '../../features/floor-plan/useElementSize';
import EditorToolbar, { type EditorView } from '../../features/floor-plan/components/EditorToolbar';
import QuickSetup from '../../features/floor-plan/components/QuickSetup';
import Venue3D from '../../features/floor-plan/venue3d/Venue3D';
import ZoneTabs from '../../features/floor-plan/components/ZoneTabs';
import InspectorPanel from '../../features/floor-plan/components/InspectorPanel';
import UnplacedTray from '../../features/floor-plan/components/UnplacedTray';
import ZoneSettingsModal from '../../features/floor-plan/components/ZoneSettingsModal';
import FloorCanvas from '../../features/floor-plan/components/FloorCanvas';
import Modal from '../../components/ui/Modal';
import Button from '../../components/ui/Button';
import { FloorElementType, TableShape } from '../../types';

/**
 * The floor-plan editor: the plan is drawn in 2D and shown in 3D, both from the
 * same working copy. Rendered standalone (its own header) OR embedded
 * inside the Tables page as the "Salon Planı" mode (`embedded` hides the header
 * and drops the full-viewport negative margins so it fits under the mode
 * switcher). Folding it into Tables removes the separate sidebar tab.
 */
export default function FloorPlanEditorPage({
  embedded = false,
}: {
  embedded?: boolean;
}) {
  const { t } = useTranslation(['floorPlan', 'common']);
  const { data: plan, isLoading, refetch } = useFloorPlan();

  const store = useFloorEditorStore();
  const { ref: canvasWrapRef, size } = useElementSize();

  const createZone = useCreateZone();
  const updateZone = useUpdateZone();
  const deleteZone = useDeleteZone();
  const createElement = useCreateElement();
  const deleteElement = useDeleteElement();
  const saveLayout = useSaveLayout();
  const createTable = useCreateTable();

  const [view, setView] = useState<EditorView>('2d');
  const [whole, setWhole] = useState(false);
  const [quickSetup, setQuickSetup] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settingsZoneId, setSettingsZoneId] = useState<string | null>(null);
  const [newTable, setNewTable] = useState<{ shape: TableShape; pos?: { x: number; y: number } } | null>(null);
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTableCapacity, setNewTableCapacity] = useState(4);
  // Zone-create modal — replaces the old window.prompt() (which offered no
  // validation, no cancel affordance and looked jarring inside the app shell).
  const [addingZone, setAddingZone] = useState(false);
  const [newZoneName, setNewZoneName] = useState('');
  // Zone-delete confirm modal — replaces the app's last window.confirm().
  const [confirmingZoneDelete, setConfirmingZoneDelete] = useState(false);
  // Click-to-place: a palette button ARMS an element type (or a table shape);
  // the next canvas click drops the element there (Shift+click keeps it armed
  // for rapid multi-place) or, for tables, captures the spot and opens the
  // create modal so the new table lands where the user pointed.
  const [armed, setArmed] = useState<
    { kind: 'element'; type: FloorElementType } | { kind: 'table'; shape: TableShape } | null
  >(null);
  const armedElement = armed?.kind === 'element' ? armed.type : null;
  // True while a keyboard-nudge hold is in progress (reset on arrow keyup) —
  // lets the first EFFECTIVE nudge of a hold push history even under e.repeat.
  const nudgeRun = useRef(false);
  const [placeHintDismissed, setPlaceHintDismissed] = useState(false);
  // Consecutive center drops cascade so repeated adds never stack invisibly.
  const centerDropSeq = useRef(0);

  // Ingest the server plan into the working copy on first load + after a save
  // (when not mid-edit, so a background refetch can't clobber unsaved work).
  useEffect(() => {
    if (plan && !store.dirty) {
      store.load(plan, store.activeZoneId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);

  // Editor keyboard shortcuts. Reads store state via getState() so the handler
  // never goes stale; suppressed while typing or while any modal is open (all
  // app modals render role="dialog").
  useEffect(() => {
    const ARROW_DELTAS: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
    };
    const isTypingTarget = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || document.querySelector('[role="dialog"]')) return;
      const s = useFloorEditorStore.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        s.redo();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        s.deleteSelected();
        return;
      }
      if (e.key === 'Escape') {
        setArmed(null);
        s.clearSelection();
        return;
      }
      const delta = ARROW_DELTAS[e.key];
      if (delta && s.selection.length > 0) {
        e.preventDefault();
        const zone = plan?.zones.find((z) => z.id === s.activeZoneId) ?? plan?.zones[0];
        // Arrow = one grid cell, Shift+Arrow = fine 1-unit; key repeat skips
        // history so a held key is a single undo step. The run flag (reset on
        // keyup) guarantees the FIRST effective nudge of a hold pushes history
        // even when the hold started with an empty selection (e.repeat alone
        // can't tell — the selection may have changed mid-hold).
        const step = e.shiftKey ? 1 : Math.max(1, zone?.gridSize ?? 1);
        const firstOfRun = !e.repeat || !nudgeRun.current;
        s.nudgeSelected(delta[0] * step, delta[1] * step, { skipHistory: !firstOfRun });
        nudgeRun.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (ARROW_DELTAS[e.key]) nudgeRun.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [plan]);

  // Warn before the tab unloads while there are unsaved edits.
  useEffect(() => {
    if (!store.dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [store.dirty]);

  // What the 3D view shows: the server's zones with the unsaved edits in them.
  const liveZones = useMemo(() => {
    const tables = Object.values(store.tables);
    const elements = Object.values(store.elements);
    return (plan?.zones ?? []).map((z) => ({
      ...z,
      tables: tables.filter((tbl) => tbl.zoneId === z.id),
      elements: elements.filter((e) => e.zoneId === z.id),
    }));
  }, [plan, store.tables, store.elements]);
  const selectedIds = useMemo(() => new Set(store.selection.map((s) => s.id)), [store.selection]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[60vh] text-slate-400">
        <Loader2 className="w-6 h-6 animate-spin mr-2" /> {t('floorPlan:loading')}
      </div>
    );
  }

  const zones = plan?.zones ?? [];
  const activeZone = zones.find((z) => z.id === store.activeZoneId) ?? zones[0] ?? null;
  const settingsZone = zones.find((z) => z.id === settingsZoneId) ?? null;

  // Nodes for the active zone come from the working copy (store), not the
  // server snapshot, so live edits render immediately.
  const zoneTables = activeZone
    ? Object.values(store.tables).filter((tbl) => tbl.zoneId === activeZone.id)
    : [];
  const zoneElements = activeZone
    ? Object.values(store.elements).filter((e) => e.zoneId === activeZone.id)
    : [];
  const unplaced = Object.values(store.tables).filter((tbl) => tbl.zoneId === null);

  // One props bag — the inspector renders twice (lg sidebar + mobile sheet).
  const inspectorProps = {
    selection: store.selection,
    tables: store.tables,
    elements: store.elements,
    zones,
    onSetTableShape: store.setTableShape,
    onSetElementLabel: store.setElementLabel,
    onSetTableGeometry: store.setTableGeometry,
    onSetElementGeometry: store.setElementGeometry,
    onMoveTableToZone: store.moveTableToZone,
    onDuplicateElements: store.duplicateSelectedElements,
    onDeleteSelected: store.deleteSelected,
  };

  // Center drop point with a per-drop cascade: each consecutive center drop
  // shifts +24px (or one grid cell when the grid is coarser, so snapping can't
  // collapse two drops onto the same cell).
  const nextCenterDrop = () => {
    if (!activeZone) return { x: 100, y: 100 };
    const step = Math.max(24, activeZone.gridSize || 0);
    const off = (centerDropSeq.current++ % 10) * step;
    return snapPoint(
      { x: activeZone.canvasWidth / 2 - 40 + off, y: activeZone.canvasHeight / 2 - 40 + off },
      activeZone.gridSize,
    );
  };

  // Palette buttons toggle the armed type; the actual add happens on canvas click.
  const handleArmElement = (type: FloorElementType) => {
    if (view === '3d') setView('2d'); // things are placed on the plan
    setArmed((cur) => (cur?.kind === 'element' && cur.type === type ? null : { kind: 'element', type }));
  };

  const handleArmTable = (shape: TableShape) => {
    if (view === '3d') setView('2d');
    setArmed((cur) => (cur?.kind === 'table' && cur.shape === shape ? null : { kind: 'table', shape }));
  };

  // Palette sizes are real sizes (1 unit = 1 cm); follow the zone's scale.
  const unitScale = (activeZone?.unitsPerMeter || 100) / 100;
  const tableSize = {
    width: DEFAULT_TABLE_SIZE.width * unitScale,
    height: DEFAULT_TABLE_SIZE.height * unitScale,
  };

  const handleCanvasClick = (x: number, y: number, opts: { shiftKey: boolean }) => {
    if (!armed || !activeZone) return;
    if (armed.kind === 'table') {
      // Capture the pointed spot and let the modal finish the create there.
      const p = snapPoint(
        { x: x - tableSize.width / 2, y: y - tableSize.height / 2 },
        activeZone.gridSize,
      );
      setNewTable({ shape: armed.shape, pos: p });
      setArmed(null);
      return;
    }
    const def = ELEMENT_PALETTE.find((p) => p.type === armed.type)!;
    const width = def.defaultWidth * unitScale;
    const height = def.defaultHeight * unitScale;
    // center the new element on the click point, snapped to the grid
    const p = snapPoint(
      { x: x - width / 2, y: y - height / 2 },
      activeZone.gridSize,
    );
    store.addElement(armed.type, activeZone.id, {
      x: p.x, y: p.y, width, height,
      style: def.defaultStyle, label: armed.type === 'TEXT' ? t('floorPlan:elements.text') : undefined,
    });
    if (!opts.shiftKey) setArmed(null);
  };

  const handlePlaceTable = (tableId: string) => {
    if (!activeZone) return;
    const c = nextCenterDrop();
    store.assignTableToZone(tableId, activeZone.id, c.x, c.y);
  };

  const handleCreateTable = async () => {
    if (!activeZone || !newTable || !newTableNumber.trim()) return;
    // Armed click-to-place captured a spot; otherwise fall back to the
    // center-cascade drop.
    const c = newTable.pos ?? nextCenterDrop();
    try {
      await createTable.mutateAsync({
        number: newTableNumber.trim(),
        // Clamp to the backend bounds so a cleared field (→ 0) can't 400.
        capacity: Math.min(200, Math.max(1, Number(newTableCapacity) || 1)),
        zoneId: activeZone.id,
        posX: c.x, posY: c.y,
        width: tableSize.width, height: tableSize.height,
        shape: newTable.shape,
      });
      setNewTable(null);
      setNewTableNumber('');
      setNewTableCapacity(4);
      const fresh = await refetch();
      if (fresh.data) store.load(fresh.data, activeZone.id);
    } catch {
      /* toast handled by the mutation */
    }
  };

  const handleAddZone = async () => {
    const name = newZoneName.trim();
    if (!name) return;
    try {
      const zone = await createZone.mutateAsync({ name });
      setAddingZone(false);
      setNewZoneName('');
      const fresh = await refetch();
      if (fresh.data) store.load(fresh.data, zone.id);
    } catch {
      /* handled */
    }
  };

  const handleDeleteZone = async () => {
    if (!settingsZone) return;
    try {
      await deleteZone.mutateAsync(settingsZone.id);
      setConfirmingZoneDelete(false);
      setSettingsZoneId(null);
      const fresh = await refetch();
      if (fresh.data) store.load(fresh.data, fresh.data.zones[0]?.id ?? null);
    } catch {
      /* toast handled by the mutation */
    }
  };

  const handleSave = async () => {
    const payload = store.buildSavePayload();
    setSaving(true);
    try {
      // Create new elements one at a time and reconcile each success into the
      // store IMMEDIATELY (temp id → server id, clears _new). So if a later
      // step throws, the store no longer holds the just-created element as a
      // pending create — a retry sends only what's truly left (no duplicate
      // POST). Deletes are idempotent (the hook swallows 404).
      for (const c of payload.creates) {
        const created = await createElement.mutateAsync({
          zoneId: c.zoneId, type: c.type, x: c.x, y: c.y,
          width: c.width, height: c.height, rotation: c.rotation,
          style: c.style, label: c.label,
        });
        store.applyCreated({ [c.tempId]: created });
      }
      for (const id of payload.deletes) {
        await deleteElement.mutateAsync(id);
      }
      await saveLayout.mutateAsync({ tables: payload.layout.tables, elements: payload.layout.elements });
      store.markSavedClean();
      const fresh = await refetch();
      if (fresh.data) store.load(fresh.data, store.activeZoneId);
    } catch {
      toast.error(t('common:notifications.operationFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={
        // Both variants fill whatever box the parent gives them rather than
        // guessing the viewport: embedded, that box is the Tables page's
        // editor column; standalone, it is <main> itself (see the
        // page-height contract in Layout.tsx). The old calc(100vh-15rem) /
        // calc(100vh-7rem) pair double-counted the header, ignored the demo
        // and renewal banners, and on mobile measured a viewport taller
        // than the one the user can actually see.
        embedded
          ? 'relative flex min-h-0 flex-1 flex-col rounded-2xl border border-slate-200/60 bg-white overflow-hidden'
          : // Standalone the canvas bleeds over <main>'s padding, so its height
            // is that padding back on top of the content box — the negative
            // margins then pull it flush to all four edges.
            'relative flex min-h-0 flex-col h-[calc(100%+2rem)] md:h-[calc(100%+3rem)] lg:h-[calc(100%+4rem)] -m-4 md:-m-6 lg:-m-8'
      }
    >
      {/* header — hidden when embedded in the Tables page (which supplies its
          own header + mode switcher). */}
      {!embedded && (
        <div className="flex items-center gap-3 px-4 py-3 bg-white border-b border-slate-200">
          <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary-500 to-primary-600 flex items-center justify-center shadow">
            <MapIcon className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-heading font-bold text-slate-900 text-xl">{t('floorPlan:title')}</h1>
            <p className="text-slate-500 text-sm">{t('floorPlan:subtitle')}</p>
          </div>
        </div>
      )}

      <EditorToolbar
        dirty={store.dirty}
        saving={saving}
        canUndo={store.past.length > 0}
        canRedo={store.future.length > 0}
        showGrid={showGrid}
        armedElement={armedElement}
        armedTableShape={armed?.kind === 'table' ? armed.shape : null}
        onAddTable={handleArmTable}
        onAddElement={handleArmElement}
        onUndo={store.undo}
        onRedo={store.redo}
        onToggleGrid={() => setShowGrid((g) => !g)}
        onSave={handleSave}
        view={view}
        onChangeView={setView}
        onQuickSetup={() => setQuickSetup(true)}
      />

      <ZoneTabs
        zones={zones}
        activeZoneId={activeZone?.id ?? null}
        editable
        onSelect={(zoneId) => {
          centerDropSeq.current = 0; // cascade restarts per zone
          setWhole(false);
          store.setActiveZone(zoneId);
        }}
        onAddZone={() => {
          setNewZoneName('');
          setAddingZone(true);
        }}
        onOpenSettings={setSettingsZoneId}
      />

      <div className="flex flex-1 min-h-0">
        {(view !== '3d' || !activeZone) && (
        <div ref={canvasWrapRef} className="flex-1 min-w-0 relative">
          {!activeZone ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 px-6 text-center">
              <MapIcon className="w-12 h-12 text-slate-300" />
              <div>
                <h2 className="font-heading font-semibold text-slate-900 text-lg">{t('floorPlan:venue.emptyTitle')}</h2>
                <p className="text-sm text-slate-500 mt-1 max-w-md">{t('floorPlan:venue.emptyBody')}</p>
              </div>
              <Button variant="primary" onClick={() => setQuickSetup(true)}>
                <Wand2 className="w-4 h-4 mr-2" /> {t('floorPlan:venue.quickSetup')}
              </Button>
            </div>
          ) : size.width > 0 && (
            <FloorCanvas
              zone={activeZone}
              tables={zoneTables}
              elements={zoneElements}
              selection={store.selection}
              editable
              showGrid={showGrid}
              width={size.width}
              height={size.height}
              placing={!!armed}
              onSelect={(sel, additive) => store.select(sel, additive)}
              onTableDragEnd={(id, posX, posY) => store.moveTable(id, posX, posY, activeZone.gridSize)}
              onTableTransformEnd={(id, geo) => store.transformTable(id, geo)}
              onElementDragEnd={(id, x, y) => store.moveElement(id, x, y, activeZone.gridSize)}
              onElementTransformEnd={(id, geo) => store.transformElement(id, geo)}
              onCanvasClick={handleCanvasClick}
            />
          )}
          {armed && !placeHintDismissed && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2 pl-3 pr-2 py-1.5 rounded-full bg-slate-900/85 text-white text-xs shadow-lg whitespace-nowrap">
              <MousePointerClick className="w-3.5 h-3.5 shrink-0" />
              <span>{t('floorPlan:placementHint')}</span>
              <button
                type="button"
                onClick={() => setPlaceHintDismissed(true)}
                aria-label={t('common:app.close')}
                className="p-0.5 rounded-full text-white/70 hover:text-white hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
        )}

        {view !== '2d' && activeZone && (
          <div className="flex-1 min-w-0 relative border-l border-slate-200">
            <Venue3D
              zones={liveZones}
              focusZoneId={whole && liveZones.length > 1 ? null : activeZone.id}
              selectedIds={selectedIds}
              onTableClick={(tbl) => {
                if (tbl.zoneId && tbl.zoneId !== activeZone.id) store.setActiveZone(tbl.zoneId);
                store.select({ kind: 'table', id: tbl.id });
              }}
              fallback={
                <div className="h-full flex items-center justify-center px-6 text-center text-sm text-slate-500">
                  {t('floorPlan:venue.no3d')}
                </div>
              }
            />
            {liveZones.length > 1 && (
              <button
                type="button"
                onClick={() => setWhole((w) => !w)}
                aria-pressed={whole}
                className={[
                  'absolute top-3 right-3 h-9 px-3 rounded-lg border shadow-sm text-sm flex items-center gap-1.5',
                  whole ? 'bg-slate-900 border-slate-900 text-white' : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50',
                ].join(' ')}
              >
                <Layers className="w-4 h-4" /> {t('floorPlan:venue.wholeBuilding')}
              </button>
            )}
          </div>
        )}

        <aside className="w-72 shrink-0 border-l border-slate-200 bg-white overflow-y-auto hidden lg:block">
          <InspectorPanel {...inspectorProps} />
        </aside>
      </div>

      {/* Below lg the sidebar is hidden — surface the inspector as a bottom
          sheet whenever something is selected so it stays reachable on tablets. */}
      {store.selection.length > 0 && (
        // absolute, not fixed: fixed measured against the viewport, and from
        // 768px up the sidebar is already docked at 256px and paints over the
        // sheet's left third — at exactly 768px that left ~99% of the
        // round-table button, so a tablet user could not set a table round.
        // Anchoring to the editor box instead keeps the sheet inside the
        // content column, and works in RTL where a md:left-64 offset would
        // have pushed it the wrong way.
        <div className="lg:hidden absolute inset-x-0 bottom-0 z-40 rounded-t-2xl border-t border-slate-200 bg-white shadow-[0_-8px_24px_rgba(15,23,42,0.18)] max-h-[45%] overflow-y-auto pb-[env(safe-area-inset-bottom)]">
          <div className="sticky top-0 z-10 flex items-center bg-white px-4 pt-2 pb-1">
            <span className="w-8 h-1 rounded-full bg-slate-200 mx-auto" aria-hidden="true" />
            <button
              type="button"
              onClick={store.clearSelection}
              aria-label={t('common:app.close')}
              className="absolute right-3 top-2 p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <InspectorPanel {...inspectorProps} />
        </div>
      )}

      <UnplacedTray tables={unplaced} onPlace={handlePlaceTable} />

      {settingsZone && (
        <ZoneSettingsModal
          zone={settingsZone}
          isOpen={!!settingsZone}
          onClose={() => setSettingsZoneId(null)}
          saving={updateZone.isPending}
          onSave={async (dto) => {
            await updateZone.mutateAsync({ id: settingsZone.id, dto });
            setSettingsZoneId(null);
            const fresh = await refetch();
            if (fresh.data) store.load(fresh.data, settingsZone.id);
          }}
          onDelete={() => setConfirmingZoneDelete(true)}
        />
      )}

      <QuickSetup
        isOpen={quickSetup && !!plan}
        onClose={() => setQuickSetup(false)}
        plan={plan ?? { zones: [], unplacedTables: [] }}
        onCreated={async (firstZoneId) => {
          setQuickSetup(false);
          const fresh = await refetch();
          if (fresh.data) {
            store.load(fresh.data, firstZoneId);
            setWhole(fresh.data.zones.length > 1);
            setView('3d');
          }
        }}
      />

      {/* zone-delete confirm — styled like the new-area modal, no window.confirm */}
      <Modal
        isOpen={confirmingZoneDelete && !!settingsZone}
        onClose={() => setConfirmingZoneDelete(false)}
        title={t('floorPlan:zone.deleteTitle')}
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {t('floorPlan:zone.deleteBody', { name: settingsZone?.name })}
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setConfirmingZoneDelete(false)}>
              {t('common:app.cancel')}
            </Button>
            <Button variant="danger" onClick={handleDeleteZone} isLoading={deleteZone.isPending}>
              {t('floorPlan:zone.deleteAction')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* new-area modal — replaces window.prompt() */}
      <Modal
        isOpen={addingZone}
        onClose={() => setAddingZone(false)}
        title={t('floorPlan:addZone')}
        size="sm"
      >
        <div className="space-y-4">
          <label className="block">
            <span className="text-xs text-slate-500 mb-1 block">{t('floorPlan:zone.name')}</span>
            <input
              autoFocus
              value={newZoneName}
              onChange={(e) => setNewZoneName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newZoneName.trim()) handleAddZone();
              }}
              maxLength={64}
              placeholder={t('floorPlan:newZonePrompt')}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAddingZone(false)}>
              {t('common:app.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={handleAddZone}
              isLoading={createZone.isPending}
              disabled={!newZoneName.trim()}
            >
              {t('common:app.add')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* quick "new table" modal */}
      <Modal isOpen={!!newTable} onClose={() => setNewTable(null)} title={t('floorPlan:newTable')} size="sm">
        <div className="space-y-4">
          <label className="block">
            <span className="text-xs text-slate-500 mb-1 block">{t('floorPlan:tableNumber')}</span>
            <input autoFocus value={newTableNumber} onChange={(e) => setNewTableNumber(e.target.value)} maxLength={32}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none" />
          </label>
          <label className="block">
            <span className="text-xs text-slate-500 mb-1 block">{t('floorPlan:capacity')}</span>
            <input type="number" min={1} max={200} value={newTableCapacity} onChange={(e) => setNewTableCapacity(Number(e.target.value))}
              className="w-full h-9 px-2.5 rounded-lg border border-slate-200 text-sm focus:border-primary-400 focus:outline-none" />
          </label>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setNewTable(null)}>{t('common:app.cancel')}</Button>
            <Button variant="primary" onClick={handleCreateTable} isLoading={createTable.isPending} disabled={!newTableNumber.trim()}>
              {t('common:app.add')}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
