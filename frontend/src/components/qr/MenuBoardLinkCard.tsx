import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Copy, ExternalLink, Tv } from 'lucide-react';
import Button from '../ui/Button';
import { useCategories } from '../../features/menu/menuApi';
import {
  boardUrl,
  DEFAULT_SECONDS,
  type BoardLinkOptions,
} from '../../pages/menu-board/boardLayout';
import { publicOrigin } from '../../lib/env';

const SECONDS = [8, DEFAULT_SECONDS, 20, 30];

const Choice = ({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-pressed={active}
    onClick={onClick}
    className={`min-h-[40px] rounded-lg border px-3 text-sm font-medium transition-colors ${
      active
        ? 'border-primary-600 bg-primary-600 text-white'
        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
    }`}
  >
    {children}
  </button>
);

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div role="group" aria-label={label}>
    <p className="mb-2 text-sm font-medium text-slate-900">{label}</p>
    <div className="flex flex-wrap gap-2">{children}</div>
  </div>
);

/**
 * Builds the link of the TV menu board (/menu-board/:tenantId), so a
 * restaurant can put its menu on any TV browser.
 */
export default function MenuBoardLinkCard({ tenantId }: { tenantId: string }) {
  const { t } = useTranslation('common');
  const { data: categories = [] } = useCategories();
  const [options, setOptions] = useState<BoardLinkOptions>({
    light: false,
    images: true,
    seconds: DEFAULT_SECONDS,
    categories: [],
  });
  const set = (change: Partial<BoardLinkOptions>) => setOptions((o) => ({ ...o, ...change }));
  const url = boardUrl(publicOrigin(), tenantId, options);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success(t('menuBoard.copied'));
    } catch {
      toast.error(t('menuBoard.copyFailed'));
    }
  };
  const toggleCategory = (id: string) =>
    set({
      categories: options.categories.includes(id)
        ? options.categories.filter((c) => c !== id)
        : [...options.categories, id],
    });

  return (
    <section className="max-w-3xl space-y-6 rounded-2xl bg-white shadow-card p-5 md:p-6">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900">
          <Tv className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0">
          <h2 className="font-semibold text-slate-900">{t('menuBoard.title')}</h2>
          <p className="mt-1 text-sm text-slate-600">{t('menuBoard.intro')}</p>
        </div>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Row label={t('menuBoard.background')}>
          <Choice active={!options.light} onClick={() => set({ light: false })}>
            {t('menuBoard.dark')}
          </Choice>
          <Choice active={options.light} onClick={() => set({ light: true })}>
            {t('menuBoard.light')}
          </Choice>
        </Row>
        <Row label={t('menuBoard.content')}>
          <Choice active={options.images} onClick={() => set({ images: true })}>
            {t('menuBoard.withPhotos')}
          </Choice>
          <Choice active={!options.images} onClick={() => set({ images: false })}>
            {t('menuBoard.textOnly')}
          </Choice>
        </Row>
      </div>
      <Row label={t('menuBoard.seconds')}>
        {SECONDS.map((seconds) => (
          <Choice key={seconds} active={options.seconds === seconds} onClick={() => set({ seconds })}>
            {t('menuBoard.secondsValue', { seconds })}
          </Choice>
        ))}
      </Row>
      {categories.length > 1 && (
        <Row label={t('menuBoard.categories')}>
          <Choice active={!options.categories.length} onClick={() => set({ categories: [] })}>
            {t('menuBoard.allCategories')}
          </Choice>
          {categories.map((c) => (
            <Choice key={c.id} active={options.categories.includes(c.id)} onClick={() => toggleCategory(c.id)}>
              {c.name}
            </Choice>
          ))}
        </Row>
      )}

      <div className="space-y-3 border-t border-slate-100 pt-5">
        <code dir="ltr" className="block break-all rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700">
          {url}
        </code>
        <div className="flex flex-wrap gap-2">
          <Button onClick={copy}>
            <Copy className="me-1.5 h-4 w-4" /> {t('menuBoard.copy')}
          </Button>
          <Button variant="outline" onClick={() => window.open(url, '_blank', 'noopener')}>
            <ExternalLink className="me-1.5 h-4 w-4" /> {t('menuBoard.preview')}
          </Button>
        </div>
        <p className="text-sm text-slate-600">{t('menuBoard.how')}</p>
      </div>
    </section>
  );
}
