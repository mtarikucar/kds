import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/utils';
import { SaveStatusIndicator } from '../ui/SaveStatusIndicator';
import Button from '../ui/Button';
import type { AutoSaveStatus } from '../../hooks/useAutoSave';

interface SettingsSectionProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
  saveStatus?: AutoSaveStatus;
  onRetry?: () => void;
  requireManualSave?: boolean;
  onSave?: () => void;
  isSaving?: boolean;
  hasChanges?: boolean;
  saveLabel?: string;
  className?: string;
}

export function SettingsSection({
  title,
  description,
  icon,
  children,
  saveStatus,
  onRetry,
  requireManualSave = false,
  onSave,
  isSaving = false,
  hasChanges = false,
  saveLabel,
  className,
}: SettingsSectionProps) {
  // Default save label localises through common:app.save (a hardcoded
  // 'Save' default leaked raw English into every non-en locale).
  const { t } = useTranslation('common');
  return (
    <section className={cn('card-3d', className)}>
      {/* Header */}
      <div className="flex items-start justify-between px-5 pt-5">
        <div className="flex items-start gap-3">
          {icon && (
            <div className="mt-0.5 flex-shrink-0 text-slate-500">
              {icon}
            </div>
          )}
          <div>
            <h3 className="font-heading text-xl font-bold text-slate-900">{title}</h3>
            {description && (
              <p className="mt-0.5 text-base text-slate-600">{description}</p>
            )}
          </div>
        </div>

        {/* Status indicator */}
        <div className="flex-shrink-0">
          {saveStatus && !requireManualSave && (
            <SaveStatusIndicator status={saveStatus} onRetry={onRetry} />
          )}
        </div>
      </div>

      {/* Content */}
      <div className="px-5 py-4">{children}</div>

      {/* Manual save footer */}
      {requireManualSave && onSave && (
        <div className="flex items-center justify-between px-5 pb-5">
          <div className="flex items-center gap-2">
            {saveStatus && (
              <SaveStatusIndicator status={saveStatus} onRetry={onRetry} />
            )}
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={onSave}
            isLoading={isSaving}
            disabled={!hasChanges || isSaving}
          >
            {saveLabel ?? t('app.save')}
          </Button>
        </div>
      )}
    </section>
  );
}

interface SettingsDividerProps {
  className?: string;
}

export function SettingsDivider({ className }: SettingsDividerProps) {
  return <hr className={cn('border-slate-100 my-4', className)} />;
}

interface SettingsGroupProps {
  title?: string;
  children: ReactNode;
  className?: string;
}

export function SettingsGroup({ title, children, className }: SettingsGroupProps) {
  return (
    <div className={className}>
      {title && (
        <h4 className="text-sm font-medium text-slate-700 mb-3">{title}</h4>
      )}
      <div className="space-y-3">{children}</div>
    </div>
  );
}

export default SettingsSection;
