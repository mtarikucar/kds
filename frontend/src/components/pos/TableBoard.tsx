import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Combine, LayoutGrid, Map as MapIcon, User } from "lucide-react";
import { TableStatus, type Table } from "../../types";
import { useAuthStore } from "../../store/authStore";
import { useFormatCurrency } from "../../hooks/useFormatCurrency";
import LiveFloorMap from "../../features/floor-plan/components/LiveFloorMap";
import {
  BOARD_FILTERS,
  groupByArea,
  matchesFilter,
  minutesSince,
  tableTone,
  type BoardFilter,
  type TableSignals,
  type TableTone,
} from "../../pages/pos/tableBoard";
import Spinner from "../ui/Spinner";

interface TableBoardProps {
  tables: Table[] | undefined;
  isLoading: boolean;
  signalsOf: (tableId: string) => TableSignals;
  onSelect: (table: Table) => void;
}

const TONES: Record<TableTone, { tile: string; small: string }> = {
  empty: {
    tile: "border-dashed border-slate-300 text-slate-700",
    small: "text-slate-500",
  },
  open: {
    tile: "border-orange-300 bg-orange-50 text-slate-900",
    small: "text-slate-600",
  },
  bill: {
    tile: "border-rose-700 bg-rose-700 text-white",
    small: "text-rose-100",
  },
  approval: {
    tile: "border-blue-300 bg-blue-50 text-slate-900",
    small: "text-blue-800",
  },
  reserved: {
    tile: "border-slate-300 bg-slate-200 text-slate-800",
    small: "text-slate-600",
  },
};

const chip = (on: boolean) =>
  `h-11 shrink-0 whitespace-nowrap rounded-lg border px-3.5 text-sm font-medium ${
    on
      ? "border-slate-900 bg-slate-900 text-white"
      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
  }`;

/** Every table by area: who is there, since when, for how much, what they want. */
const TableBoard = ({
  tables,
  isLoading,
  signalsOf,
  onSelect,
}: TableBoardProps) => {
  const { t } = useTranslation("pos");
  const formatPrice = useFormatCurrency();
  const role = useAuthStore((s) => s.user?.role);
  const [filter, setFilter] = useState<BoardFilter>("all");
  const [asMap, setAsMap] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const rows = useMemo(
    () =>
      (tables ?? []).map((table) => {
        const signals = signalsOf(table.id);
        return { table, signals, tone: tableTone(table, signals) };
      }),
    [tables, signalsOf],
  );
  const byId = useMemo(() => new Map(rows.map((r) => [r.table.id, r])), [rows]);
  const areas = groupByArea(
    rows
      .filter((r) => matchesFilter(filter, r.table, r.tone))
      .map((r) => r.table),
  );

  const elapsed = (from: string) => {
    const n = minutesSince(from, now);
    return n < 60
      ? t("screen.minutes", { n })
      : t("screen.hours", { h: Math.floor(n / 60), m: n % 60 });
  };
  const caption = (table: Table, tone: TableTone) => {
    if (tone === "approval") return t("screen.qrOrder");
    if (tone === "bill") return t("screen.askedBill");
    if (tone === "reserved") {
      return table.upcomingReservation
        ? t("screen.reservedAt", { time: table.upcomingReservation.startTime })
        : t("tableGrid.status.RESERVED");
    }
    if (tone === "open") {
      return table.openBill
        ? elapsed(table.openBill.openedAt)
        : t("tableGrid.status.OCCUPIED");
    }
    return table.upcomingReservation
      ? t("screen.reservedAt", { time: table.upcomingReservation.startTime })
      : "";
  };

  if (isLoading) {
    return (
      <div className="grid flex-1 place-items-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto [scrollbar-width:none]">
          {!asMap &&
            BOARD_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={chip(filter === f)}
              >
                {t(`screen.filter.${f}`)}{" "}
                <span className="tabular-nums opacity-70">
                  {rows.filter((r) => matchesFilter(f, r.table, r.tone)).length}
                </span>
              </button>
            ))}
        </div>
        <div className="flex shrink-0 rounded-lg border border-slate-200 bg-white p-0.5">
          {[
            {
              map: false,
              label: t("tableSelection.viewGrid"),
              Icon: LayoutGrid,
            },
            { map: true, label: t("tableSelection.viewMap"), Icon: MapIcon },
          ].map(({ map, label, Icon }) => (
            <button
              key={label}
              type="button"
              onClick={() => setAsMap(map)}
              aria-pressed={asMap === map}
              aria-label={label}
              title={label}
              className={`grid h-10 w-11 place-items-center rounded-md ${
                asMap === map
                  ? "bg-slate-900 text-white"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
            </button>
          ))}
        </div>
      </div>

      {asMap ? (
        <div className="m-3 min-h-0 flex-1 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <LiveFloorMap
            onTableClick={(tapped) => {
              const table = tables?.find((tb) => tb.id === tapped.id);
              if (table) onSelect(table);
            }}
          />
        </div>
      ) : (
        <div
          className="min-h-0 flex-1 overflow-y-auto px-3 pb-6"
          data-tour="table-grid"
        >
          {areas.length === 0 && (
            <div className="py-16 text-center text-slate-600">
              <p>
                {rows.length === 0
                  ? t("screen.noTables")
                  : t("screen.noTablesInFilter")}
              </p>
              {rows.length === 0 &&
                (role === "ADMIN" || role === "MANAGER") && (
                  <Link
                    to="/admin/tables"
                    className="mt-4 inline-flex h-11 items-center rounded-lg bg-slate-900 px-4 font-medium text-white"
                  >
                    {t("screen.addTables")}
                  </Link>
                )}
            </div>
          )}
          {areas.map((area) => (
            <section key={area.key}>
              <h2 className="mb-1.5 mt-3 text-sm font-semibold text-slate-600">
                {area.name ?? (areas.length > 1 ? t("screen.otherArea") : "")}
              </h2>
              <div className="grid grid-cols-[repeat(auto-fill,minmax(8.25rem,1fr))] gap-2">
                {area.tables.map((table) => {
                  const { signals, tone } = byId.get(table.id)!;
                  const guests = table.openBill?.guestCount;
                  return (
                    <button
                      key={table.id}
                      type="button"
                      onClick={() => onSelect(table)}
                      data-tone={tone}
                      className={`flex h-[5.75rem] flex-col justify-between rounded-lg border-2 px-3 py-2 text-start transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 ${TONES[tone].tile}`}
                    >
                      <span className="flex w-full items-center justify-between gap-1">
                        <span className="truncate text-2xl font-bold leading-none">
                          {table.number}
                        </span>
                        <span
                          className={`flex shrink-0 items-center gap-1 text-[13px] ${TONES[tone].small}`}
                        >
                          {table.groupId && (
                            <Combine
                              className="h-4 w-4"
                              role="img"
                              aria-label={t("tableMerge.mergedGroup")}
                            />
                          )}
                          {signals.waiter > 0 && (
                            <span
                              role="img"
                              aria-label={t("screen.waiterCall")}
                              title={t("screen.waiterCall")}
                              className="grid h-6 w-6 place-items-center rounded-full bg-slate-900 text-white"
                            >
                              <User className="h-3.5 w-3.5" aria-hidden />
                            </span>
                          )}
                          {table.status === TableStatus.OCCUPIED
                            ? guests
                              ? t("screen.guests", { n: guests })
                              : ""
                            : t("tableSelection.seats", {
                                count: table.capacity,
                              })}
                        </span>
                      </span>
                      <span className="w-full leading-snug">
                        <span className="block truncate font-semibold tabular-nums">
                          {table.openBill
                            ? formatPrice(Number(table.openBill.amount))
                            : ""}
                        </span>
                        <span
                          className={`block truncate text-[13px] ${TONES[tone].small}`}
                        >
                          {caption(table, tone)}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

export default TableBoard;
