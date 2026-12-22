import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BellRing, ScrollText } from 'lucide-react';
import type { WifiInfo } from '../../pages/qr-menu/QRMenuLayout';
import type { useTableService } from '../../features/qr-menu/useTableService';
import BottomSheet from './BottomSheet';
import BillMethodPicker from './BillMethodPicker';
import WifiCard from './WifiCard';

const action =
  'flex min-h-16 w-full items-center gap-3 rounded-xl px-4 py-3 text-start text-[17px] font-semibold disabled:opacity-60';

/** Everything a guest would otherwise wave a waiter over for. */
export default function ServiceSheet({
  isOpen,
  onClose,
  tableNumber,
  service,
  wifi,
}: {
  isOpen: boolean;
  onClose: () => void;
  tableNumber?: string;
  service: ReturnType<typeof useTableService>;
  wifi?: WifiInfo | null;
}) {
  const { t } = useTranslation('common');
  const [choosingBill, setChoosingBill] = useState(false);
  const close = () => {
    setChoosingBill(false);
    onClose();
  };
  const { callWaiter, requestBill, busy, waiterCooldown, billCooldown } = service;

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={close}
      title={tableNumber ? t('qrMenu.tableN', { number: tableNumber }) : t('waiter.call', 'Call Waiter')}
    >
      <div className="space-y-3 px-5 pb-6">
        <button
          type="button"
          disabled={busy !== null || waiterCooldown > 0}
          onClick={async () => {
            if (await callWaiter()) close();
          }}
          className={`${action} bg-qr-primary text-qr-on-primary`}
        >
          <BellRing className="h-5 w-5 shrink-0" aria-hidden="true" />
          {waiterCooldown > 0 ? t('waiter.onTheWay') : t('waiter.call', 'Call Waiter')}
        </button>

        {choosingBill ? (
          <div className="rounded-xl border border-qr-line px-4 pt-3">
            <BillMethodPicker
              disabled={busy !== null}
              onChoose={async (method) => {
                if (await requestBill(method)) close();
              }}
            />
          </div>
        ) : (
          <button
            type="button"
            disabled={busy !== null || billCooldown > 0}
            onClick={() => setChoosingBill(true)}
            className={`${action} border border-qr-line`}
          >
            <ScrollText className="h-5 w-5 shrink-0 text-qr-accent" aria-hidden="true" />
            {billCooldown > 0 ? t('bill.requested') : t('bill.request', 'Request Bill')}
          </button>
        )}

        {wifi?.ssid && <WifiCard wifi={wifi} />}
      </div>
    </BottomSheet>
  );
}
