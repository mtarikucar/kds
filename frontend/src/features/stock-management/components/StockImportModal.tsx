import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, Upload } from 'lucide-react';
import { toast } from 'sonner';
import Modal from '../../../components/ui/Modal';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import { saveBlob } from '../../../lib/saveBlob';
import {
  fetchStockSheet,
  useCommitStockImport,
  useParseStockSheet,
  type StockImportRow,
} from '../stockManagementApi';
import { StockUnit } from '../types';

/** The server answers with a code; anything else is shown as a plain failure. */
const FILE_ERRORS = [
  'NO_HEADER',
  'EMPTY',
  'TOO_MANY',
  'OLD_EXCEL',
  'UNREADABLE',
] as const;

/**
 * Fill the store room from a spreadsheet: pick a file, see what every line
 * will do, save. Lines with a problem are left out of the save.
 */
export default function StockImportModal({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation('stock');
  const fmt = useFormatCurrency();
  const parse = useParseStockSheet();
  const commit = useCommitStockImport();
  const [rows, setRows] = useState<StockImportRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const read = (file?: File) => {
    if (!file) return;
    setError(null);
    parse.mutate(file, {
      onSuccess: setRows,
      onError: (e) => {
        const code = String(
          (e as { response?: { data?: { message?: unknown } } }).response?.data
            ?.message ?? ''
        ).replace('STOCK_IMPORT_', '');
        setError(
          t(
            `import.errors.${
              (FILE_ERRORS as readonly string[]).includes(code)
                ? code
                : 'UNREADABLE'
            }`
          )
        );
      },
    });
  };

  const ready = rows?.filter((r) => !r.problem) ?? [];
  const setUnit = (line: number, unit: string) =>
    setRows(
      (cur) =>
        cur?.map((r) =>
          r.line === line ? { ...r, unit, problem: unit ? null : r.problem } : r
        ) ?? null
    );

  const save = () =>
    commit.mutate(ready, {
      onSuccess: (r) => {
        toast.success(t('import.done', r));
        onClose();
      },
      onError: () => toast.error(t('import.saveError')),
    });

  const effect = (r: StockImportRow) => {
    if (r.problem) return t(`import.problems.${r.problem}`);
    if (!r.existing) return t('import.willCreate');
    return r.currentStock === undefined
      ? t('import.stockStays')
      : t('import.willSet', {
          from: r.existing.currentStock,
          to: r.currentStock,
        });
  };

  return (
    <Modal isOpen onClose={onClose} title={t('import.title')} size={rows ? 'xl' : 'md'}>
      {!rows ? (
        <div className="space-y-4 text-sm">
          <p className="text-slate-600">{t('import.intro')}</p>
          <button
            type="button"
            onClick={() =>
              fetchStockSheet(i18n.language.slice(0, 2))
                .then((blob) => saveBlob(blob, `${t('import.fileName')}.xlsx`))
                .catch(() => toast.error(t('import.downloadError')))
            }
            className="inline-flex min-h-11 items-center gap-2 font-medium text-primary-700 hover:underline"
          >
            <Download className="h-4 w-4" />
            {t('import.download')}
          </button>
          <label className="btn-main min-h-11 w-full cursor-pointer gap-2 px-5 text-sm focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-2">
            <Upload className="h-4 w-4" />
            {parse.isPending ? t('common.loading') : t('import.choose')}
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={parse.isPending}
              className="sr-only"
              onChange={(e) => {
                read(e.target.files?.[0]);
                // The same file can be picked again after it was corrected.
                e.target.value = '';
              }}
            />
          </label>
          {error && (
            <p role="alert" className="text-rose-600">
              {error}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            {t('import.summary', {
              create: ready.filter((r) => !r.existing).length,
              update: ready.filter((r) => r.existing).length,
              skip: rows.length - ready.length,
            })}
          </p>
          <div className="max-h-[50vh] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="text-left text-slate-500">
                  <th className="py-2 pr-4">{t('import.line')}</th>
                  <th className="py-2 pr-4">{t('items.name')}</th>
                  <th className="py-2 pr-4">{t('items.unit')}</th>
                  <th className="py-2 pr-4 text-right">{t('items.currentStock')}</th>
                  <th className="py-2 pr-4 text-right">{t('items.costPerUnit')}</th>
                  <th className="py-2">{t('import.effect')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.line} className="border-t border-slate-100">
                    <td className="py-2 pr-4 tabular-nums text-slate-400">{r.line}</td>
                    <td className="py-2 pr-4 font-medium">{r.name ?? '—'}</td>
                    <td className="py-2 pr-4">
                      {r.problem === 'UNIT_MISSING' ? (
                        <select
                          value=""
                          onChange={(e) => setUnit(r.line, e.target.value)}
                          aria-label={`${t('items.unit')}: ${r.name}`}
                          className="rounded-md border border-slate-300 px-2 py-1 text-sm"
                        >
                          <option value="">{t('import.pickUnit')}</option>
                          {Object.values(StockUnit).map((u) => (
                            <option key={u} value={u}>
                              {t(`units.${u}`)}
                            </option>
                          ))}
                        </select>
                      ) : r.unit ? (
                        t(`units.${r.unit}`)
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {r.currentStock ?? r.existing?.currentStock ?? 0}
                    </td>
                    <td className="py-2 pr-4 text-right tabular-nums">
                      {r.costPerUnit === undefined ? '—' : fmt(r.costPerUnit)}
                    </td>
                    <td className={`py-2 ${r.problem ? 'text-rose-600' : 'text-slate-500'}`}>
                      {effect(r)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setRows(null)}
              className="min-h-11 px-4 text-sm font-medium text-slate-600 hover:underline"
            >
              {t('import.otherFile')}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={ready.length === 0 || commit.isPending}
              className="btn-main min-h-11 px-5 text-sm disabled:opacity-50"
            >
              {commit.isPending
                ? t('common.loading')
                : t('import.save', { lines: ready.length })}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
