import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Download, UserX } from 'lucide-react';
import Button from '../../components/ui/Button';
import { getApiErrorMessage } from '../../lib/api-error';
import { downloadCustomerData, useAnonymizeCustomer } from './privacyApi';

/** KVKK requests from a guest: give them their data, or erase them. */
const CustomerPrivacyActions = ({ customerId, name }: { customerId: string; name: string }) => {
  const { t } = useTranslation('customers');
  const anonymize = useAnonymizeCustomer();
  const [downloading, setDownloading] = useState(false);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadCustomerData(customerId);
    } catch (e) {
      toast.error(getApiErrorMessage(e, t('privacy.failed')));
    } finally {
      setDownloading(false);
    }
  };

  const erase = () => {
    if (!window.confirm(t('privacy.confirmAnonymize', { name }))) return;
    anonymize.mutate(customerId, {
      onSuccess: () => toast.success(t('privacy.anonymized')),
      onError: (e) => toast.error(getApiErrorMessage(e, t('privacy.failed'))),
    });
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={download} isLoading={downloading}>
        <Download className="h-4 w-4 mr-1" />
        {t('privacy.export')}
      </Button>
      <Button variant="outline" size="sm" onClick={erase} isLoading={anonymize.isPending}>
        <UserX className="h-4 w-4 mr-1" />
        {t('privacy.anonymize')}
      </Button>
    </>
  );
};

export default CustomerPrivacyActions;
