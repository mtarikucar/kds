# AI görünürlüğü — sizin yapmanız gerekenler

Son güncelleme: 2026-08-25

Aşağıdakiler koddan yapılamaz. Kimlik doğrulama, hesap sahipliği ya da henüz
olmayan müşteriler gerektirir. Repo tarafındaki iş bittiğinde bunlar kalır — ve
asıl kaldıraç bunlardır: ölçülen veriye göre AI alıntılarının yaklaşık %84'ü
başkasının sayfasından gelir; kendi siteniz yüzeyin %10–18'i kadardır.

> 22 Aralık 2026: `landing.hummytummy.com` kapatıldı. İçerik sayfaları artık
> `hummytummy.com/tr/...` altında; eski adres kalıcı olarak (301) oraya yönlenir.

## 1. Hemen yapılabilir (dakikalar)

- [ ] **Google Search Console** — `hummytummy.com` mülkünü ekleyin.
      Doğrulama kodunu **GitHub deposunda `GOOGLE_SITE_VERIFICATION` secret'ı
      olarak** tanımlayın, `.env` dosyasına değil: `layout.tsx` bu değeri
      `generateMetadata` içinde okur ve o fonksiyon statik üretilen sayfalar
      için **derleme zamanında** çalışır. Yalnızca `.env`'e yazarsanız hiçbir
      sayfada meta etiketi oluşmaz ve doğrulama sessizce başarısız olur.
      Secret'ı ekledikten sonra bir dağıtım yapın (token değişimi yeniden
      derleme ister, yeniden başlatma yetmez).

      Beklemek istemiyorsanız **DNS TXT** yöntemiyle doğrulama, dağıtımdan
      bağımsız çalışır ve aynı anda üç host için de kullanılabilir.

      Bu adım olmadan sitemap hiç gönderilmemiş sayılır ve hangi sorgudan
      geldiğinizi göremezsiniz.
- [ ] Aynı işlemi `help.hummytummy.com` ve
      `developer.hummytummy.com` için de yapın, her birinin sitemap'ini
      gönderin.
- [ ] **Bing Webmaster Tools** — aynı üç host. Bing, Copilot'u besler ve
      "AI Performance" raporu, AI alıntılarınızı *görebildiğiniz* tek yerdir.
- [ ] **Google İşletme Profili** — kategorisinde görünen tek puan şu an
      rakibinizin.

## 1b. Dağıtımdan hemen sonra (tek komut)

- [ ] **IndexNow gönderimi** — Bing'e (dolayısıyla Copilot'a) yeni URL'leri
      taranmayı beklemeden bildirir. Google IndexNow kullanmadığını açıkça
      söylüyor; bu adım Bing/Copilot içindir.

          node --use-system-ca landing/scripts/indexnow-submit.mjs https://hummytummy.com

      Anahtar dosyası `landing/public/` içinde ve dağıtımla birlikte
      `https://hummytummy.com/<anahtar>.txt` adresinden servis edilir;
      motor sahipliği bu dosyayla doğrular. Dosya yayında değilken göndermeyin.
      Önce `--dry-run` ile ne gönderileceğini görebilirsiniz.

- [ ] **Katalog seed'ini çalıştırın** — GitHub Actions → *Seed Runner* →
      `prisma/seeds/seed-marketplace.ts`, ortam `prod`. Seed dağıtımda otomatik
      koşmaz (içerik değişikliği olduğu için bilinçli bir tercih). Bu dalda
      katalogdan kaldırılan "alerjen eşleme" ifadesi, seed çalışana kadar
      canlıda `/store` sayfasında görünmeye devam eder.

## 1c. v3.14.0 sonrası canlıda ölçülen iki kırık (sunucu tarafı)

Bunlar kod değil, sunucu/DNS ayarı. Dağıtım başarılı bitti ve kodun geri kalanı
canlıda çalışıyor; aşağıdaki ikisi ayrı.

- [ ] **`/robots.txt` apex ve help'te 404 veriyor.** Kanıt: gövde
      `nginx/1.24.0 (Ubuntu)` — yani konteynerin değil, **host nginx'inin**
      404'ü. Aynı hostta bilinmeyen bir yol (`/zzz-unknown.txt`) uygulamaya
      ulaşıp 200 dönüyor ve `/sitemap.xml` çalışıyor; yani sorun yalnız bu yola
      özel. `landing.hummytummy.com/robots.txt` sorunsuz.

          hummytummy.com        robots=404  sitemap=200
          help.hummytummy.com   robots=404  sitemap=200
          landing.hummytummy…   robots=200  sitemap=200

      Sebep: canlı vhost, repodaki `ops/nginx/*.conf` kopyasından farklı — o
      dosyalar zaten "RECONSTRUCTED, canlıyla mutabık kıl" uyarısı taşıyor.

      ⚠️ **Bu dosyalar dağıtımla gitmiyor.** Ne `release-deploy.yml` ne de
      `scripts/deploy.sh` nginx'e dokunuyor; `ops/nginx/apply.sh` sunucuda elle
      çalıştırılıyor. Yani PR #373 merge edilse bile canlıda hiçbir şey
      değişmez.

      ⚠️ Ve `apply.sh` canlı vhost'u repo kopyasıyla **değiştirir**. Repo
      kopyası eksik olduğu için (canlıda olan robots kuralını bilmiyoruz,
      başka kurallar da olabilir) körlemesine çalıştırmak canlıda çalışan
      kuralları düşürebilir. Doğru sıra:

          # 0. ÖNCE DOSYA ADINI DOĞRULA — apply.sh'ı körlemesine çalıştırma.
          #    30 Ağustos'taki ilk `nginx Edge Drift` koşusu beş vhost için de
          #    şunu raporladı: "nginx -T never read a file named
          #    'help.hummytummy.com.conf'". Yani canlı edge bu adları hiç
          #    yüklemiyor. apply.sh /etc/nginx/sites-available/<ad>.conf yazıp
          #    sites-enabled'a bağladığı için, o hâliyle çalıştırmak aynı host'a
          #    İKİNCİ bir server bloğu ekler; nginx ilk eşleşeni kullanır ve
          #    düzeltme sessizce etkisiz kalır. Aşağıdaki komut, nginx'in
          #    gerçekten okuduğu dosyaları listeler:
          ssh root@38.242.233.166 'nginx -T' | grep '^# configuration file'

          # 1. canlı hâli al ve repodakiyle karşılaştır
          ssh root@38.242.233.166 'nginx -T' > /tmp/live-nginx.txt
          # Tam yolu eşleştirin: ".*hummytummy.com.conf" gibi gevşek bir kalıp
          # staging. ve help. bölümlerini de yakalayıp birbirine karıştırır.
          awk '/^# configuration file /{p = ($0 ~ /sites-enabled\/hummytummy\.com\.conf:$/)} p' \
            /tmp/live-nginx.txt
          # 2. /robots.txt'yi kesen kuralı bul, repodaki dosyaya canlıda olup
          #    repoda olmayan diğer kuralları taşı, robots kuralını çıkar
          # 3. ancak ondan sonra uygula (yedekler, nginx -t koşar,
          #    test geçmezse geri alır)
          #    (apex bu adımı 27 Ağustos'ta geçti: robots.txt orada artık 200
          #     dönüyor ve dört sitemap'i duyuruyor. Kalan yalnız help.)
          sudo ops/nginx/apply.sh help.hummytummy.com.conf
          # 4. doğrula
          curl -s -o /dev/null -w "%{http_code}\n" https://help.hummytummy.com/robots.txt

      Repodaki iki vhost'a niyeti sabitleyen açık bir
      `location = /robots.txt { proxy_pass … }` kuralı eklendi; yukarıdaki
      mutabakat yapılmadan uygulanmamalı.

      📎 Bu dört adımın kanonik hâli, geri alma komutu ve "neden `nginx -t`
      yetmez" açıklaması artık **`ops/nginx/README.md`** içinde. Ayrıca
      `.github/workflows/nginx-drift.yml` her gün `nginx -T` alıp repo
      kopyalarıyla karşılaştırıyor ve fark varsa kırmızı yanıyor — yani bu
      madde kapandıktan sonra sapma tekrar oluşursa sessiz kalmayacak. İş
      **okuma yönlüdür**: CI canlı edge'i yazmaz, `apply.sh` elle
      çalıştırılmaya devam eder.

      Neden önemli: robots.txt, dört sitemap'in crawler'a duyurulduğu yer.
      404 olduğu sürece keşif tamamen elle Search Console gönderimine kalır.

- [ ] **`developer.hummytummy.com` dağıtılan konteyneri sunmuyor.** Dağıtım
      `kds_developer_prod`'u v3.14.0'a çıkardı ve doğruladı, ama alan adı başka
      bir derlemeyi sunuyor:

          canlı developer buildId : UMZYHwQRbj0LAUImFtDrC
          v3.14.0 imajı buildId   : akK_FIMW9ymon9zvZYatt

      İmajın kendisi doğru — yerelde çalıştırdım, `/robots.txt`, `/sitemap.xml`
      ve canonical etiketi çalışıyor. Karşılaştırma için help doğru bağlı:
      canlı buildId'si imajınkiyle birebir aynı.

      Yapılacak: `developer.hummytummy.com` DNS/Cloudflare kaydının VPS'e ve
      host vhost'unun `127.0.0.1:3200`'e gittiğini doğrulayın. Bu düzelene
      kadar developer portalının sitemap'i, robots'u ve canonical etiketleri
      canlıda yok.

## 2. Bu ay

- [ ] **Şikayetvar profilini sahiplenin** — ilk şikâyet gelmeden. Bu sayfalar
      `Review` + `AggregateRating` yapılandırılmış verisi yayınlar ve LLM'ler
      tarafından okunur. Ölçülen durum: Adisyo profili sahiplenilmiş ve yanıt
      veriyor; Simpra düşük puanlı ve sahipsiz görünüyor.
- [ ] **YouTube** — ölçülen en güçlü tekil sinyal marka bahsiydi, ve Türkçe
      restoran-teknolojisi video alanı fiilen boş: oradaki sonuçlar 2016 dönemi
      tanıtım videoları.
- [ ] **Teslimat platformu partner listeleri** (Yemeksepeti / Getir / Trendyol /
      Migros) ve GİB özel entegratör ekosistem sayfaları — bu dikeydeki en
      yüksek otoriteli alıntı kaynakları.

## 3. Müşteri geldikçe

- [ ] **Capterra TR / GetApp** — TR restoran-POS dizininde şu an Türk
      satıcılardan yalnızca Simpra listeleniyor. 20–30 gerçek yorum, her motorun
      güvendiği bir yüzeyde ilk üçe taşır.
- [ ] Üçüncü taraf "en iyi / karşılaştırma" listelerine girmek için iletişim.
      Ticari sorgularda AI'ın alıntıladığı sayfalar bunlar, ve neredeyse hepsi
      satıcı kaynaklı — yani editoryal bir kapı değil, bir görüşme meselesi.

## Asla yapılmayacaklar

- Satın alınmış ya da teşvikli yorum yok.
- Gerçek yorum olmadan `aggregateRating` / `Review` yapılandırılmış verisi yok.
  Sıfır müşteriyle bunu yayınlamak uydurma yorum verisi olur: hem politika
  ihlali, hem de ilk denetimde çöker.

## Regresyon riski

- **Cloudflare**: yönetilen AI-crawler bloğu 2026-08-25'te kaldırıldı ve
  doğrulandı. Ancak 15 Eylül 2026'dan itibaren Cloudflare, mevcut ücretsiz
  müşteriler için karma amaçlı AI crawler'larını varsayılan olarak engelliyor.
  Bu ayar bir commit olmadan geri gelebilir; o tarihten sonra tekrar kontrol
  edin:

      curl -s -A "Mozilla/5.0 (compatible; OAI-SearchBot/1.0)" -o /dev/null \
        -w "%{http_code}\n" https://hummytummy.com/tr

  200 beklenir. 403 görürseniz blok geri gelmiştir.

- **Canonical**: her dağıtımdan sonra çalıştırın —

      node --use-system-ca landing/scripts/canonical-check.mjs \
        https://hummytummy.com \
        --expect-origin=https://hummytummy.com

  Sitemap'teki her URL'in kendisini gösterdiğini doğrular. `--expect-origin`
  host'u da kontrol eder: yaşanan gerçek olay yanlış host'tu (canonical'lar
  apex'i gösteriyordu, orada her URL'e SPA kabuğu dönüyor) ve yalnızca yol
  karşılaştıran bir kontrol bunu "temiz" diye raporlar.

  Çıkış kodları: `0` hepsi doğrulandı, `1` gerçek bir canonical hatası var,
  `2` bazı URL'ler **kontrol edilemedi**. Sonuncusu genelde ağ kaynaklıdır —
  27 Ağustos'ta bu komutu çalıştırdığımda 139 URL'in 137'si doğrulandı, 2'si
  kurumsal bir içerik filtresinin "Access Denied" sayfasını döndürdüğü için
  kontrol edilemedi (site sağlamdı, o iki sayfayı "Shopping" diye
  sınıflandırıp engelleyen ağdı). Kod bunu ayrı raporlar ve `2` ile çıkar;
  "doğrulanmadı" ile "hatalı" aynı şey değildir. Kurum ağından çalıştırıyorsanız
  ve `2` alıyorsanız önce hangi URL'lerin engellendiğine bakın. Bu hata bir kez
  sessizce yaşandı: sayfalar doğru render oluyordu ve yalnızca indekslenmemeyi
  istiyorlardı.
