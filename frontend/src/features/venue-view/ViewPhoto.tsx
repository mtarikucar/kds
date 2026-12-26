import { Suspense, lazy, useState } from 'react';
import { menuImageUrl } from '../qr-menu/imageUrl';

const PhotoSphere = lazy(() => import('./PhotoSphere'));

export type PhotoKind = 'sphere' | 'panorama' | 'photo';

/** 360 cameras and phones save exactly two to one; a sweep of the phone is longer. */
export function photoKind(width: number, height: number): PhotoKind {
  const ratio = width / height;
  if (Math.abs(ratio - 2) < 0.02) return 'sphere';
  return ratio > 2 ? 'panorama' : 'photo';
}

/** The view from a table: a 360 photo to look around in, a panorama to slide along, or a plain photo. */
export default function ViewPhoto({ url, alt }: { url: string; alt: string }) {
  const src = menuImageUrl(url)!;
  const [kind, setKind] = useState<PhotoKind | null>(null);
  const [flat, setFlat] = useState(false);

  if (kind === 'sphere' && !flat)
    return (
      <div role="img" aria-label={alt} className="relative h-full w-full bg-[#191715]">
        <Suspense fallback={null}>
          <PhotoSphere src={src} onFail={() => setFlat(true)} />
        </Suspense>
      </div>
    );
  const slides = kind === 'panorama';
  return (
    <div tabIndex={slides ? 0 : undefined} className={`h-full w-full bg-[#191715] ${slides ? 'overflow-x-auto overflow-y-hidden' : ''}`}>
      <img
        src={src}
        alt={alt}
        onLoad={(e) => {
          const { naturalWidth, naturalHeight, parentElement } = e.currentTarget;
          setKind(photoKind(naturalWidth, naturalHeight));
          // A panorama starts in its middle, where the camera pointed.
          requestAnimationFrame(() => {
            if (parentElement) parentElement.scrollLeft = (parentElement.scrollWidth - parentElement.clientWidth) / 2;
          });
        }}
        className={slides ? 'h-full w-auto max-w-none' : 'h-full w-full object-contain'}
      />
    </div>
  );
}
