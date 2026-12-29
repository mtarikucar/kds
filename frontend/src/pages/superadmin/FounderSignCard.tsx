import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { useUpdateFounderSign } from '../../features/superadmin/api/superAdminApi';

/** As FOUNDER_SIGN_MAX in the backend: longer names are too small to read. */
const MAX = 28;

interface Props {
  tenantId: string;
  /** What is up now; empty when nothing is. */
  sign: string;
  /** The business's name, offered as the text. */
  name: string;
}

/** Puts a founding business on the sign of the homepage restaurant, with its consent. */
export default function FounderSignCard({ tenantId, sign, name }: Props) {
  const { t } = useTranslation('superadmin');
  const [text, setText] = useState(sign);
  const [consent, setConsent] = useState(!!sign);
  const save = useUpdateFounderSign();
  const next = text.trim();

  return (
    <form
      className="bg-white rounded-xl border border-zinc-200 p-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(
          { id: tenantId, name: next },
          { onSuccess: () => toast.success(t('tenantDetail.founderSign.saved')) },
        );
      }}
    >
      <h3 className="text-sm font-medium text-zinc-900">{t('tenantDetail.founderSign.title')}</h3>
      <p className="text-xs text-zinc-500 mt-0.5">{t('tenantDetail.founderSign.hint')}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={text}
          maxLength={MAX}
          placeholder={name}
          aria-label={t('tenantDetail.founderSign.label')}
          onChange={(e) => setText(e.target.value)}
          className="w-64 px-3 py-2 text-sm bg-white border border-zinc-200 rounded-lg"
        />
        <button
          type="submit"
          disabled={next === sign || (!!next && !consent) || save.isPending}
          className="px-4 py-2 text-sm font-medium text-white bg-zinc-900 rounded-lg hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
        >
          {t('tenantDetail.founderSign.save')}
        </button>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm text-zinc-700">
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        {t('tenantDetail.founderSign.consent')}
      </label>
    </form>
  );
}
