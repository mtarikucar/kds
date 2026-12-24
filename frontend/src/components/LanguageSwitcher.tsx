import { useTranslation } from 'react-i18next';
import { Globe } from 'lucide-react';
import { useState } from 'react';

export const LANGUAGES = [
  { code: 'en', name: 'English', flag: '🇬🇧' },
  { code: 'tr', name: 'Türkçe', flag: '🇹🇷' },
  { code: 'ru', name: 'Русский', flag: '🇷🇺' },
  { code: 'uz', name: "O'zbek", flag: '🇺🇿' },
  { code: 'ar', name: 'العربية', flag: '🇸🇦' },
];


export function changeLanguage(i18n: { changeLanguage: (code: string) => unknown }, code: string) {
  i18n.changeLanguage(code);
  localStorage.setItem('i18n_language', code);
  document.documentElement.lang = code;
}

const LanguageSwitcher = () => {
  const { i18n } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);


  const currentLanguage = LANGUAGES.find((lang) => lang.code === i18n.language);

  const handleLanguageChange = (languageCode: string) => {
    changeLanguage(i18n, languageCode);
    setIsOpen(false);
  };

  return (
    <div className="relative">
      {/* Language Switcher Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 transition-colors"
        title="Change Language"
        aria-label="Change Language"
      >
        <Globe className="h-5 w-5 text-slate-600" />
        {/* The flag alone identifies the language; the written name only
            earns its ~60px from lg up. Below that the header is the
            tightest row in the app — at 768px the sidebar is already
            docked, leaving it barely 460px for every control it carries. */}
        <span className="text-sm font-medium text-slate-700 hidden sm:inline">
          {currentLanguage?.flag}
        </span>
        <span className="text-sm font-medium text-slate-700 hidden lg:inline">
          {currentLanguage?.name}
        </span>
      </button>

      {/* Language Dropdown */}
      {isOpen && (
        <div className="absolute end-0 z-50 mt-2 w-48 rounded-2xl bg-white shadow-lg">
          <div className="p-2">
            {LANGUAGES.map((language) => (
              <button
                key={language.code}
                onClick={() => handleLanguageChange(language.code)}
                className={`w-full text-left px-4 py-2 rounded-lg transition-colors flex items-center gap-2 ${
                  i18n.language === language.code
                    ? 'bg-blue-100 text-blue-700 font-medium'
                    : 'hover:bg-slate-100 text-slate-700'
                }`}
              >
                <span className="text-lg">{language.flag}</span>
                <span>{language.name}</span>
                {i18n.language === language.code && (
                  <span className="ml-auto text-blue-600">✓</span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default LanguageSwitcher;

