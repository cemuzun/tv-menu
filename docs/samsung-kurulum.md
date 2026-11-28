# Samsung televizyona Vitrin kurma

Vitrin, Samsung’da tarayıcı sekmesi değildir. 2018 ve sonrası (Tizen 4.0 ve üzeri) televizyona **imzalı** bir uygulama paketi (`vitrin.wgt`) kurulur. İmzalanmamış paket televizyon tarafından reddedilir.

Sabah televizyonun kendiliğinden menüye dönmesi her Samsung modelinde garanti değildir. O davranışın sağlam yolu, aynı televizyona bir **Android HDMI çubuk** takmaktır. Çubuk, sitedeki APK ile kurulur. Adımlar `docs/stick-kurulum.md` dosyasındadır.

## Sizin yapmanız gerekenler

Bunları bu depo sizin yerinize üretemez:

1. Bir **Samsung Developers** hesabı. Sertifika bu hesaba bağlanır. Hesabı siz açarsınız: [Samsung Developers](https://developer.samsung.com/).
2. Her televizyonun **DUID** değeri. Distributor sertifikası yalnızca listedeki cihazlara kurulum izni verir. Yeni bir televizyon eklemek için DUID’i sertifikaya yazıp paketi yeniden imzalamak gerekir.
3. Sertifika dosyalarını GitHub sırlarına koymak. Parolaları sohbete yapıştırmayın.

Hazır olunca şunları gönderin, sırların kendisini değil:

- Sertifikanın bağlı olduğu Samsung hesabının e-postası
- Her televizyon için model adı, yıl ve DUID
- Aşağıdaki dört GitHub sırrının eklendiğinin onayı

| Sır | İçerik |
| --- | --- |
| `TIZEN_AUTHOR_P12_BASE64` | `author.p12` dosyasının base64 hali |
| `TIZEN_AUTHOR_PASSWORD` | Author sertifikasının parolası |
| `TIZEN_DISTRIBUTOR_P12_BASE64` | `distributor.p12` dosyasının base64 hali |
| `TIZEN_DISTRIBUTOR_PASSWORD` | Distributor sertifikasının parolası |

Sırlar durunca GitHub’daki **Tizen package** işi paketi imzalar ve son sürüme `vitrin.wgt` olarak yükler. Sırlar yokken iş yalnızca imzasız bir arşiv üretir. O arşiv televizyona kurulmaz.

Base64 örneği, dosyayı sır olarak kaydederken:

```bash
base64 -w0 author.p12
```

## 1. Geliştirici modu

1. Televizyonu ve kurulum yapılacak bilgisayarı aynı eve ağına bağlayın.
2. Kumandada **Uygulamalar** (Smart Hub) açıkken `1 2 3 4 5` tuşlarına basın.
3. Bazı modellerde: **Ayarlar → Destek → Cihaz Bakımı → Geliştirici modu**.
4. **Geliştirici modu**nu açın.
5. **Host PC IP** alanına bu bilgisayarın yerel adresini yazın (`ip addr` veya `ipconfig`).
6. Televizyonu kapatıp açın. Yeniden başlamadan `sdb` bağlanmaz.
7. DUID bu pencerede de yazabilir. Yazmıyorsa: **Menü → Destek → Samsung ile iletişim → Benzersiz cihaz kimliği**, veya bağlandıktan sonra `sdb shell 0 getduid`.

## 2. Tizen Studio

1. [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) kurun.
2. Package Manager’da **TV Extensions** ve **Samsung Certificate Extension** paketlerini kurun.
3. Yeni bir terminalde `tizen version` ve `sdb version` çalışmalıdır. Çalışmıyorsa Tizen Studio `tools` ve `tools/ide/bin` klasörlerini PATH’e ekleyin.

## 3. Samsung sertifikası

TV’ye kurulacak paket **Samsung** sertifikası ister. Düz Tizen (telefon) sertifikası yetmez. Certificate Manager author ve distributor sertifikasını birlikte üretir. Distributor sertifikasını Samsung’un sunucusu verir ve içine yazdığınız DUID’lere kilitlenir.

1. Tizen Studio → **Tools → Certificate Manager**.
2. **+** → **Samsung** → **TV**.
3. Profil adı verin, örneğin `VitrinTV`.
4. Yeni bir author sertifikası oluşturun veya var olan `author.p12` dosyasını seçin. Aynı uygulamanın sonraki sürümleri **aynı author sertifikasıyla** imzalanmalıdır. Yedeğini saklayın.
5. Samsung hesabınızla giriş yapın.
6. Distributor sertifikasına her televizyonun DUID’ini ekleyin. Bağlı televizyon listede görünüyorsa `+` ile de eklenir.
7. Sihirbazı bitirin.

Sertifika dosyaları genelde `SamsungCertificate/<profil>/` altındadır. `author.p12` ve `distributor.p12` dosyalarını ve parolalarını yukarıdaki GitHub sırlarına koyun.

İlk kurulumda Device Manager’da televizyona sağ tıklayıp **Permit to install applications** deyin. Bu, sertifikayı televizyona tanıtır. Atlanırsa kurulum `118, -12` ile düşebilir.

Geliştirici sertifikası yaklaşık bir yıl sonra dolar. Süre dolunca uygulama açılmaz. Yeni distributor sertifikasıyla yeniden imzalayıp kurun. Author sertifikasını değiştirmeyin.

## 4. İmzala ve kur

Bilgisayarda, deponun kökünde:

```bash
bash scripts/tizen-sign-install.sh --profile VitrinTV --ip 192.168.1.40
```

Komut güncel oynatıcıyı paketler, `VitrinTV` profiliyle imzalar, `sdb connect` ile bağlanır ve `tizen install` ile kurar. İmzalı dosya `dist-pkg/vitrin.wgt` olur.

Elle kurmak için:

```bash
sdb connect 192.168.1.40
sdb devices
tizen install -n dist-pkg/vitrin.wgt -t 192.168.1.40:26101
```

`sdb devices` çıktısındaki ad, DUID değildir. Kurulum hedefi IP ve `26101` kapısıdır.

Kurulum bitince uygulamayı **Smart Hub’daki uygulama listesinden** açın.

## 5. İlk açılış ve sonraki açılışlar

İlk açılışta ekranda 4 haneli kimlik ve şifre görünür. İşletme panelinde **Ekran ekle** ile bu ikisini, ekran adını ve şubeyi yazın.

Eşleşmeden sonra uygulama menüyü tam ekran açar. Ağ yoksa son kaydedilen görseller gelir, ağ dönünce güncellenir. Ekran koruyucu ve `tizen.power` ile ekran açık tutulmaya çalışılır.

Kimliği yeniden göstermek için:

- Panelde, ekran sayfasında **Kodu TV’de göster**. Televizyon kimliği, şifreyi ve QR’yi yaklaşık iki buçuk dakika gösterir, sonra menüye döner.
- Kumandada OK tuşuna uzun basın veya **Menu** tuşuna basın. Aynı kart 30 saniye durur. Kısa OK basışı menüyü bozmaz.
- **Ekranı sil** televizyonu yeni bir kimlikle baştan eşleşmeye döndürür.

## 6. Açılışta kendiliğinden başlama

Paket arka planda çalışmaz (`background-support="disable"`). Seller Office ön testi `enable` değerini kritik kusur sayar. Uygulama ön planda menüyü gösterir ve ekran koruyucuyu kapatmaya devam eder. `prelaunch.support` durur; bu, bazı modellerde uygulamanın önden hazırlanmasına yarar, arka plan izni değildir.

Tüketici Samsung televizyonlarında yan yüklenen bir uygulamanın Android’deki gibi her soğuk açılışta kendiliğinden başlaması **garanti değildir**. Modelde varsa şunlara bakın:

- **Ayarlar → Genel → Sistem Yöneticisi → Otomatik başlatma** veya benzeri bir “uygulamayı açılışta başlat” maddesi
- **Son uygulamayı çalıştır** açıksa, Vitrin son açık uygulamaysa geri gelebilir

Bu madde yoksa veya işe yaramazsa, sabah sıfır dokunuş için HDMI çubuğu kullanın.

Televizyonun kendi kapanma zamanlayıcılarını da kapatın:

- **Ayarlar → Genel → Güç ve Enerji Tasarrufu** (eski modeller: **Sistem → Eco Solution**)
- **Otomatik kapanma:** Kapalı
- **Uyku zamanlayıcısı:** Kapalı

## 7. Samsung Seller Office

Mağaza yolu, yan yüklemeden ayrıdır. Sideload sertifikası mağaza imzası değildir. Başvuru [Samsung Apps TV Seller Office](https://seller.samsungapps.com/) üzerindendir.

Başvuruda genelde şunlar istenir:

- Samsung satıcı hesabı. Ülkeye göre şirket bilgisi istenebilir.
- Uygulama adı, Türkçe açıklama, simgeler ve ekran görüntüleri.
- Kısa bir gizlilik metninin adresi. Vitrin hesap açmadan menü gösterir; yine de bir sayfa beklenir.
- Hangi model gruplarına çıkılacağı. Bu paket Tizen 4.0 (2018) ve sonrasını hedefler.
- İncelemenin menüyü görebilmesi için yazılı deneme adımları. Eşleşmemiş ekran boş kimlik kartı gösterir. İnceleme bunu kusur sayabilir.

Samsung sabit bir süre yayınlamaz. Süre, testçi yoğunluğuna ve kaç tur kusur çıktığına bağlıdır. Temiz bir başvuru pratikte çoğu zaman birkaç iş günü sürer; bu bir söz değildir. Her ret turu yeniden gönderim demektir. Hızlandırma için Seller Office içinde **1:1 Q&A** kaydı açılır.

Mağaza incelemesi, yan yükleme için şart değildir. Birkaç televizyon için DUID’li sertifika yeter.
