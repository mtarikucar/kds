import { toast } from 'sonner';
import { Copy, ExternalLink, Tv } from 'lucide-react';
import Button from '../ui/Button';

/**
 * Link to the TV menu board (/menu-board/:tenantId) with the options the
 * board understands, so a restaurant can put its menu on any TV browser.
 */
export default function MenuBoardLinkCard({ tenantId }: { tenantId: string }) {
  const url = `${window.location.origin}/menu-board/${tenantId}`;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success('Bağlantı kopyalandı');
    } catch {
      toast.error('Kopyalanamadı, bağlantıyı elle seçin');
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900">
          <Tv className="h-5 w-5 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-semibold text-slate-900">TV menü panosu</h3>
          <p className="mt-1 text-sm text-slate-600">
            Menünüzü salondaki ya da tezgâh üstündeki televizyonda gösterin. Bu bağlantıyı TV'nin
            tarayıcısında (ya da TV'ye takılı Android TV / Fire TV çubuğunda) açın ve tam ekran yapın.
            Kategoriler sırayla döner; fiyat ve stok değişiklikleri birkaç dakika içinde ekrana gelir.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <code className="max-w-full truncate rounded bg-slate-100 px-2 py-1 text-xs">{url}</code>
            <Button size="sm" variant="outline" onClick={() => copy(url)}>
              <Copy className="mr-1 h-4 w-4" /> Kopyala
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.open(url, '_blank', 'noopener')}>
              <ExternalLink className="mr-1 h-4 w-4" /> Aç
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            Seçenekler: <code>?images=0</code> yalnızca yazı ve fiyat, <code>?theme=light</code> açık
            renk, <code>?seconds=20</code> sayfa süresi, <code>?categories=ID1,ID2</code> yalnızca seçili
            kategoriler (her TV'ye ayrı bölüm).
          </p>
        </div>
      </div>
    </div>
  );
}
