import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, ChefHat } from 'lucide-react';
import LegalMarkdown from './LegalMarkdown';
import { PRIVACY_POLICY, PRIVACY_UPDATED } from './privacyPolicy';

const PrivacyPolicyPage: React.FC = () => {
  const { i18n } = useTranslation();
  const isEnglish = i18n.language === 'en';

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Header */}
      <header className="bg-white shadow-sm sticky top-0 z-10">
        <div className="max-w-4xl mx-auto px-4 py-4 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 text-primary-600 hover:text-primary-700">
            <ArrowLeft className="w-5 h-5" />
            <span className="font-medium">{isEnglish ? 'Back to Home' : 'Ana Sayfaya Dön'}</span>
          </Link>
          <div className="flex items-center gap-2">
            <ChefHat className="w-6 h-6 text-primary-600" />
            <span className="font-heading font-bold text-slate-900">HummyTummy</span>
          </div>
        </div>
      </header>

      {/* Content */}
      <main className="max-w-4xl mx-auto px-4 py-8 md:py-12">
        <div className="bg-white rounded-2xl shadow-sm p-6 md:p-10">
          <h1 className="text-3xl md:text-4xl font-heading font-bold text-slate-900 mb-2">
            {isEnglish ? 'Privacy Policy' : 'Gizlilik Politikası'}
          </h1>
          <p className="text-slate-500 mb-8">
            {isEnglish ? `Last updated: ${PRIVACY_UPDATED.en}` : `Son güncelleme: ${PRIVACY_UPDATED.tr}`}
          </p>

          <LegalMarkdown>{PRIVACY_POLICY[isEnglish ? 'en' : 'tr']}</LegalMarkdown>
        </div>
      </main>

      {/* Footer */}
      <footer className="bg-slate-900 text-white py-8 mt-12">
        <div className="max-w-4xl mx-auto px-4 text-center">
          <p className="text-slate-400">
            © {new Date().getFullYear()} HummyTummy. {isEnglish ? 'All rights reserved.' : 'Tüm hakları saklıdır.'}
          </p>
          <div className="flex justify-center gap-6 mt-4">
            <Link to="/privacy" className="text-primary-400 hover:text-primary-300 transition-colors">
              {isEnglish ? 'Privacy Policy' : 'Gizlilik Politikası'}
            </Link>
            <Link to="/terms" className="text-slate-400 hover:text-white transition-colors">
              {isEnglish ? 'Terms of Service' : 'Hizmet Şartları'}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default PrivacyPolicyPage;
