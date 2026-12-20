import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ImagePlus } from "lucide-react";
import Button from "../ui/Button";
import Modal from "../ui/Modal";
import {
  hasQuotaLeft,
  useBulkPhotoStatus,
  useProductMediaConfig,
  useStartBulkPhotos,
} from "../../features/menu/productMediaApi";

/** Menu page action: one AI photo for every product that has none, on the
    cheap bulk model (1 photo credit each). Hidden when no image provider is
    wired or nothing is missing; shows live progress while a run is going. */
export default function BulkAiPhotosButton() {
  const { t } = useTranslation("menu");
  const { data: config } = useProductMediaConfig();
  const { data: bulk } = useBulkPhotoStatus(!!config?.configured);
  const start = useStartBulkPhotos();
  const [open, setOpen] = useState(false);

  if (!config?.configured || !bulk?.available) return null;
  const run = bulk.run;
  if (run.running) {
    return (
      <Button variant="outline" disabled>
        <ImagePlus className="mr-1.5 h-4 w-4 animate-pulse" />
        {t("media.bulkRunning", "Fotoğraflar üretiliyor {{done}}/{{total}}", {
          done: run.done + run.failed,
          total: run.total,
        })}
      </Button>
    );
  }
  if (bulk.missing === 0) return null;

  const remaining =
    !config.photos || config.photos.limit === -1
      ? Infinity
      : config.photos.remaining;
  const willMake = Math.min(bulk.missing, 100, remaining);

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <ImagePlus className="mr-1.5 h-4 w-4" />
        {t("media.bulkButton", "Eksik fotoğrafları üret ({{count}})", {
          count: bulk.missing,
        })}
      </Button>
      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={t("media.bulkTitle", "Eksik fotoğrafları yapay zekâyla üret")}
        size="sm"
      >
        <div className="space-y-4 text-sm text-slate-700">
          {hasQuotaLeft(config.photos) ? (
            <p>
              {t(
                "media.bulkBody",
                "Fotoğrafı olmayan {{missing}} ürün var. Her birine bir fotoğraf üretilir ve ürün başına 1 fotoğraf hakkı kullanılır ({{willMake}} ürün). Beğenmediğiniz fotoğrafı ürünün sayfasından yeniden üretebilirsiniz.",
                { missing: bulk.missing, willMake },
              )}
            </p>
          ) : (
            <p>
              {t(
                "media.bulkNoCredits",
                "Fotoğraf hakkınız kalmadı. Mağazadan fotoğraf paketi alarak devam edebilirsiniz.",
              )}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("common:buttons.cancel", "İptal")}
            </Button>
            <Button
              disabled={!hasQuotaLeft(config.photos) || start.isPending}
              onClick={() =>
                start.mutate(undefined, { onSuccess: () => setOpen(false) })
              }
            >
              {t("media.bulkStart", "Üretmeye başla")}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
