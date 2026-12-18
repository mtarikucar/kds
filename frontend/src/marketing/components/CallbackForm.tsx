import { useState, type FormEvent } from "react";
import { Check, Loader2 } from "lucide-react";
import { useCreateContactMessage } from "../../features/contact";

/**
 * "Sizi arayalım" — a three-field call-back request on the public site.
 * Goes through the public /contact endpoint (rate-limited, honeypot) so the
 * team gets name + phone + e-mail and calls the owner to set things up.
 */
export default function CallbackForm() {
  const { mutate, isPending } = useCreateContactMessage();
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = String(f.get("name") ?? "").trim();
    const phone = String(f.get("phone") ?? "").trim();
    const email = String(f.get("email") ?? "").trim();
    const business = String(f.get("business") ?? "").trim();
    if (!name || phone.replace(/\D/g, "").length < 10 || !email) {
      setError("Lütfen adınızı, telefonunuzu ve e-postanızı yazın.");
      return;
    }
    setError(null);
    mutate(
      {
        name,
        phone,
        email,
        message: `[Sizi arayalım — ana sayfa] ${business || "İşletme adı yazılmadı"}. Kurulum için aranmak istiyor.`,
        website: String(f.get("website") ?? ""),
      } as never,
      {
        onSuccess: () => setDone(true),
        onError: () =>
          setError("Gönderilemedi. Bizi 0850 840 73 03'ten arayabilirsiniz."),
      },
    );
  };

  if (done) {
    return (
      <div className="flex items-start gap-3 rounded-2xl bg-white p-6 text-[#1c1917] shadow-sm">
        <Check className="mt-0.5 h-5 w-5 text-emerald-600" />
        <p>
          Teşekkürler! Mesai saatleri içinde sizi arayacağız. Beklemek
          istemezseniz:{" "}
          <a href="tel:+908508407303" className="font-semibold underline">
            0850 840 73 03
          </a>
        </p>
      </div>
    );
  }

  const input =
    "w-full rounded-xl border border-[#ece2d4] bg-white px-4 py-3 text-[15px] text-[#1c1917] placeholder:text-[#a8a29e] focus:border-[#f97316] focus:outline-none focus:ring-2 focus:ring-[#f97316]/20";

  return (
    <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-2" noValidate>
      <input name="name" autoComplete="name" placeholder="Adınız" className={input} aria-label="Adınız" />
      <input name="business" autoComplete="organization" placeholder="İşletmenizin adı" className={input} aria-label="İşletmenizin adı" />
      <input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="Telefon (05xx xxx xx xx)" className={input} aria-label="Telefon" />
      <input name="email" type="email" inputMode="email" autoComplete="email" placeholder="E-posta" className={input} aria-label="E-posta" />
      {/* Honeypot: hidden from people, filled by bots. */}
      <input name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden />
      {error && <p className="text-sm text-red-700 sm:col-span-2">{error}</p>}
      <button
        type="submit"
        disabled={isPending}
        className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1c1917] px-6 py-3.5 font-semibold text-white transition hover:bg-[#3a3531] disabled:opacity-60 sm:col-span-2"
      >
        {isPending && <Loader2 className="h-4 w-4 animate-spin" />}
        Beni arayın
      </button>
    </form>
  );
}
