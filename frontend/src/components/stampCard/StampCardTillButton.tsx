import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Gift, Stamp } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import {
  addStamps,
  lookupStampCard,
  lookupWheelPrize,
  redeemStampReward,
  redeemWheelPrize,
  useStampCardSettings,
  useWheelSettings,
  type StaffCardLookup,
  type WheelPrize,
} from '../../features/stampCard/stampCardApi';
import StampDots from './StampDots';
import { rewardsHere } from '../../features/nativeApp/appPages';

function useStampCardEnabled() {
  const { data: settings } = useStampCardSettings();
  const { data: wheel } = useWheelSettings();
  return rewardsHere() && (!!settings?.enabled || !!wheel?.enabled);
}

/** Opens the dialog below. Hidden when the business has no stamp card. */
export default function StampCardTillButton({ onClick }: { onClick: () => void }) {
  const { t } = useTranslation('customers');
  if (!useStampCardEnabled()) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-12 items-center gap-2.5 rounded-lg border border-slate-200 bg-white px-3 text-start text-sm font-medium text-slate-900 hover:bg-slate-50"
      data-testid="stamp-card-till"
    >
      <Stamp className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
      <span className="flex-1">{t('stampCard.tillButton')}</span>
    </button>
  );
}

/**
 * Till side of the damga kartı: the guest shows the 6-digit code on their
 * phone, staff types it, adds stamps or hands over the reward.
 */
export function StampCardTillDialog({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation('customers');
  const [code, setCode] = useState('');
  const [card, setCard] = useState<StaffCardLookup | null>(null);
  const [prize, setPrize] = useState<WheelPrize | null>(null);
  const [busy, setBusy] = useState(false);

  // 6 digits = a stamp card; 6 letters/digits with a letter = a wheel prize.
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const isCardCode = /^\d{6}$/.test(clean);
  const isPrizeCode = /^[A-Z0-9]{6}$/.test(clean) && /[A-Z]/.test(clean);

  const close = () => {
    onClose();
    setCode('');
    setCard(null);
    setPrize(null);
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('stampCard.tillFailed')));
    } finally {
      setBusy(false);
    }
  };

  const find = () =>
    run(async () => {
      setCard(null);
      setPrize(null);
      if (isCardCode) setCard(await lookupStampCard(clean));
      else if (isPrizeCode) setPrize(await lookupWheelPrize(clean));
    });

  const markPrizeUsed = () =>
    run(async () => {
      if (!prize) return;
      setPrize(await redeemWheelPrize(prize.code));
      toast.success(t('wheel.prizeUsed', { prize: prize.prizeLabel }));
    });

  const add = (n: number) =>
    run(async () => {
      if (!card) return;
      const res = await addStamps(card.customer.code, n);
      setCard({ ...card, card: res.card });
      toast.success(
        res.multiplier > 1
          ? t('stampCard.addedBonus', { count: res.added, multiplier: res.multiplier })
          : t('stampCard.added', { count: res.added }),
      );
    });

  const redeem = () =>
    run(async () => {
      if (!card) return;
      const res = await redeemStampReward(card.customer.code);
      setCard({ ...card, card: res.card });
      toast.success(t('stampCard.redeemed', { reward: res.redeemed }));
    });

  return (
    <Modal isOpen={isOpen} onClose={close} title={t('stampCard.tillTitle')} size="sm">
      <div className="space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            find();
          }}
          className="flex gap-2"
        >
          <input
            autoFocus
            autoCapitalize="characters"
            maxLength={7}
            placeholder="123456 / K7Q4M2"
            aria-label={t('stampCard.codeLabel')}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, ''));
              setCard(null);
              setPrize(null);
            }}
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-center text-xl tracking-[0.3em]"
          />
          <Button type="submit" disabled={busy || (!isCardCode && !isPrizeCode)}>
            {t('stampCard.find')}
          </Button>
        </form>
        <p className="text-xs text-slate-500">{t('stampCard.tillHint')}</p>

        {prize && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <p className="text-sm text-slate-500">{t('wheel.prizeOf', { name: prize.customerName })}</p>
            <p className="text-lg font-semibold text-slate-900">{prize.prizeLabel}</p>
            {prize.status === 'ISSUED' ? (
              <Button type="button" className="w-full" disabled={busy} onClick={markPrizeUsed}>
                <Gift className="mr-2 h-4 w-4" />
                {t('wheel.markUsed')}
              </Button>
            ) : (
              <p className="rounded-md bg-red-50 px-2 py-1 text-sm font-medium text-red-700">
                {t(`wheel.status.${prize.status}`)}
              </p>
            )}
          </div>
        )}

        {card && (
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex items-baseline justify-between">
              <p className="font-semibold text-slate-900">{card.customer.name}</p>
              <p className="text-sm text-slate-600">
                {t('stampCard.progress', { stamps: card.card.progress, required: card.card.stampsRequired })}
              </p>
            </div>
            <StampDots required={card.card.stampsRequired} filled={card.card.progress} size="sm" />
            {card.card.bonusMultiplier > 1 && (
              <p className="rounded-md bg-amber-50 px-2 py-1 text-xs font-medium text-amber-800">
                {t('stampCard.bonusNow', { count: card.card.bonusMultiplier })}
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" disabled={busy} onClick={() => add(1)}>
                {t('stampCard.addOne')}
              </Button>
              <Button type="button" variant="outline" disabled={busy} onClick={() => add(2)}>
                {t('stampCard.addTwo')}
              </Button>
            </div>
            {card.card.rewardsAvailable > 0 && (
              <Button type="button" className="w-full" disabled={busy} onClick={redeem}>
                <Gift className="mr-2 h-4 w-4" />
                {t('stampCard.giveReward', { reward: card.card.rewardLabel, count: card.card.rewardsAvailable })}
              </Button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
