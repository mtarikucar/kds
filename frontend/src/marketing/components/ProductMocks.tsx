// Crisp, on-brand product illustrations built from HTML instead of images.
// They show the real flow (POS ticket → kitchen card → guest's QR menu) at any
// screen size, never go stale like screenshots, and share one visual style.
// Purely decorative: aria-hidden, with the meaning carried by the copy.

import { Check, ChefHat, Clock, QrCode } from "lucide-react";

const ITEMS = [
  { n: "Adana Kebap", q: 2, p: 840 },
  { n: "Mercimek Çorbası", q: 1, p: 120 },
  { n: "Ayran", q: 2, p: 100 },
];
const tl = (v: number) => `₺${v.toLocaleString("tr-TR")}`;

export function PosMock({ className = "" }: { className?: string }) {
  const total = ITEMS.reduce((s, i) => s + i.p, 0);
  return (
    <div
      aria-hidden
      className={`rounded-2xl border border-[#ece2d4] bg-white p-4 shadow-[0_20px_50px_-20px_rgba(28,25,23,.35)] ${className}`}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-[#a8a29e]">
          Adisyon
        </span>
        <span className="rounded-full bg-[#fff3e8] px-2 py-0.5 text-xs font-semibold text-[#b45309]">
          Masa 4
        </span>
      </div>
      <ul className="mt-3 space-y-2 text-sm">
        {ITEMS.map((i) => (
          <li key={i.n} className="flex items-center justify-between gap-3">
            <span className="text-[#1c1917]">
              <span className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#f5f0e8] text-xs font-semibold">
                {i.q}
              </span>
              {i.n}
            </span>
            <span className="tabular-nums text-[#57534e]">{tl(i.p)}</span>
          </li>
        ))}
      </ul>
      <div className="mt-3 flex items-center justify-between border-t border-dashed border-[#ece2d4] pt-3 text-sm font-semibold">
        <span>Toplam</span>
        <span className="tabular-nums">{tl(total)}</span>
      </div>
      <div className="mt-3 rounded-xl bg-[#f97316] py-2.5 text-center text-sm font-semibold text-white">
        Mutfağa gönder
      </div>
    </div>
  );
}

export function KdsMock({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`rounded-2xl bg-[#1c1917] p-4 text-white shadow-[0_20px_50px_-20px_rgba(28,25,23,.6)] ${className}`}
    >
      <div className="flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[#a8a29e]">
          <ChefHat className="h-3.5 w-3.5" /> Mutfak
        </span>
        <span className="inline-flex items-center gap-1 text-[#fdba74]">
          <Clock className="h-3.5 w-3.5" /> 02:14
        </span>
      </div>
      <div className="mt-3 rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
        <div className="flex items-center justify-between text-sm font-semibold">
          <span>Masa 4</span>
          <span className="rounded-full bg-[#f97316] px-2 py-0.5 text-xs">Yeni</span>
        </div>
        <ul className="mt-2 space-y-1 text-sm text-[#e7e5e4]">
          <li>2 × Adana Kebap</li>
          <li>1 × Mercimek Çorbası</li>
          <li className="text-[#a8a29e]">2 × Ayran</li>
        </ul>
      </div>
      <div className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 py-2 text-sm font-semibold">
        <Check className="h-4 w-4" /> Hazır
      </div>
    </div>
  );
}

export function QrPhoneMock({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`w-44 rounded-[2rem] border-[6px] border-[#1c1917] bg-[#faf6f0] p-3 shadow-[0_20px_50px_-20px_rgba(28,25,23,.5)] ${className}`}
    >
      <div className="mx-auto mb-2 h-1.5 w-12 rounded-full bg-[#1c1917]/80" />
      <p className="text-center text-xs font-semibold text-[#1c1917]">Menü · Masa 4</p>
      <div className="mt-2 space-y-1.5">
        {[
          ["Adana Kebap", 420],
          ["Lahmacun", 110],
          ["Künefe", 220],
        ].map(([n, p]) => (
          <div
            key={n as string}
            className="flex items-center justify-between rounded-lg bg-white px-2 py-1.5 text-[11px] shadow-sm"
          >
            <span className="font-medium">{n}</span>
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#f97316] text-xs font-bold text-white">
              +
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 rounded-lg bg-[#1c1917] py-1.5 text-center text-[11px] font-semibold text-white">
        Sipariş ver
      </div>
    </div>
  );
}

export function TablesMock({ className = "" }: { className?: string }) {
  const states = ["bos", "dolu", "bos", "odeme", "dolu", "bos", "dolu", "bos"] as const;
  const look = {
    bos: "bg-white text-[#78716c] ring-[#ece2d4]",
    dolu: "bg-[#fff3e8] text-[#b45309] ring-[#f5c9a3]",
    odeme: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  };
  return (
    <div
      aria-hidden
      className={`rounded-2xl border border-[#ece2d4] bg-[#faf6f0] p-4 shadow-[0_20px_50px_-20px_rgba(28,25,23,.3)] ${className}`}
    >
      <div className="grid grid-cols-4 gap-2">
        {states.map((s, i) => (
          <div
            key={i}
            className={`flex aspect-square flex-col items-center justify-center rounded-xl text-sm font-semibold ring-1 ${look[s]}`}
          >
            {i + 1}
            {s === "odeme" && <QrCode className="mt-0.5 h-3.5 w-3.5" />}
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-3 text-[11px] text-[#78716c]">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#f97316]" /> Dolu
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-emerald-500" /> Masadan ödeme
        </span>
      </div>
    </div>
  );
}

/** Hero composition: the order travelling from POS to kitchen and the guest's phone. */
export function HeroMock() {
  return (
    <div className="relative mx-auto h-[24rem] w-full max-w-md sm:h-[33rem]">
      <PosMock className="absolute left-0 top-0 w-[62%]" />
      <KdsMock className="absolute right-0 top-28 z-10 w-[56%]" />
      <QrPhoneMock className="absolute bottom-0 left-[6%] z-20 hidden sm:block" />
    </div>
  );
}
