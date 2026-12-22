import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListChecks } from 'lucide-react';
import Modal from '../../components/ui/Modal';
import OnTop from '../../components/ui/OnTop';
import FirstStepsChecklist, { useFirstStepsCount } from './FirstStepsChecklist';
import SetupChecklist, { useSetupItems } from './SetupChecklist';
import { useSetupProgress } from './setupApi';

/**
 * What is left to set up, folded into one button over the venue. Renders
 * nothing once everything is done. The hardware list only appears after the
 * restaurant has taken its first order.
 */
export default function StepsChip({ className = '' }: { className?: string }) {
  const { t } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const { data: progress } = useSetupProgress();
  const first = useFirstStepsCount();
  const setup = useSetupItems();
  const connect = progress?.ready && setup.some((i) => !i.done) ? { done: setup.filter((i) => i.done).length, total: setup.length } : null;
  const count = first ?? connect;
  if (!count && !open) return null;
  const title = t(first ? 'firstSteps.title' : 'hummytummy.setupChecklist.title');
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`h-11 px-3.5 flex items-center gap-2 text-sm font-semibold ${className}`}>
        <ListChecks className="h-5 w-5 text-[#f2600c]" /> {title}
        {count && (
          <span className="rounded-full bg-[#f2600c]/[.12] px-2 py-0.5 text-xs font-bold tabular-nums text-[#b8430a]">
            {count.done}/{count.total}
          </span>
        )}
      </button>
      <OnTop>
        <Modal isOpen={open} onClose={() => setOpen(false)} title={title} size="xl">
          <div className="space-y-4">
            <FirstStepsChecklist />
            {progress?.ready && <SetupChecklist />}
          </div>
        </Modal>
      </OnTop>
    </>
  );
}
