import { useTranslation } from 'react-i18next';
import { Check } from 'lucide-react';
import { baseLang } from '../../features/qr-menu/menuTranslations';
import { cn } from '../../lib/utils';
import BottomSheet from './BottomSheet';

/** Each language in its own words: the reader may know no other. */
export const MENU_LANGUAGES = [
  { code: 'tr', name: 'Türkçe' },
  { code: 'en', name: 'English' },
  { code: 'ar', name: 'العربية' },
  { code: 'ru', name: 'Русский' },
  { code: 'uz', name: "O'zbekcha" },
];

export default function LanguageSheet({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation('common');
  const current = baseLang(i18n.language);
  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={t('common.language', 'Language')}>
      <ul className="px-3 pb-4">
        {MENU_LANGUAGES.map(({ code, name }) => (
          <li key={code}>
            <button
              type="button"
              lang={code}
              aria-current={code === current}
              onClick={() => {
                void i18n.changeLanguage(code);
                onClose();
              }}
              className={cn(
                'flex h-14 w-full items-center justify-between rounded-xl px-3 text-start text-[17px]',
                code === current && 'bg-qr-soft font-semibold',
              )}
            >
              {name}
              {code === current && <Check className="h-5 w-5 text-qr-accent" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
