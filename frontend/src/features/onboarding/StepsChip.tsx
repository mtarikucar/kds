import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ListChecks, TrendingUp } from 'lucide-react';
import Modal from '../../components/ui/Modal';
import OnTop from '../../components/ui/OnTop';
import FirstStepsChecklist, { useFirstStepsCount } from './FirstStepsChecklist';
import { useSetupProgress } from './setupApi';

/**
 * One button over the venue: the first steps of a new restaurant, and once
 * those are behind it, the way to the growth page.
 */
export default function StepsChip({ className = '' }: { className?: string }) {
  const { t } = useTranslation(['common', 'grow']);
  const [open, setOpen] = useState(false);
  const { isLoading } = useSetupProgress();
  const first = useFirstStepsCount();
  const look = `h-11 px-3.5 flex items-center gap-2 text-sm font-semibold ${className}`;
  if (isLoading) return null;
  if (!first && !open) {
    return (
      <Link to="/admin/grow" className={look}>
        <TrendingUp className="h-5 w-5 text-[#f2600c]" aria-hidden /> {t('grow:title')}
      </Link>
    );
  }
  const title = t('common:firstSteps.title');
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={look}>
        <ListChecks className="h-5 w-5 text-[#f2600c]" aria-hidden /> {title}
        {first && (
          <span className="rounded-full bg-[#f2600c]/[.12] px-2 py-0.5 text-xs font-bold tabular-nums text-[#b8430a]">
            {first.done}/{first.total}
          </span>
        )}
      </button>
      <OnTop>
        <Modal isOpen={open} onClose={() => setOpen(false)} title={title} size="xl">
          <FirstStepsChecklist />
        </Modal>
      </OnTop>
    </>
  );
}
