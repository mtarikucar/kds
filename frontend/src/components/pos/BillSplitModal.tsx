import { useState, useMemo, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Split, Plus, Trash2, Banknote, CreditCard, Smartphone, Users, List, DollarSign } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Spinner from '../ui/Spinner';
import { usePayableBills } from '../../features/orders/ordersApi';
import { useFormatCurrency } from '../../hooks/useFormatCurrency';
import MealCardSelect from './MealCardSelect';
import type { MealCard } from '../../lib/mealCards';
import { Order, SplitType, SplitPaymentEntry } from '../../types';

interface BillSplitModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  /** Records one bill's part of the split. */
  onConfirm: (orderId: string, splitType: SplitType, payments: SplitPaymentEntry[]) => Promise<void>;
  /** Every bill's part went through. */
  onDone: () => void;
  isLoading?: boolean;
  mealCards?: MealCard[];
}

interface SplitEntry {
  label: string;
  amount: number;
  method: string;
  selectedItemIds: string[];
}

interface SplitStep {
  orderId: string;
  payments: SplitPaymentEntry[];
}

const METHODS = [
  { value: 'CASH', icon: Banknote, labelKey: 'progressive.method.CASH' },
  { value: 'CARD', icon: CreditCard, labelKey: 'progressive.method.CARD' },
  { value: 'DIGITAL', icon: Smartphone, labelKey: 'progressive.method.DIGITAL' },
];

const MAX_PEOPLE = 20;

const kurus = (value: number | string) => Math.round(Number(value) * 100);

const BillSplitModal = ({
  isOpen,
  onClose,
  orders,
  onConfirm,
  onDone,
  isLoading = false,
  mealCards = [],
}: BillSplitModalProps) => {
  const { t } = useTranslation(['pos', 'common']);
  const formatCurrency = useFormatCurrency();
  const [splitType, setSplitType] = useState<SplitType>('EQUAL');
  const [numberOfPeople, setNumberOfPeople] = useState(2);
  const [equalMethods, setEqualMethods] = useState<string[]>(['CASH', 'CASH']);
  const newEntry = (n: number): SplitEntry => ({
    label: `${t('billSplit.person')} ${n}`,
    amount: 0,
    method: 'CASH',
    selectedItemIds: [],
  });
  const [entries, setEntries] = useState<SplitEntry[]>([newEntry(1), newEntry(2)]);
  // What is left to record after one bill of several was refused. Trying
  // again carries on from there; the money already taken is not split anew.
  const [unfinished, setUnfinished] = useState<SplitStep[]>([]);
  const running = useRef(false);

  const activeOrders = orders.filter(o => o.status !== 'PAID' && o.status !== 'CANCELLED');
  // The server says what is still owed, in total and per line: discounts,
  // kuver, combos and earlier payments are already worked into it.
  const { bills, isReady } = usePayableBills(activeOrders.map(o => o.id), isOpen);
  const totalKurus = bills.reduce((sum, b) => sum + Math.max(0, kurus(b.remainingAmount)), 0);
  const totalAmount = totalKurus / 100;
  const allItems = bills.flatMap(b =>
    b.items
      .filter(item => item.remainingQuantity > 0 && kurus(item.remainingTotal) > 0)
      .map(item => ({ ...item, orderId: b.orderId })),
  );
  const maxPeople = Math.max(2, Math.min(MAX_PEOPLE, totalKurus));

  // Start over whenever the window opens or the amount owed changes: shares
  // worked out for another total are wrong.
  useEffect(() => {
    if (!isOpen) return;
    setEntries([newEntry(1), newEntry(2)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, totalKurus]);
  useEffect(() => {
    if (!isOpen) return;
    setSplitType('EQUAL');
    setNumberOfPeople(2);
    setEqualMethods(['CASH', 'CASH']);
    setUnfinished([]);
  }, [isOpen]);

  // Sync equalMethods array with numberOfPeople
  useEffect(() => {
    setEqualMethods(prev => {
      if (prev.length === numberOfPeople) return prev;
      if (prev.length < numberOfPeople) {
        return [...prev, ...Array(numberOfPeople - prev.length).fill('CASH')];
      }
      return prev.slice(0, numberOfPeople);
    });
  }, [numberOfPeople]);

  // Equal shares in whole kuruş; the last person takes the odd ones.
  const equalAmounts = useMemo(() => {
    if (splitType !== 'EQUAL' || numberOfPeople < 2) return [];
    const base = Math.floor(totalKurus / numberOfPeople);
    const amounts: number[] = Array(numberOfPeople).fill(base / 100);
    amounts[numberOfPeople - 1] = (totalKurus - base * (numberOfPeople - 1)) / 100;
    return amounts;
  }, [totalKurus, numberOfPeople, splitType]);

  const splitKurus =
    splitType === 'EQUAL' ? totalKurus : entries.reduce((sum, e) => sum + kurus(e.amount), 0);
  const remaining = (totalKurus - splitKurus) / 100;
  // Short or over: either way the payments would not match the bill.
  const splitDoesNotReconcile = splitKurus !== totalKurus;

  const addEntry = () => {
    setEntries(prev => [...prev, newEntry(prev.length + 1)]);
  };

  const removeEntry = (index: number) => {
    if (entries.length <= 2) return;
    setEntries(prev => prev.filter((_, i) => i !== index));
  };

  const updateEntry = (index: number, field: keyof SplitEntry, value: any) => {
    setEntries(prev => prev.map((e, i) => i === index ? { ...e, [field]: value } : e));
  };

  const itemsKurus = (ids: string[], orderId?: string) =>
    allItems
      .filter(it => ids.includes(it.orderItemId) && (!orderId || it.orderId === orderId))
      .reduce((sum, it) => sum + kurus(it.remainingTotal), 0);

  const toggleItemForEntry = (entryIndex: number, itemId: string) => {
    setEntries(prev => prev.map((e, i) => {
      if (i !== entryIndex) return e;
      const ids = e.selectedItemIds.includes(itemId)
        ? e.selectedItemIds.filter(id => id !== itemId)
        : [...e.selectedItemIds, itemId];
      return { ...e, selectedItemIds: ids, amount: itemsKurus(ids) / 100 };
    }));
  };

  // Entries keep their amount when they switch between tabs, so each tab
  // starts from empty ones.
  const changeSplitType = (type: SplitType) => {
    if (type === splitType) return;
    setSplitType(type);
    setEntries(prev => prev.map(e => ({ ...e, amount: 0, selectedItemIds: [] })));
  };

  const planSplit = (): SplitStep[] => {
    const people =
      splitType === 'EQUAL'
        ? equalAmounts.map((amount, i) => ({
            left: kurus(amount),
            method: equalMethods[i] || 'CASH',
            label: `${t('billSplit.person')} ${i + 1}`,
            itemIds: [] as string[],
          }))
        : entries.map(e => ({
            left: kurus(e.amount),
            method: e.method,
            label: e.label,
            itemIds: e.selectedItemIds,
          }));

    return bills
      .map(bill => {
        const payments: SplitPaymentEntry[] = [];
        let owed = kurus(bill.remainingAmount);
        for (const person of people) {
          const share =
            splitType === 'BY_ITEMS'
              ? itemsKurus(person.itemIds, bill.orderId)
              : Math.min(person.left, owed);
          if (share <= 0) continue;
          person.left -= share;
          owed -= share;
          payments.push({
            amount: share / 100,
            method: person.method,
            label: person.label,
            ...(splitType === 'BY_ITEMS'
              ? {
                  orderItemIds: person.itemIds.filter(id =>
                    bill.items.some(it => it.orderItemId === id),
                  ),
                }
              : {}),
          });
        }
        return { orderId: bill.orderId, payments };
      })
      .filter(step => step.payments.length > 0);
  };

  const handleConfirm = async () => {
    if (running.current) return;
    running.current = true;
    let steps = unfinished.length > 0 ? unfinished : planSplit();
    try {
      // One bill at a time, so a refusal stops before the next one.
      while (steps.length > 0) {
        await onConfirm(steps[0].orderId, splitType, steps[0].payments);
        steps = steps.slice(1);
      }
      setUnfinished([]);
      onDone();
    } catch {
      // The reason is already on screen (mutation onError).
      setUnfinished(steps.length < bills.length ? steps : []);
    } finally {
      running.current = false;
    }
  };

  if (!isOpen || (activeOrders.length === 0 && unfinished.length === 0)) return null;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={t('billSplit.title')} size="lg">
      <div className="space-y-5">
        {/* Total */}
        <div className="bg-slate-50 rounded-xl p-4 flex items-center justify-between">
          <div>
            <span className="text-slate-600 font-medium">{t('billSplit.total')}</span>
            {activeOrders.length > 1 && (
              <span className="text-xs text-slate-400 ml-2">({t('bills.count', { count: activeOrders.length })})</span>
            )}
          </div>
          <span className="text-2xl font-bold text-slate-900">{formatCurrency(totalAmount)}</span>
        </div>

        {/* Split Type Selector */}
        <div>
          <label className="text-sm font-medium text-slate-700 mb-2 block">{t('billSplit.splitType')}</label>
          <div className="grid grid-cols-3 gap-2">
            {([
              { type: 'EQUAL' as SplitType, icon: Users, label: t('billSplit.equal') },
              { type: 'BY_ITEMS' as SplitType, icon: List, label: t('billSplit.byItems') },
              { type: 'CUSTOM' as SplitType, icon: DollarSign, label: t('billSplit.custom') },
            ]).map(({ type, icon: Icon, label }) => (
              <button
                key={type}
                onClick={() => changeSplitType(type)}
                className={`flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition-all ${
                  splitType === type
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                    : 'border-slate-200 hover:border-slate-300 text-slate-600'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span className="text-sm font-medium">{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* EQUAL SPLIT */}
        {splitType === 'EQUAL' && (
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium text-slate-700 mb-2 block">
                {t('billSplit.numberOfPeople')}
              </label>
              <div className="flex items-center gap-3">
                {[2, 3, 4, 5, 6].filter(n => n <= maxPeople).map(n => (
                  <button
                    key={n}
                    onClick={() => setNumberOfPeople(n)}
                    className={`w-12 h-12 rounded-xl font-bold text-lg transition-all ${
                      numberOfPeople === n
                        ? 'bg-indigo-500 text-white shadow-md'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {n}
                  </button>
                ))}
                <input
                  type="number"
                  min={2}
                  max={maxPeople}
                  value={numberOfPeople}
                  onChange={e => setNumberOfPeople(Math.min(maxPeople, Math.max(2, parseInt(e.target.value) || 2)))}
                  className="w-16 h-12 rounded-xl border border-slate-200 text-center font-bold text-lg"
                />
              </div>
            </div>

            {/* Per-person breakdown with method selection */}
            <div className="space-y-2">
              {equalAmounts.map((amount, i) => (
                <div key={i} className="flex flex-wrap items-center gap-3 bg-indigo-50/60 rounded-xl px-4 py-3">
                  <span className="text-sm font-medium text-indigo-900 flex-1">
                    {t('billSplit.person')} {i + 1}
                  </span>
                  <div className="flex gap-1">
                    {METHODS.map(({ value, icon: MIcon, labelKey }) => (
                      <button
                        key={value}
                        type="button"
                        title={t(labelKey)}
                        aria-label={t(labelKey)}
                        onClick={() => setEqualMethods(prev => prev.map((m, idx) => idx === i ? value : m))}
                        className={`p-1.5 rounded-lg transition-all ${
                          (equalMethods[i] || 'CASH') === value
                            ? 'bg-indigo-200 text-indigo-700'
                            : 'bg-white/60 text-slate-400 hover:bg-white'
                        }`}
                      >
                        <MIcon className="h-3.5 w-3.5" />
                      </button>
                    ))}
                    <MealCardSelect
                      cards={mealCards}
                      value={equalMethods[i] || 'CASH'}
                      onChange={(card) => setEqualMethods(prev => prev.map((m, idx) => idx === i ? card : m))}
                    />
                  </div>
                  <span className="font-bold text-indigo-700 w-24 text-right">
                    {formatCurrency(amount)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* BY ITEMS SPLIT */}
        {splitType === 'BY_ITEMS' && (
          <div className="space-y-4 max-h-80 overflow-y-auto">
            {entries.map((entry, eIdx) => (
              <div key={eIdx} className="border border-slate-200 rounded-xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <input
                    value={entry.label}
                    onChange={e => updateEntry(eIdx, 'label', e.target.value)}
                    className="font-semibold text-slate-900 bg-transparent border-b border-transparent focus:border-indigo-300 outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-indigo-600">{formatCurrency(entry.amount)}</span>
                    {entries.length > 2 && (
                      <button
                        onClick={() => removeEntry(eIdx)}
                        className="p-1 rounded hover:bg-red-50 text-slate-400 hover:text-red-500"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                {/* Method selector */}
                <div className="flex gap-1 mb-3">
                  {METHODS.map(({ value, icon: MIcon, labelKey }) => (
                    <button
                      key={value}
                      type="button"
                      title={t(labelKey)}
                      aria-label={t(labelKey)}
                      onClick={() => updateEntry(eIdx, 'method', value)}
                      className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs transition-all ${
                        entry.method === value
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      <MIcon className="h-3 w-3" />
                      {t(labelKey)}
                    </button>
                  ))}
                  <MealCardSelect
                    cards={mealCards}
                    value={entry.method}
                    onChange={(card) => updateEntry(eIdx, 'method', card)}
                  />
                </div>
                {/* Items */}
                <div className="space-y-1">
                  {allItems.map(item => {
                    const isSelected = entry.selectedItemIds.includes(item.orderItemId);
                    const isUsedByOther = !isSelected && entries.some((e, i) => i !== eIdx && e.selectedItemIds.includes(item.orderItemId));
                    return (
                      <button
                        key={`${eIdx}-${item.orderItemId}`}
                        onClick={() => !isUsedByOther && toggleItemForEntry(eIdx, item.orderItemId)}
                        disabled={isUsedByOther}
                        className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-all ${
                          isSelected
                            ? 'bg-indigo-50 border border-indigo-200 text-indigo-900'
                            : isUsedByOther
                              ? 'bg-slate-50 text-slate-300 cursor-not-allowed'
                              : 'bg-white border border-slate-100 hover:border-slate-200 text-slate-700'
                        }`}
                      >
                        <span>
                          {item.remainingQuantity}x {item.productName}
                        </span>
                        <span className="font-medium">{formatCurrency(Number(item.remainingTotal))}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={addEntry} className="w-full">
              <Plus className="h-4 w-4 mr-1" /> {t('billSplit.addSplit')}
            </Button>
          </div>
        )}

        {/* CUSTOM SPLIT */}
        {splitType === 'CUSTOM' && (
          <div className="space-y-3 max-h-80 overflow-y-auto">
            {entries.map((entry, eIdx) => (
              <div key={eIdx} className="flex flex-wrap items-center gap-3 bg-slate-50 rounded-xl p-3">
                <input
                  value={entry.label}
                  onChange={e => updateEntry(eIdx, 'label', e.target.value)}
                  className="flex-1 min-w-0 text-sm font-medium bg-white rounded-lg px-3 py-2 border border-slate-200"
                />
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={entry.amount || ''}
                  onChange={e => updateEntry(eIdx, 'amount', parseFloat(e.target.value) || 0)}
                  placeholder={t('billSplit.amount')}
                  className="w-28 text-sm font-bold bg-white rounded-lg px-3 py-2 border border-slate-200 text-right"
                />
                <div className="flex gap-1">
                  {METHODS.map(({ value, icon: MIcon, labelKey }) => (
                    <button
                      key={value}
                      type="button"
                      title={t(labelKey)}
                      aria-label={t(labelKey)}
                      onClick={() => updateEntry(eIdx, 'method', value)}
                      className={`p-2 rounded-lg transition-all ${
                        entry.method === value
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-white text-slate-400 hover:bg-slate-100'
                      }`}
                    >
                      <MIcon className="h-4 w-4" />
                    </button>
                  ))}
                  <MealCardSelect
                    cards={mealCards}
                    value={entry.method}
                    onChange={(card) => updateEntry(eIdx, 'method', card)}
                  />
                </div>
                {entries.length > 2 && (
                  <button
                    onClick={() => removeEntry(eIdx)}
                    className="p-2 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={addEntry} className="w-full">
              <Plus className="h-4 w-4 mr-1" /> {t('billSplit.addSplit')}
            </Button>
          </div>
        )}

        {/* Remaining indicator */}
        {splitType !== 'EQUAL' && (
          <div className={`flex items-center justify-between px-4 py-3 rounded-xl ${
            remaining === 0 ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'
          }`}>
            <span className="text-sm font-medium">{t('billSplit.remaining')}</span>
            {/* Signed, NOT Math.max(0,…): an over-split (entries sum ABOVE the
                bill) is negative here — clamping it to 0 hid the overage and
                misleadingly read "remaining: 0" while the amounts didn't
                reconcile. Show the real figure so the cashier can correct it. */}
            <span className="font-bold">{formatCurrency(remaining)}</span>
          </div>
        )}

        {unfinished.length > 0 && (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {t('billSplit.unfinished', { count: unfinished.length })}
          </p>
        )}

        {/* Actions */}
        <div className="flex justify-end gap-3 pt-2 border-t">
          <Button variant="outline" onClick={onClose} disabled={isLoading}>
            {t('common:app.cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={handleConfirm}
            disabled={
              isLoading ||
              (unfinished.length === 0 && (!isReady || totalKurus === 0 || splitDoesNotReconcile))
            }
          >
            {isLoading ? (
              <Spinner size="sm" color="white" />
            ) : (
              <>
                <Split className="h-4 w-4 mr-2" />
                {t('billSplit.collectAll')}
              </>
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default BillSplitModal;
