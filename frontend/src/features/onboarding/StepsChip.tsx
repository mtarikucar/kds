import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListChecks } from 'lucide-react';
import Modal from '../../components/ui/Modal';
import OnTop from '../../components/ui/OnTop';
import FirstStepsChecklist, { useFirstStepsCount } from './FirstStepsChecklist';
import { useSetupProgress } from './setupApi';

/** One button over the venue: the first steps of a new restaurant, gone once they are behind it. */
export default function StepsChip() {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const { isLoading } = useSetupProgress();
  const first = useFirstStepsCount();
  if (isLoading || (!first && !open)) return null;
  const title = t('firstSteps.title');
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-1 flex h-11 items-center gap-2 rounded-lg bg-white px-3.5 text-sm font-semibold text-slate-900 shadow-lg">
        <ListChecks className="h-5 w-5 text-primary-600" aria-hidden /> {title}
        {first && (
          <span className="rounded-chip bg-primary-50 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary-700">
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
