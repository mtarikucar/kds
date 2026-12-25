import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { endOfMonth, format, startOfMonth, subMonths } from 'date-fns';
import { Download, FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from '../../../components/ui/Card';
import { EmptyState } from '../../../components/ui/EmptyState';
import Input from '../../../components/ui/Input';
import QueryStateGate from '../../../components/ui/QueryStateGate';
import {
  fetchExportFile,
  useAccountCodes,
  useExportPreview,
  useSaveAccountCodes,
  type AccountCodes,
  type ExportFormat,
  type ExportRange,
} from '../../../features/accounting/exportApi';
import { useFormatCurrency } from '../../../hooks/useFormatCurrency';
import { getApiErrorMessage } from '../../../lib/api-error';
import { saveBlob } from '../../../lib/saveBlob';

const day = (d: Date) => format(d, 'yyyy-MM-dd');
const month = (d: Date): ExportRange => ({
  startDate: day(startOfMonth(d)),
  endDate: day(endOfMonth(d)),
});

/** Ledger codes in the order an accountant reads a chart of accounts. */
const CODE_GROUPS: { id: string; keys: string[] }[] = [
  {
    id: 'money',
    keys: [
      'cash',
      'bank',
      'cardReceivable',
      'businessCard',
      'customers',
      'mealCards',
      'platforms',
      'hotel',
    ],
  },
  {
    id: 'sales',
    keys: [
      'sales1',
      'sales10',
      'sales20',
      'salesVat1',
      'salesVat10',
      'salesVat20',
      'loyalty',
    ],
  },
  {
    id: 'purchases',
    keys: ['goods', 'inputVat', 'suppliers', 'returnVat', 'otherPayable'],
  },
  {
    id: 'expenses',
    keys: [
      'expenseRent',
      'expenseSalary',
      'expenseUtilities',
      'expenseSupplies',
      'expenseMaintenance',
      'expenseMarketing',
      'expenseTax',
      'expenseOther',
    ],
  },
];

/**
 * Muhasebeciye: the branch's sales, purchases, payments and expenses of a
 * period as an Excel file that accounting programs take in.
 */
export default function AccountingExportPanel() {
  const { t } = useTranslation('settings');
  const fmt = useFormatCurrency();
  const [range, setRange] = useState<ExportRange>(() =>
    month(subMonths(new Date(), 1)),
  );
  const [program, setProgram] = useState<ExportFormat>('luca');
  const [downloading, setDownloading] = useState(false);
  const valid =
    !!range.startDate && !!range.endDate && range.startDate <= range.endDate;
  const query = useExportPreview(range, valid);
  const { data } = query;

  const parts =
    program === 'luca'
      ? Array.from({ length: data?.lucaFiles ?? 0 }, (_, i) => i + 1)
      : [undefined];

  const download = async (part?: number) => {
    setDownloading(true);
    try {
      const blob = await fetchExportFile({ ...range, format: program, part });
      const name = [
        t('accounting.export.fileName'),
        range.startDate,
        range.endDate,
        ...(program === 'luca' ? ['luca', part] : []),
      ].join('-');
      await saveBlob(blob, `${name}.xlsx`);
    } catch {
      toast.error(t('accounting.export.downloadError'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('accounting.export.title')}</CardTitle>
          <p className="mt-1 text-sm text-slate-600">
            {t('accounting.export.about')}
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            {(['startDate', 'endDate'] as const).map((side) => (
              <label key={side} className="text-sm font-medium text-slate-700">
                {t(`accounting.export.${side}`)}
                <input
                  type="date"
                  value={range[side]}
                  onChange={(e) =>
                    setRange((r) => ({ ...r, [side]: e.target.value }))
                  }
                  className="mt-1 block min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal"
                />
              </label>
            ))}
            {(['lastMonth', 'thisMonth'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  setRange(
                    month(
                      preset === 'thisMonth'
                        ? new Date()
                        : subMonths(new Date(), 1),
                    ),
                  )
                }
                className="min-h-11 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
              >
                {t(`accounting.export.${preset}`)}
              </button>
            ))}
          </div>

          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              {t('accounting.export.program')}
            </legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {(['luca', 'general'] as const).map((id) => (
                <label
                  key={id}
                  className={`flex cursor-pointer gap-3 rounded-lg border p-3 ${
                    program === id
                      ? 'border-primary-600 bg-primary-50'
                      : 'border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="accounting-program"
                    checked={program === id}
                    onChange={() => setProgram(id)}
                    className="mt-1"
                  />
                  <span>
                    <span className="block text-sm font-medium text-slate-900">
                      {t(`accounting.export.programs.${id}.name`)}
                    </span>
                    <span className="block text-sm text-slate-600">
                      {t(`accounting.export.programs.${id}.about`)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          {!valid ? (
            <p className="text-sm text-red-600">
              {t('accounting.export.rangeInvalid')}
            </p>
          ) : query.isError ? (
            <p role="alert" className="text-sm text-red-600">
              {getApiErrorMessage(
                query.error,
                t('accounting.export.loadError'),
              )}
            </p>
          ) : !data ? (
            <p className="text-sm text-slate-500">
              {t('accounting.export.loading')}
            </p>
          ) : data.vouchers === 0 ? (
            <EmptyState
              icon={FileSpreadsheet}
              title={t('accounting.export.empty')}
            />
          ) : (
            <>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-start text-slate-500">
                    <th className="py-2 text-start font-medium">
                      {t('accounting.export.content')}
                    </th>
                    <th className="py-2 text-end font-medium">
                      {t('accounting.export.vouchers')}
                    </th>
                    <th className="py-2 text-end font-medium">
                      {t('accounting.export.amount')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.kinds.map((k) => (
                    <tr key={k.kind} className="border-b border-slate-100">
                      <td className="py-2">
                        {t(`accounting.export.kinds.${k.kind}`)}
                      </td>
                      <td className="py-2 text-end tabular-nums">
                        {k.records}
                      </td>
                      <td className="py-2 text-end tabular-nums">
                        {fmt(k.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.warnings.length > 0 && (
                <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                  {data.warnings.map((w) => (
                    <li key={w.code}>
                      {t(`accounting.export.warnings.${w.code}`, {
                        records: w.records,
                        amount: fmt(w.amount),
                      })}
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {parts.map((part) => (
                  <button
                    key={part ?? 'all'}
                    type="button"
                    disabled={downloading}
                    onClick={() => download(part)}
                    className="btn-main min-h-11 gap-2 px-4 py-2 text-sm disabled:opacity-50"
                  >
                    <Download className="h-4 w-4" />
                    {parts.length > 1
                      ? t('accounting.export.downloadPart', {
                          part,
                          total: parts.length,
                        })
                      : t('accounting.export.download')}
                  </button>
                ))}
              </div>
              {parts.length > 1 && (
                <p className="text-sm text-slate-600">
                  {t('accounting.export.partsWhy')}
                </p>
              )}
              <p className="text-sm text-slate-600">
                {t('accounting.export.once')}
              </p>
            </>
          )}
        </CardContent>
      </Card>
      <AccountCodesCard />
    </div>
  );
}

function AccountCodesCard() {
  const { t } = useTranslation('settings');
  const query = useAccountCodes();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('accounting.export.codes.title')}</CardTitle>
        <p className="mt-1 text-sm text-slate-600">
          {t('accounting.export.codes.about')}
        </p>
      </CardHeader>
      <CardContent>
        <QueryStateGate
          query={query}
          loading={
            <p className="text-sm text-slate-500">
              {t('accounting.export.loading')}
            </p>
          }
        >
          {query.data && <AccountCodesForm data={query.data} />}
        </QueryStateGate>
      </CardContent>
    </Card>
  );
}

function AccountCodesForm({ data }: { data: AccountCodes }) {
  const { t } = useTranslation('settings');
  const save = useSaveAccountCodes();
  // Only what was typed; everything else follows the server.
  const [draft, setDraft] = useState<Record<string, string>>({});

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate(draft, {
      onSuccess: () => {
        setDraft({});
        toast.success(t('accounting.export.codes.saved'));
      },
      onError: (err) =>
        toast.error(
          getApiErrorMessage(err, t('accounting.export.codes.saveError')),
        ),
    });
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {CODE_GROUPS.map((g) => (
        <fieldset key={g.id}>
          <legend className="mb-2 text-sm font-semibold text-slate-900">
            {t(`accounting.export.codes.groups.${g.id}`)}
          </legend>
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">
            {g.keys.map((key) => (
              <Input
                key={key}
                label={t(`accounting.export.codes.keys.${key}`)}
                value={draft[key] ?? data.codes[key] ?? ''}
                placeholder={data.defaults[key]}
                maxLength={30}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, [key]: e.target.value }))
                }
              />
            ))}
          </div>
        </fieldset>
      ))}
      <button
        type="submit"
        disabled={save.isPending || Object.keys(draft).length === 0}
        className="btn-main min-h-11 px-4 py-2 text-sm disabled:opacity-50"
      >
        {t('accounting.export.codes.save')}
      </button>
    </form>
  );
}
