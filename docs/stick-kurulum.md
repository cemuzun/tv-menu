# Android TV çubuğu + Vitrin

Samsung dahil her televizyonda en sorunsuz kurulum, televizyonun kendi sistemine uygulama yüklemek yerine bir Android TV çubuğu takmaktır. Çubuk duvardan beslenir, Vitrin açılışta başlar ve ekran uyumaz.

## Hangi çubuk

Uygun olanlar:

- **Xiaomi TV Stick 4K** — uygun fiyat, Google TV, APK yan yükleme açık
- **Fire TV Stick 4K Max** — Downloader ile APK kurulur

Uygun olmayanlar:

- **Fire TV Stick**’in **Vega OS** ve **Select** modelleri yan yüklemeyi kapatır. Kutu üzerinde Vega veya “apps from Amazon only” yazıyorsa almayın.
- **Google TV Streamer** çalışır, fakat aynı iş için pahalıdır.

## Güç

Çubuğu televizyonun USB girişinden beslemeyin. TV uyuyunca USB elektriği kesilir ve çubuk kapanır. Kutudaki adaptörle bir prize takın. HDMI kablosu yalnızca görüntü içindir.

## APK’yı kurma

Güncel dosya her zaman şuradadır:

https://vitrin.cberkuzun.workers.dev/apk

### Downloader ile

1. Çubukta Google Play veya Amazon mağazasından **Downloader** (AFTVnews) uygulamasını kurun.
2. Downloader’ı açın, adres çubuğuna kısa adresi yazın: `https://vitrin.cberkuzun.workers.dev/apk`
3. İndir bitince **Yükle** deyin.
4. “Bilinmeyen kaynaklar” sorulursa Ayarlar’a gidip Downloader için kuruluma izin verin, sonra geri dönüp yüklemeyi bitirin.

### USB ile

1. `vitrin.apk` dosyasını (yukarıdaki kısa adresten) bir belleğe kopyalayın.
2. Belleği çubuğa takın (gerekirse OTG adaptör).
3. Bir dosya yöneticisiyle APK’yı açıp yükleyin. Yine bilinmeyen kaynak izni gerekir.

## Çubuk ayarları

1. **Ayarlar → Uygulamalar → Özel uygulama erişimi → Bilinmeyen uygulamaları yükle** — Downloader veya dosya yöneticisi için açık.
2. **Ayarlar → Cihaz tercihleri → Ekran koruyucu** (Screen saver) — **Yok / Kapalı**. Fire TV’de **Ayarlar → Ekran ve sesler → Ekran koruyucu**.
3. **Ayarlar → Uygulamalar → Vitrin → Başlangıçta aç** veya çubuğun “başlangıç uygulaması” ayarı. Xiaomi’de **Ayarlar → Cihaz tercihleri → Başlangıç** altında Vitrin’i seçin. Fire TV’de Launcher Manager veya çubuğun “Launch on boot” ayarı varsa Vitrin’i seçin; yoksa açılışta Vitrin simgesine bir kez basın, uygulama kendini açık tutar.
4. Vitrin’i bir kez açın. Ekranda 4 haneli kimlik ve şifre görünür. Telefon veya bilgisayardan panele girip **Ekran ekle** ile şube, ad, kimlik ve şifreyi yazın.

Vitrin, Android’de `FLAG_KEEP_SCREEN_ON`, uyku kilidi ve ön plan servisi ile çubuğun ekranını açık tutar. Yine de çubuğun kendi ekran koruyucusunu kapatın; ikisi birlikte çalışır.

## Samsung televizyon kontrol listesi

Çubuk Samsung’a takılıysa televizyon da kendi kendine kapanmasın:

- **Otomatik kapanma (Auto Power Off):** Kapalı
- **Uyku zamanlayıcısı / Off timer:** Kapalı
- **Eco Solution / enerji tasarrufu uyku süresi:** Kapalı
- **Son uygulamayı çalıştır / Autorun Last App:** Kapalı kalabilir. Bunun yerine **son HDMI girişinde başla** açık olsun ki priz gelince çubuğun olduğu HDMI seçilsin
- **Smart Hub otomatik başlatma:** Kapalı (TV kendi ana ekranına kaçmasın)
- **Anynet+ (HDMI-CEC):** Açık, böylece çubuk açılınca TV o HDMI’ya geçer. CEC’in “TV kapanınca cihazı kapat” seçeneği çubuğu da kapatıyorsa yalnızca TV’nin kendi uyku zamanlayıcısını kapatmak yeter; çubuk duvar adaptöründe kalsın

Tabela ve uzun süre aynı görüntü için: ev tipi OLED ve bazı LED paneller sabit menüde iz bırakabilir. Gün boyu aynı kare kalacaksa ticari ekran veya periyodik slayt kullanın. Bu bir ev televizyonunun garanti kapsamı dışına çıkabilir.
