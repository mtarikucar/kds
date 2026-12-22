import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Card, CardHeader, CardTitle, CardContent } from '../ui/Card';
import Button from '../ui/Button';
import { Save, RotateCcw, Palette, Type, Layout, QrCode, Eye, Sparkles, ChevronDown, ChevronUp } from 'lucide-react';
import type { QrMenuSettings, UpdateQrSettingsDto } from '../../types';
import QrCodeDisplay from './QrCodeDisplay';
import MenuPreview from './MenuPreview';
import { DEFAULT_MENU_COLORS } from '../../features/qr-menu/theme';
import api from '../../lib/api';
import { MAX_LOGO_SIZE, colorThemes, designTemplates } from './designEditor.constants';
import TemplatesTab from './tabs/TemplatesTab';
import ColorsTab from './tabs/ColorsTab';
import TypographyTab from './tabs/TypographyTab';
import LayoutTab from './tabs/LayoutTab';
import QrTab from './tabs/QrTab';

interface DesignEditorProps {
  settings: QrMenuSettings;
  onUpdate: (updates: UpdateQrSettingsDto) => void;
  isUpdating?: boolean;
  tenant?: { id: string; name: string };
}

const DesignEditor = ({ settings, onUpdate, isUpdating, tenant }: DesignEditorProps) => {
  const { t } = useTranslation('common');
  const [formData, setFormData] = useState<UpdateQrSettingsDto>({
    logoUrl: settings.logoUrl ?? undefined,
    primaryColor: settings.primaryColor,
    secondaryColor: settings.secondaryColor,
    backgroundColor: settings.backgroundColor,
    fontFamily: settings.fontFamily,
    showRestaurantInfo: settings.showRestaurantInfo,
    showPrices: settings.showPrices,
    showDescription: settings.showDescription,
    showImages: settings.showImages,
    layoutStyle: settings.layoutStyle,
    itemsPerRow: settings.itemsPerRow,
    enableTableQR: settings.enableTableQR,
    tableQRMessage: settings.tableQRMessage,
  });

  const [showColorPicker, setShowColorPicker] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'templates' | 'colors' | 'typography' | 'layout' | 'qr'>('templates');
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(true);

  useEffect(() => {
    setFormData({
      logoUrl: settings.logoUrl ?? undefined,
      primaryColor: settings.primaryColor,
      secondaryColor: settings.secondaryColor,
      backgroundColor: settings.backgroundColor,
      fontFamily: settings.fontFamily,
      showRestaurantInfo: settings.showRestaurantInfo,
      showPrices: settings.showPrices,
      showDescription: settings.showDescription,
      showImages: settings.showImages,
      layoutStyle: settings.layoutStyle,
      itemsPerRow: settings.itemsPerRow,
      enableTableQR: settings.enableTableQR,
      tableQRMessage: settings.tableQRMessage,
    });
  }, [settings]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdate(formData);
  };

  const handleReset = () => {
    setFormData({
      logoUrl: formData.logoUrl,
      ...DEFAULT_MENU_COLORS,
      fontFamily: 'Inter',
      showRestaurantInfo: true,
      showPrices: true,
      showDescription: true,
      showImages: true,
      layoutStyle: 'LIST',
      itemsPerRow: 2,
      enableTableQR: true,
      tableQRMessage: t('admin.scanToViewMenu'),
    });
  };

  const applyTheme = (theme: typeof colorThemes[0]) => {
    setFormData({
      ...formData,
      primaryColor: theme.primary,
      secondaryColor: theme.secondary,
      backgroundColor: theme.background
    });
  };

  const applyTemplate = (template: typeof designTemplates[0]) => {
    setFormData({
      ...formData,
      ...template.settings,
      layoutStyle: template.settings.layoutStyle as 'LIST' | 'GRID' | 'COMPACT',
    });
  };

  const [isUploadingLogo, setIsUploadingLogo] = useState(false);

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Check file size
      if (file.size > MAX_LOGO_SIZE) {
        toast.error(t('common:qrDesigner.logoTooLarge', 'Logo file is too large. Maximum size is 5MB.'));
        e.target.value = '';
        return;
      }

      // Check file type
      if (!file.type.startsWith('image/')) {
        toast.error(t('common:qrDesigner.invalidFileType', 'Please upload an image file.'));
        e.target.value = '';
        return;
      }

      setIsUploadingLogo(true);
      try {
        const formDataUpload = new FormData();
        formDataUpload.append('logo', file);

        const response = await api.post('/upload/logo', formDataUpload, {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        });

        setFormData({ ...formData, logoUrl: response.data.url });
        toast.success(t('common:qrDesigner.logoUploaded', 'Logo uploaded successfully'));
      } catch (error: any) {
        console.error('Logo upload failed:', error);
        toast.error(error.response?.data?.message || t('common:qrDesigner.logoUploadFailed', 'Failed to upload logo'));
      } finally {
        setIsUploadingLogo(false);
        e.target.value = '';
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Tab Navigation */}
      <div className="border-b border-slate-200">
        <nav className="-mb-px flex flex-wrap gap-4">
          {[
            { id: 'templates', label: t('admin.templates'), icon: Sparkles },
            { id: 'colors', label: t('admin.colors'), icon: Palette },
            { id: 'typography', label: t('admin.typography'), icon: Type },
            { id: 'layout', label: t('admin.layout'), icon: Layout },
            { id: 'qr', label: t('admin.qrStyle'), icon: QrCode }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id as any)}
              className={`
                py-3 px-4 border-b-2 font-medium text-sm flex items-center gap-2 transition-colors
                ${activeTab === tab.id
                  ? 'border-primary-500 text-primary-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
                }
              `}
            >
              <tab.icon className="h-4 w-4" />
              {tab.label}
            </button>
          ))}
        </nav>
      </div>

      {/* Two Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Settings Panel - Left Side */}
        <div className="lg:col-span-2">
          <form onSubmit={handleSubmit} className="space-y-6">
        {/* Templates Tab */}
        {activeTab === 'templates' && (
          <TemplatesTab onApplyTemplate={applyTemplate} />
        )}

        {/* Colors Tab */}
        {activeTab === 'colors' && (
          <ColorsTab
            formData={formData}
            setFormData={setFormData}
            showColorPicker={showColorPicker}
            setShowColorPicker={setShowColorPicker}
            onApplyTheme={applyTheme}
          />
        )}

        {/* Typography Tab */}
        {activeTab === 'typography' && (
          <TypographyTab
            formData={formData}
            setFormData={setFormData}
            isUploadingLogo={isUploadingLogo}
            onLogoUpload={handleLogoUpload}
          />
        )}

        {/* Layout Tab */}
        {activeTab === 'layout' && (
          <LayoutTab formData={formData} setFormData={setFormData} />
        )}

        {/* QR Style Tab */}
        {activeTab === 'qr' && (
          <QrTab formData={formData} setFormData={setFormData} />
        )}

            <div className="flex gap-3 sticky bottom-0 bg-white pt-4 pb-2 border-t border-slate-200">
              <Button
                type="submit"
                variant="primary"
                isLoading={isUpdating}
                className="flex items-center gap-2"
              >
                <Save className="h-4 w-4" />
                {t('common:qrDesigner.saveAllChanges')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleReset}
                className="flex items-center gap-2"
              >
                <RotateCcw className="h-4 w-4" />
                {t('common:qrDesigner.resetToDefaults')}
              </Button>
            </div>
          </form>
        </div>

        {/* Preview Panel - Right Side (Sticky) */}
        <div className="lg:col-span-1">
          <div className="sticky top-6 space-y-6">
            {/* QR Code Preview */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <QrCode className="h-4 w-4" />
                  {t('admin.qrCodePreview')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="bg-gradient-to-br from-gray-50 to-white p-4 rounded-xl border-2 border-slate-200 shadow-inner text-center">
                    <QrCodeDisplay
                      qrCode={{
                        id: 'preview',
                        type: 'TENANT',
                        url: tenant ? `${window.location.origin}/qr-menu/${tenant.id}` : '#',
                        qrDataUrl: '',
                        label: t('common:qrDesigner.mainQRCode')
                      }}
                      tenant={tenant}
                      compact
                      caption={formData.tableQRMessage}
                      settings={{ primaryColor: formData.primaryColor }}
                    />
                  </div>
                  <div className="text-center">
                    <p className="text-xs text-slate-500">{t('common:qrDesigner.liveQRCodePreview')}</p>
                    <p className="text-xs text-slate-400">{t('common:qrDesigner.updatesAutomatically')}</p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Menu Preview */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2">
                    <Eye className="h-4 w-4" />
                    {t('common:qrDesigner.menuPreview')}
                  </CardTitle>
                  <button
                    type="button"
                    onClick={() => setIsPreviewExpanded(!isPreviewExpanded)}
                    aria-expanded={isPreviewExpanded}
                    aria-label={t('common:qrDesigner.menuPreview')}
                    className="p-1 hover:bg-slate-100 rounded transition-colors"
                  >
                    {isPreviewExpanded ? (
                      <ChevronUp className="h-4 w-4 text-slate-600" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-slate-600" />
                    )}
                  </button>
                </div>
              </CardHeader>
              {isPreviewExpanded && (
                <CardContent>
                  {tenant && <MenuPreview tenantId={tenant.id} settings={formData} />}
                </CardContent>
              )}
            </Card>

            {/* Color Swatches */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Palette className="h-4 w-4" />
                  {t('common:qrDesigner.currentColors')}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div 
                      className="w-8 h-8 rounded-lg border-2 border-slate-300 shadow-sm" 
                      style={{ backgroundColor: formData.primaryColor }}
                    />
                    <div>
                      <p className="text-sm font-medium text-slate-900">{t('common:qrDesigner.primary')}</p>
                      <p className="text-xs text-slate-500 font-mono">{formData.primaryColor}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div 
                      className="w-8 h-8 rounded-lg border-2 border-slate-300 shadow-sm" 
                      style={{ backgroundColor: formData.secondaryColor }}
                    />
                    <div>
                      <p className="text-sm font-medium text-slate-900">{t('common:qrDesigner.secondary')}</p>
                      <p className="text-xs text-slate-500 font-mono">{formData.secondaryColor}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div 
                      className="w-8 h-8 rounded-lg border-2 border-slate-300 shadow-sm" 
                      style={{ backgroundColor: formData.backgroundColor }}
                    />
                    <div>
                      <p className="text-sm font-medium text-slate-900">{t('common:qrDesigner.background')}</p>
                      <p className="text-xs text-slate-500 font-mono">{formData.backgroundColor}</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DesignEditor;
