import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { UpdateQrSettingsDto } from '../../types';

// A phone's real width, scaled down to the panel, so what wraps here wraps
// on the guest's phone too.
const PHONE = { w: 390, h: 780 };

/**
 * The restaurant's real QR menu in a phone frame, wearing the unsaved design.
 * A hand-drawn imitation (sample dishes, dollar prices) used to stand here
 * and showed something no guest ever saw.
 */
export default function MenuPreview({
  tenantId,
  settings,
}: {
  tenantId: string;
  settings: UpdateQrSettingsDto;
}) {
  const { t } = useTranslation('common');
  const box = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0.8);
  const latest = useRef(settings);
  latest.current = settings;

  const send = useCallback(() => {
    frame.current?.contentWindow?.postMessage(
      { type: 'qr-menu-preview', settings: latest.current },
      window.location.origin,
    );
  }, []);

  useEffect(send, [send, settings]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin === window.location.origin && e.data?.type === 'qr-menu-preview-ready') send();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [send]);

  useEffect(() => {
    if (!box.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) =>
      setScale(Math.min(1, entry.contentRect.width / PHONE.w)),
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="space-y-3">
      <div
        ref={box}
        className="mx-auto w-full max-w-[390px] overflow-hidden rounded-2xl border border-slate-300"
        style={{ height: PHONE.h * scale }}
      >
        <iframe
          ref={frame}
          title={t('qrDesigner.menuPreview')}
          src={`/qr-menu/${tenantId}?preview=1`}
          className="origin-top-left border-0"
          style={{ width: PHONE.w, height: PHONE.h, transform: `scale(${scale})` }}
        />
      </div>
      <p className="text-center text-xs text-slate-500">
        {t('qrDesigner.updatesAutomaticallyWithChanges')}
      </p>
    </div>
  );
}
