'use client';

import { useState } from 'react';
import { Plus, X } from 'lucide-react';

interface Row {
  id: number;
  name: string;
  /** TL for one unit (kg, litre or piece), as bought. */
  price: string;
  /** Amount of that unit in one portion. */
  amount: string;
  /** Share thrown away while preparing, in percent. */
  waste: string;
}

const START: Row[] = [
  { id: 1, name: 'Dana eti (kg)', price: '600', amount: '0,120', waste: '0' },
  { id: 2, name: 'Sebze (kg)', price: '40', amount: '0,200', waste: '20' },
  { id: 3, name: 'Ekmek (adet)', price: '8', amount: '1', waste: '0' },
];

/** Reads "0,120" and "1.250,50" the way they are typed in Türkiye. */
function toNumber(text: string): number {
  const t = text.trim();
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

const tl = new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' });
const percent = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 1 });

const field =
  'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200';

function cost(row: Row): number {
  const kept = 1 - Math.min(toNumber(row.waste), 99) / 100;
  return (toNumber(row.price) * toNumber(row.amount)) / kept;
}

export default function FoodCostCalculator() {
  const [rows, setRows] = useState<Row[]>(START);
  const [target, setTarget] = useState('30');
  const [vat, setVat] = useState('10');
  const [current, setCurrent] = useState('');

  const change = (id: number, part: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...part } : r)));

  const portion = rows.reduce((sum, r) => sum + cost(r), 0);
  const withVat = 1 + toNumber(vat) / 100;
  const share = toNumber(target) / 100;
  const net = share > 0 ? portion / share : 0;
  const currentNet = toNumber(current) / withVat;

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:p-6">
      <div className="space-y-4">
        {rows.map((row, i) => (
          <fieldset key={row.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <legend className="sr-only">{i + 1}. malzeme</legend>
            <div className="flex items-end gap-3">
              <label className="flex-1 text-sm text-slate-600">
                Malzeme
                <input
                  className={`${field} mt-1`}
                  value={row.name}
                  onChange={(e) => change(row.id, { name: e.target.value })}
                />
              </label>
              <button
                type="button"
                aria-label={`${row.name || `${i + 1}. malzeme`} satırını sil`}
                className="mb-1 rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                onClick={() => setRows((all) => all.filter((r) => r.id !== row.id))}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {(
                [
                  ['price', 'Birim fiyatı (TL)'],
                  ['amount', 'Porsiyonda'],
                  ['waste', 'Fire (%)'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="flex flex-col justify-end text-sm text-slate-600">
                  {label}
                  <input
                    className={`${field} mt-1 tabular-nums`}
                    inputMode="decimal"
                    value={row[key]}
                    onChange={(e) => change(row.id, { [key]: e.target.value })}
                  />
                </label>
              ))}
            </div>
            <p className="mt-2 text-right text-sm tabular-nums text-slate-600">{tl.format(cost(row))}</p>
          </fieldset>
        ))}
      </div>

      <button
        type="button"
        className="mt-4 inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:bg-slate-100"
        onClick={() =>
          setRows((all) => [
            ...all,
            { id: Math.max(0, ...all.map((r) => r.id)) + 1, name: '', price: '', amount: '', waste: '0' },
          ])
        }
      >
        <Plus className="h-4 w-4" /> Malzeme ekle
      </button>

      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        <label className="flex flex-col justify-end text-sm text-slate-600">
          Hedef maliyet oranı (%)
          <input
            className={`${field} mt-1 tabular-nums`}
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        <label className="flex flex-col justify-end text-sm text-slate-600">
          KDV
          <select className={`${field} mt-1`} value={vat} onChange={(e) => setVat(e.target.value)}>
            <option value="10">%10 (yeme içme)</option>
            <option value="20">%20 (alkollü içecek)</option>
          </select>
        </label>
        <label className="flex flex-col justify-end text-sm text-slate-600">
          Bugünkü menü fiyatınız (TL)
          <input
            className={`${field} mt-1 tabular-nums`}
            inputMode="decimal"
            placeholder="İsteğe bağlı"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </label>
      </div>

      <dl aria-live="polite" className="mt-6 grid gap-4 rounded-xl bg-white p-5 sm:grid-cols-2">
        <div>
          <dt className="text-sm text-slate-600">Porsiyon maliyeti</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{tl.format(portion)}</dd>
        </div>
        <div>
          <dt className="text-sm text-slate-600">Hedefe göre satış fiyatı, KDV dahil</dt>
          <dd className="mt-1 text-2xl font-semibold tabular-nums text-orange-700">
            {tl.format(net * withVat)}
          </dd>
        </div>
        {currentNet > 0 && (
          <>
            <div>
              <dt className="text-sm text-slate-600">Bugünkü maliyet oranınız</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                %{percent.format((portion / currentNet) * 100)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-slate-600">Malzemeden sonra kalan, KDV hariç</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums text-slate-900">
                {tl.format(currentNet - portion)}
              </dd>
            </div>
          </>
        )}
      </dl>
    </div>
  );
}
