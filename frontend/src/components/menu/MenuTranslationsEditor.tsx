import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Languages } from 'lucide-react';
import type { MenuTextTranslations } from '../../types';

/** Menu languages a guest can pick in the QR menu, besides the original. */
export const MENU_LANGS = ['en', 'ru', 'ar', 'uz', 'tr'] as const;

const LANG_LABEL: Record<string, string> = {
  en: 'English',
  ru: 'Русский',
  ar: 'العربية',
  uz: "O'zbekcha",
  tr: 'Türkçe',
};

interface Props {
  value: MenuTextTranslations | undefined;
  onChange: (next: MenuTextTranslations) => void;
  /** Show a description field too (products, categories with text). */
  withDescription?: boolean;
}

/**
 * Collapsible "Diğer dillerde" block: name (and description) per QR menu
 * language. Empty fields mean "show the original text".
 */
export default function MenuTranslationsEditor({
  value,
  onChange,
  withDescription = true,
}: Props) {
  const { t } = useTranslation('menu');
  const filled = MENU_LANGS.filter((l) => value?.[l]?.name).length;
  const [open, setOpen] = useState(false);

  const set = (lang: string, field: 'name' | 'description', text: string) => {
    const prev = value ?? {};
    const entry = { ...(prev[lang] ?? {}), [field]: text };
    onChange({ ...prev, [lang]: entry });
  };

  return (
    <div className="rounded-lg border border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm font-medium text-slate-700"
      >
        <span className="flex items-center gap-2">
          <Languages className="h-4 w-4 text-slate-500" />
          {t('translations.title')}
          <span className="text-xs font-normal text-slate-500">
            {t('translations.filled', { count: filled, total: MENU_LANGS.length })}
          </span>
        </span>
        <ChevronDown
          className={`h-4 w-4 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="space-y-3 border-t border-slate-200 px-3 py-3">
          <p className="text-xs text-slate-500">{t('translations.hint')}</p>
          {MENU_LANGS.map((lang) => (
            <div key={lang} className="grid gap-2 sm:grid-cols-[90px_1fr]">
              <span className="pt-2 text-xs font-medium text-slate-600">
                {LANG_LABEL[lang]}
              </span>
              <div className="space-y-2">
                <input
                  type="text"
                  maxLength={120}
                  dir={lang === 'ar' ? 'rtl' : undefined}
                  aria-label={t('translations.nameIn', { lang: LANG_LABEL[lang] })}
                  placeholder={t('translations.namePlaceholder')}
                  value={value?.[lang]?.name ?? ''}
                  onChange={(e) => set(lang, 'name', e.target.value)}
                  className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
                />
                {withDescription && (
                  <textarea
                    rows={2}
                    maxLength={600}
                    dir={lang === 'ar' ? 'rtl' : undefined}
                    aria-label={t('translations.descriptionIn', { lang: LANG_LABEL[lang] })}
                    placeholder={t('translations.descriptionPlaceholder')}
                    value={value?.[lang]?.description ?? ''}
                    onChange={(e) => set(lang, 'description', e.target.value)}
                    className="w-full rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
