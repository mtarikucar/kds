import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, X } from "lucide-react";
import LiveRestaurant, { type LiveRestaurantHandle } from "../scene/LiveRestaurant";
import { formatTl, seated, totalOf, type OrderLine, type Restaurant, type SceneTable } from "../scene/model";
import { SHOTS } from "../scene/shots";
import type { Shot } from "../scene/engine";
import { display } from "../theme";

/**
 * One day in one restaurant. The same live room stays on screen while the
 * page scrolls: it opens at noon and can be played, a guest orders by phone,
 * the kitchen gets the slip, the evening fills up, the day is closed. Every
 * card reads its numbers from the room, so what the visitor did is what they
 * see.
 */
const CHAPTERS = ["open", "phone", "kitchen", "evening", "closed"] as const;
type Chapter = (typeof CHAPTERS)[number];

/** Tables the story uses: seated and well in view of that camera. */
const PHONE_TABLE = 3;
const KITCHEN_TABLE = 6;

const PHONE_MENU: OrderLine[] = [
  { qty: 1, name: "Fırın pide", price: 340 },
  { qty: 1, name: "Künefe", price: 260 },
  { qty: 1, name: "Limonata", price: 110 },
];

const card =
  "pointer-events-auto rounded-3xl bg-[#fffaf4] text-[#2c1226] shadow-2xl shadow-[#2c1226]/30";
const primary =
  "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-[#d4490a] px-6 text-base font-semibold text-white transition hover:bg-[#b03a05] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#2c1226]";

function Lines({ table }: { table: SceneTable }) {
  return (
    <ul className="divide-y divide-[#ecdccd] text-[15px]">
      {table.lines.map((l) => (
        <li key={l.name} className="flex justify-between gap-4 py-1.5">
          <span>
            {l.qty} × {l.name}
          </span>
          <span className="tabular-nums">{formatTl(l.qty * l.price)}</span>
        </li>
      ))}
    </ul>
  );
}

const NOTE: Record<SceneTable["state"], string> = {
  empty: "Şu an boş. Birazdan misafir gelir.",
  coming: "Misafirler masaya geçiyor.",
  order: "Sipariş vermek istiyor.",
  kitchen: "Siparişi mutfakta hazırlanıyor.",
  eating: "Yemekte. Hesabı açık.",
  bill: "Hesabı istedi.",
};

/** The bill of the tapped table, with the one thing to do next. */
function Ticket({ table, onAct, onClose }: { table: SceneTable; onAct: () => void; onClose: () => void }) {
  const open = seated(table);
  return (
    <section aria-label={`Masa ${table.no}`} className={`${card} w-full p-4 sm:w-80 sm:p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 style={display} className="text-2xl font-bold leading-tight">
            Masa {table.no}
          </h2>
          <p className="text-[15px] text-[#6b5163]">{NOTE[table.state]}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className="-me-2 -mt-2 grid h-11 w-11 place-items-center rounded-full hover:bg-[#f6e7d8]"
        >
          <X className="h-5 w-5" />
        </button>
      </div>
      {open && (
        <div className="mt-2 border-t border-[#ecdccd] pt-1">
          <Lines table={table} />
          <p className="flex justify-between border-t-2 border-[#2c1226] pt-2 font-bold">
            <span>Toplam</span>
            <span className="tabular-nums">{formatTl(totalOf(table))}</span>
          </p>
        </div>
      )}
      {(table.state === "order" || table.state === "bill") && (
        <button type="button" onClick={onAct} className={`${primary} mt-4 w-full`}>
          {table.state === "order" ? "Mutfağa gönder" : "Hesabı kapat"}
        </button>
      )}
    </section>
  );
}

function PhoneOrder({ onOrder, sent }: { onOrder: () => void; sent: boolean }) {
  return (
    <>
      <ul className="divide-y divide-[#ecdccd] border-y border-[#ecdccd]">
        {PHONE_MENU.map((m) => (
          <li key={m.name} className="flex justify-between py-2">
            <span className="font-medium">{m.name}</span>
            <span className="tabular-nums text-[#6b5163]">{formatTl(m.price)}</span>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onOrder} disabled={sent} className={`${primary} mt-4 w-full disabled:bg-[#0c5458]`}>
        {sent ? (
          <>
            <Check className="h-5 w-5" /> Mutfağa gitti
          </>
        ) : (
          `Masa ${PHONE_TABLE} siparişini gönder`
        )}
      </button>
    </>
  );
}

function KitchenCard({ tables }: { tables: SceneTable[] }) {
  const cooking = tables.filter((t) => t.state === "kitchen").slice(0, 2);
  return (
    <div className="rounded-2xl bg-[#0c3a3f] p-4 text-white">
      <p className="flex justify-between text-[15px] font-semibold">
        <span>Mutfak ekranı</span>
        <span className="tabular-nums">{cooking.length} sipariş</span>
      </p>
      <div className="mt-3 grid min-h-[9.25rem] grid-cols-2 gap-3">
        {cooking.map((t) => (
          <div key={t.no} className="overflow-hidden rounded-xl bg-[#fffaf4] text-[#2c1226]">
            <p style={display} className="bg-[#f2600c] px-3 py-1 text-lg font-bold">
              Masa {t.no}
            </p>
            <ul className="px-3 py-2 text-sm leading-6">
              {t.lines.map((l) => (
                <li key={l.name}>
                  {l.qty} × {l.name}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!cooking.length && (
          <p className="col-span-2 self-center text-center text-[15px] text-white/80">
            Hepsi servis edildi. Yeni sipariş burada belirir.
          </p>
        )}
      </div>
    </div>
  );
}

function Moment({
  id, time, title, text, night, children, register,
}: {
  id: Chapter;
  time: string;
  title: string;
  text: string;
  night?: boolean;
  children?: ReactNode;
  register: (id: Chapter) => (el: HTMLElement | null) => void;
}) {
  return (
    <section ref={register(id)} className="flex min-h-[140svh] items-end pb-3 lg:items-center lg:pb-0">
      <div className="mx-auto w-full max-w-[82rem] px-3 lg:px-10">
        <div
          className={`pointer-events-auto rounded-[2rem] p-5 shadow-2xl shadow-[#2c1226]/40 sm:p-8 lg:w-[29rem] ${
            night ? "bg-[#2c1226] text-white" : "bg-[#fffaf4] text-[#2c1226]"
          }`}
        >
          <h2 style={display} className="text-[1.7rem] font-extrabold leading-[1.05] tracking-tight sm:text-[2.6rem]">
            <span className={`block tabular-nums ${night ? "text-[#ffd23f]" : "text-[#d4490a]"}`}>{time}</span>
            {title}
          </h2>
          <p className="mt-3 text-base leading-relaxed sm:text-lg">{text}</p>
          <div className="mt-4 sm:mt-6">{children}</div>
        </div>
      </div>
    </section>
  );
}

export default function DayStory() {
  const scene = useRef<LiveRestaurantHandle>(null);
  const [chapter, setChapter] = useState<Chapter>("open");
  const [day, setDay] = useState<Restaurant>({ till: 0, tables: [] });
  const [picked, setPicked] = useState<number | null>(null);
  const [played, setPlayed] = useState(false);
  const [ordered, setOrdered] = useState(false);

  /* Which moment is in the middle of the screen? */
  const sections = useRef(new Map<Chapter, HTMLElement>());
  const register = (id: Chapter) => (el: HTMLElement | null) => {
    if (el) sections.current.set(id, el);
    else sections.current.delete(id);
  };
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const watcher = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const found = CHAPTERS.find((c) => sections.current.get(c) === e.target);
          if (found) setChapter(found);
        }
      },
      { rootMargin: "-50% 0px -50% 0px" },
    );
    sections.current.forEach((el) => watcher.observe(el));
    return () => watcher.disconnect();
  }, []);

  useEffect(() => {
    if (chapter !== "open") setPicked(null);
    if (chapter !== "kitchen") return;
    const id = window.setTimeout(() => scene.current?.orderFrom(KITCHEN_TABLE), 700);
    return () => window.clearTimeout(id);
  }, [chapter]);

  // "Mutfağa gitti" lasts as long as the kitchen works on it.
  const phoneState = day.tables[PHONE_TABLE - 1]?.state;
  useEffect(() => {
    if (ordered && phoneState && phoneState !== "kitchen") setOrdered(false);
  }, [ordered, phoneState]);

  const act = (no: number) => {
    scene.current?.act(no);
    setPlayed(true);
  };

  const playing = chapter === "open";
  const table = picked ? day.tables[picked - 1] : undefined;
  const busy = day.tables.filter(seated).length;
  const night = chapter === "evening" || chapter === "closed";
  const shot: Shot = SHOTS[chapter];

  return (
    <div className="relative bg-[#f7a97c]">
      <div className="sticky top-16 h-[calc(100svh-4rem)] overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_60%_25%,#ffe3c8,#f9b388_60%,#ee865c)]" />
        <div
          className={`absolute inset-0 bg-[radial-gradient(120%_90%_at_60%_30%,#7b3560,#451a47_55%,#260e2c)] transition-opacity duration-1000 ${night ? "" : "opacity-0"}`}
        />
        <LiveRestaurant
          ref={scene}
          shot={shot}
          poster="gunduz"
          service={chapter !== "closed"}
          selected={picked}
          onPick={(no) => playing && setPicked(no)}
          showLabels={playing}
          onChange={setDay}
        />

        {/* The till: grows with every bill the visitor closes. */}
        <div
          className={`pointer-events-none absolute inset-x-3 bottom-3 flex flex-col items-stretch gap-3 transition-opacity duration-300 sm:inset-x-auto sm:bottom-6 sm:right-6 sm:items-end lg:right-10 ${playing ? "" : "invisible opacity-0"}`}
        >
          {table && <Ticket table={table} onAct={() => act(table.no)} onClose={() => setPicked(null)} />}
          <div className="flex items-center justify-between gap-5 rounded-2xl bg-[#2c1226] px-5 py-3 text-white shadow-xl shadow-[#2c1226]/30">
            <p className="text-[15px]">
              Kasa{" "}
              <strong style={display} className="ms-1 text-xl font-bold tabular-nums" aria-live="polite">
                {formatTl(day.till)}
              </strong>
            </p>
            <p className="text-[15px]">
              Dolu masa <strong className="ms-1 tabular-nums">{busy} / 12</strong>
            </p>
          </div>
        </div>
      </div>

      {/* Text scrolls over the room; taps between the words reach the tables. */}
      <div className="pointer-events-none relative z-10 -mt-[calc(100svh-4rem)]">
        <section ref={register("open")} className="min-h-[calc(100svh-4rem)] text-[#2c1226]">
          <div className="mx-auto w-full max-w-[82rem] px-5 pt-7 sm:pt-12 lg:px-10 lg:pt-[12svh]">
            <div className="max-w-[35rem]">
              <h1
                style={display}
                className="text-[clamp(2.6rem,6.4vw,5.6rem)] font-extrabold leading-[0.94] tracking-[-0.02em]"
              >
                Mekanınızı oyun gibi yönetin
              </h1>
              <p className="mt-4 max-w-md text-[17px] leading-relaxed sm:mt-6 sm:text-xl lg:max-w-[23rem]">
                Adisyon, mutfak ekranı ve QR menü tek sistemde. Bu salon canlı:{" "}
                <strong className="font-semibold">
                  {played ? "güzel, sıradaki masaya bakın." : "bekleyen bir masaya dokunun."}
                </strong>
              </p>
              <div className="pointer-events-auto mt-5 flex w-fit flex-col items-start gap-1 sm:mt-8 sm:gap-2">
                <Link to="/register" className={`${primary} sm:min-h-[56px] sm:px-8 sm:text-lg`}>
                  14 gün ücretsiz dene <ArrowRight className="h-5 w-5" />
                </Link>
                <Link
                  to="/demo"
                  className="inline-flex min-h-[44px] items-center font-semibold underline decoration-2 underline-offset-4 hover:decoration-[#d4490a]"
                >
                  Kayıt olmadan demoyu dene
                </Link>
              </div>
              <p className="mt-2 hidden max-w-[17rem] text-[15px] sm:block">
                Kredi kartı istemiyoruz. Salondaki veriler örnektir.
              </p>
            </div>
          </div>
        </section>

        <Moment
          id="phone" register={register} time="12.30"
          title="Misafir siparişini telefonundan verir"
          text="Masadaki QR kodu okutur, menünüze bakar, siparişi yollar. Gönderin, fişi izleyin."
        >
          <PhoneOrder
            sent={ordered}
            onOrder={() => {
              scene.current?.orderFrom(PHONE_TABLE, PHONE_MENU);
              setOrdered(true);
            }}
          />
        </Moment>

        <Moment
          id="kitchen" register={register} time="12.31"
          title="Sipariş mutfak ekranına düşer"
          text="Aşçı sırayı ve bekleme süresini görür. Hazır dediği an garsonun ekranında belirir."
        >
          <KitchenCard tables={day.tables} />
        </Moment>

        <Moment
          id="evening" register={register} time="20.00" night
          title="Salon dolar, siz hepsini görürsünüz"
          text="Hangi masa dolu, hangisi boş, nerede açık hesap var: kasada salonunuzun 3D hali durur. İsterseniz tek dokunuşla 2D plana geçersiniz."
        >
          <dl className="flex gap-10">
            {[
              ["Dolu masa", String(busy)],
              ["Açık hesap", formatTl(day.tables.filter(seated).reduce((s, t) => s + totalOf(t), 0))],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[15px] text-white/80">{k}</dt>
                <dd style={display} className="text-4xl font-extrabold tabular-nums text-[#ffd23f] sm:text-5xl">
                  {v}
                </dd>
              </div>
            ))}
          </dl>
        </Moment>

        <Moment
          id="closed" register={register} time="23.30" night
          title="Kepengi indirin, gün sonu hazır"
          text={`Nakit, kart ve açık hesaplar toplanmış olarak gelir.${played ? " Bu ciroda sizin kapattığınız hesaplar da var." : ""}`}
        >
          <p className="text-white/80">Bugünkü ciro (örnek)</p>
          <p style={display} className="text-5xl font-extrabold tabular-nums text-[#ffd23f]">
            {formatTl(day.till)}
          </p>
          <Link to="/register" className={`${primary} mt-5 w-full focus-visible:outline-white`}>
            Kendi mekanınızla deneyin
          </Link>
        </Moment>
      </div>
    </div>
  );
}
