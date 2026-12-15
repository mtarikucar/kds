import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MapPin, Phone, User } from 'lucide-react';
import { lookupDeliveryCustomer } from '../../features/deliveries/deliveriesApi';

interface DeliveryDetailsFormProps {
  phone: string;
  address: string;
  customerName: string;
  onPhoneChange: (v: string) => void;
  onAddressChange: (v: string) => void;
  onCustomerNameChange: (v: string) => void;
}

/**
 * Paket servis customer details on the POS cart. Leaving the phone field
 * looks the number up; a known customer fills the name and last address
 * (only into empty fields, so nothing the cashier typed is overwritten).
 */
export default function DeliveryDetailsForm({
  phone,
  address,
  customerName,
  onPhoneChange,
  onAddressChange,
  onCustomerNameChange,
}: DeliveryDetailsFormProps) {
  const { t } = useTranslation('deliveryOrders');
  const [known, setKnown] = useState<{ name: string; totalOrders: number } | null>(null);

  const lookup = async () => {
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7) return;
    try {
      const c = await lookupDeliveryCustomer(phone);
      setKnown(c ? { name: c.name, totalOrders: c.totalOrders } : null);
      if (c) {
        if (!customerName) onCustomerNameChange(c.name);
        if (!address && c.address) onAddressChange(c.address);
      }
    } catch {
      setKnown(null);
    }
  };

  const field = 'w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 py-1.5 text-sm';
  return (
    <div className="space-y-2" data-testid="delivery-details">
      <p className="text-xs font-semibold uppercase tracking-wide text-primary-700">
        {t('courier.posTitle')}
      </p>
      <div className="relative">
        <Phone className="absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
        <input
          type="tel"
          inputMode="tel"
          className={field}
          placeholder={t('courier.phonePlaceholder')}
          aria-label={t('courier.phonePlaceholder')}
          value={phone}
          onChange={(e) => onPhoneChange(e.target.value)}
          onBlur={lookup}
        />
      </div>
      {known && (
        <p className="text-xs text-emerald-700">
          {t('courier.knownCustomer', { name: known.name, count: known.totalOrders })}
        </p>
      )}
      <div className="relative">
        <User className="absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
        <input
          className={field}
          placeholder={t('courier.namePlaceholder')}
          aria-label={t('courier.namePlaceholder')}
          value={customerName}
          onChange={(e) => onCustomerNameChange(e.target.value)}
        />
      </div>
      <div className="relative">
        <MapPin className="absolute left-2.5 top-2 h-4 w-4 text-slate-400" />
        <textarea
          rows={2}
          className={field}
          placeholder={t('courier.addressPlaceholder')}
          aria-label={t('courier.addressPlaceholder')}
          value={address}
          onChange={(e) => onAddressChange(e.target.value)}
        />
      </div>
    </div>
  );
}
