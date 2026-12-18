import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { Printer } from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/Button';
import { BrowserPrint, isAndroidShell } from '@/lib/browserPrint';
import { useState } from 'react';
import { useUiStore } from '@/store/uiStore';
import type { ReceiptSnapshot } from '@/types/hardware';

const SAMPLE: ReceiptSnapshot = {
  version: 1,
  restaurant: { name: 'HummyTummy Test', currency: 'TRY' },
  order: { id: 'test', orderNumber: 'TEST', type: 'DINE_IN', tableNumber: '5', notes: null },
  items: [
    { name: 'Çiğ köfte dürüm', quantity: 2, unitPrice: '90.00', totalPrice: '180.00', modifiers: ['Acılı'], notes: null },
    { name: 'Şalgam', quantity: 1, unitPrice: '40.00', totalPrice: '40.00', modifiers: [], notes: 'Buzsuz' },
  ],
  totals: { subtotal: '220.00', tax: '0.00', discount: '0.00', total: '220.00' },
  payment: { method: 'CASH', transactionId: null, paidAt: new Date().toISOString() },
  printedAt: new Date().toISOString(),
};

/**
 * Web tills (no desktop app): print receipts and kitchen tickets through
 * the browser's print dialog. Stored per device.
 */
export const ANDROID_APK_URL =
  'https://github.com/mtarikucar/kds/releases/download/android-pos-latest/hummytummy-pos.apk';

interface AndroidPrinterApi {
  printerName?: () => string;
  listPrinters?: () => string;
  setPrinter?: (address: string) => void;
}

function AndroidPrinterPicker() {
  const api = (window as unknown as { HummyAndroid?: AndroidPrinterApi }).HummyAndroid;
  const [current, setCurrent] = useState(() => api?.printerName?.() ?? '');
  let paired: { name: string; address: string }[] = [];
  try {
    paired = JSON.parse(api?.listPrinters?.() ?? '[]');
  } catch {
    paired = [];
  }
  return (
    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
      <p className="font-medium text-emerald-900">
        Android uygulaması: fişler yazdırma penceresi olmadan basılır.
      </p>
      <p className="mt-1 text-emerald-800">
        Yazıcı: {current || 'bulunamadı'}
        {current ? '' : ' (dahili yazıcı yoksa aşağıdan eşleşmiş bir Bluetooth yazıcı seçin)'}
      </p>
      {paired.length > 0 && (
        <select
          className="mt-2 w-full rounded border border-emerald-300 bg-white p-2"
          defaultValue=""
          onChange={(e) => {
            api?.setPrinter?.(e.target.value);
            setCurrent(api?.printerName?.() ?? '');
          }}
        >
          <option value="" disabled>
            Bluetooth yazıcı seç…
          </option>
          {paired.map((d) => (
            <option key={d.address} value={d.address}>
              {d.name} ({d.address})
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

export default function BrowserPrintSettings() {
  const receipts = useUiStore((s) => s.browserPrintReceipts);
  const kitchen = useUiStore((s) => s.browserPrintKitchen);
  const width = useUiStore((s) => s.browserPaperWidth);
  const set = useUiStore((s) => s.setBrowserPrint);

  return (
    <div className="space-y-5">
      <div>
        <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Printer className="h-4 w-4" /> Bu cihazdan yazdır
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          Masaüstü uygulaması kurmadan, bilgisayarınızda ya da tabletinizde kurulu yazıcıya (USB
          veya ağ fiş yazıcısı, Sunmi/iMin gibi yazıcılı el terminalleri) tarayıcıdan basar. Ayar
          yalnızca bu cihaz için geçerlidir.
        </p>
      </div>

      {isAndroidShell() && <AndroidPrinterPicker />}

      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-slate-900">Ödeme sonrası fiş yazdır</span>
          <span className="block text-xs text-slate-500">Kasada ödeme alınınca fiş basılır.</span>
        </span>
        <Switch checked={receipts} onCheckedChange={(v: boolean) => set({ browserPrintReceipts: v })} />
      </label>

      <label className="flex items-center justify-between gap-4">
        <span>
          <span className="block text-sm font-medium text-slate-900">Yeni siparişte mutfak fişi yazdır</span>
          <span className="block text-xs text-slate-500">
            Garson ya da QR menüden gelen her sipariş bu cihazdan mutfak fişi olarak basılır. Yalnızca
            mutfak yazıcısına bağlı tek bir cihazda açın.
          </span>
        </span>
        <Switch checked={kitchen} onCheckedChange={(v: boolean) => set({ browserPrintKitchen: v })} />
      </label>

      <div className="flex items-center gap-3">
        <span className="text-sm font-medium text-slate-900">Kâğıt genişliği</span>
        {(['80mm', '58mm'] as const).map((w) => (
          <Button
            key={w}
            size="sm"
            variant={width === w ? 'primary' : 'outline'}
            onClick={() => set({ browserPaperWidth: w })}
          >
            {w}
          </Button>
        ))}
      </div>

      <Button
        variant="outline"
        onClick={() =>
          BrowserPrint.printReceipt(SAMPLE, width).catch(() =>
            toast.error('Yazdırma penceresi açılamadı.'),
          )
        }
      >
        Test fişi yazdır
      </Button>

      <div className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
        <p className="font-medium text-slate-800">Yazdırma penceresi çıkmadan basmak için</p>
        <p className="mt-1">
          Windows: Chrome kısayoluna sağ tıklayın, Özellikler &gt; Hedef satırının sonuna{' '}
          <code className="rounded bg-white px-1">--kiosk-printing</code> ekleyin ve fiş yazıcısını
          Windows'ta varsayılan yazıcı yapın. Chrome bu kısayolla açıldığında fişler doğrudan basılır.
        </p>
        <p className="mt-1">
          Ağ (LAN) mutfak yazıcısı, para çekmecesi ve Çağrı-ID cihazı için{' '}
          <Link to="/admin/desktop" className="font-medium text-primary-600 underline">
            masaüstü uygulamasını
          </Link>{' '}
          kurun: yazdırma penceresi olmadan, sessizce basar.
        </p>
        {!isAndroidShell() && (
          <p className="mt-1">
            Sunmi, iMin gibi yazıcılı Android el terminali ya da Android tablet için{' '}
            <a href={ANDROID_APK_URL} className="font-medium text-primary-600 underline">
              HummyTummy Android uygulamasını
            </a>{' '}
            cihaza indirip kurun: dahili yazıcıya (veya eşleşmiş Bluetooth fiş yazıcısına) doğrudan basar.
          </p>
        )}
      </div>
    </div>
  );
}
