# Samsung Apps TV başvurusu

Bu metin, Vitrin paketini Samsung Seller Office üzerinden mağazaya vermek içindir. Müşterinin televizyonuna bilgisayarsız kurulum için mağaza yolu budur. Yan yükleme, her televizyonda bir bilgisayar ve o cihazın DUID değerini ister. Mağaza paketini Samsung imzalar.

Güncel paket sürümü `tizen/config.xml` içinde `1.3.0`, paket adı `vitrinmenu`, uygulama kimliği `vitrinmenu.MenuBoard`. Hedef Tizen 4.0, yani 2018 ve sonrası.

## 1. Hangi şirket hesabı

Seller Office bir satıcı hesabı ister. İki seçenek var. İkisini birden aynı başvuruya yazmayın. Ödeyen ve vergi kaydı hangi şirketteyse hesap o şirket olsun.

- **Seyyah Mobile LLC (Delaware).** ABD şirketi olarak başvuru. Samsung, şirket evrakı, vergi numarası ve ödeyen banka bilgisi isteyebilir.
- **YSC Yazılım Ltd (Türkiye).** Türkiye şirketi olarak başvuru. Yerel vergi ve banka bilgisi bu şirketle eşleşir. Mağaza ülke dağıtımı yine Seller Office’te seçilir.
- **Şahıs.** Şirket yerine kişi hesabı da açılabilir. Ticari satış ve birden fazla müşteri televizyonu için şirket hesabı daha uygundur.

Onay bitmeden uygulama yüklenemez. Hesap incelemesi Samsung’a bağlıdır. Birkaç gün ile birkaç hafta sürebilir.

Kayıt: https://seller.samsungapps.com

## 2. Author sertifikası

Mağaza güncellemeleri **aynı author sertifikası** ile imzalanmak zorundadır. Sertifika değişirse Samsung bunu yeni uygulama sayar, güncelleme olmaz.

1. Tizen Studio Certificate Manager → Samsung → TV.
2. Yeni author sertifikası oluşturun. Samsung hesabı gerekir.
3. `author.p12` dosyasını ve parolasını en az iki yerde yedekleyin. Bilgisayar diskine ek olarak kilitli bir diske kopyalayın. Kayıp olursa aynı uygulamayı güncelleyemezsiniz.
4. GitHub sırlarına koyun. Sohbete yapıştırmayın.
   - `TIZEN_AUTHOR_P12_BASE64`
   - `TIZEN_AUTHOR_PASSWORD`
5. `Tizen package` işi bu sırlar durunca `vitrin-store.wgt` üretir. Samsung, yayın sırasında kendi distributor imzasını ekler. Sizin distributor sertifikanız mağaza için gerekmez. O sertifika yalnızca DUID listesindeki televizyonlara yan yükleme içindir.

Sertifika üretmiyoruz ve uydurmuyoruz. Dosya sizin Certificate Manager çıktınız olmalı.

## 3. Uygulamayı kaydetmek

1. Seller Office’te TV uygulaması oluşturun.
2. Paket olarak `vitrin-store.wgt` yükleyin. İmzası olmayan `Vitrin.wgt` arşivini yüklemeyin.
3. Başlık: `Vitrin`.
4. Metinler, anahtar kelimeler ve kategori `LISTING.md` dosyasındadır. Kategori önerisi Lifestyle. Yaş sınıfı Genel izleyici.
5. Gizlilik adresi: `https://vitrin.cberkuzun.workers.dev/gizlilik`
6. Destek e-postası: `[DESTEK E-POSTASI]`. Bunu siz yazın.
7. Görseller `docs/samsung-store/` altındadır. Simge 512×423, saydam logo 1920×1080, arka plan 1920×1080, dört ekran görüntüsü 1920×1080 JPEG.
8. Gizlilik sayfasındaki `[VERİ SORUMLUSU]` ve `[DESTEK E-POSTASI]` alanlarını başvurudan önce doldurun. Hangi şirket hesabı seçildiyse veri sorumlusu o olsun.

## 4. İnceleme notu

Televizyon kişisel hesap açmaz. Yine de şu adımları App UI Description içine yazın:

1. Uygulamayı açın. Ekranda 4 haneli kimlik ve şifre görünür.
2. `https://vitrin.cberkuzun.workers.dev` panelinden bir işletme açın, ekranı bu kimlikle ekleyin, bir JPG yükleyin.
3. Televizyon menüyü tam ekran gösterir. İkinci sayfa slayt olur.
4. Menu tuşu kimlik kartını 30 saniye gösterir.
5. Return tuşu çıkış sorar. Evet, `tizen.application.getCurrentApplication().exit()` çağırır. Exit tuşuna kod yazmayız. Sistem uygulamadan çıkarır.

Testçi menüyü göremezse başvuru düşebilir. İnceleme sırasında panelde örnek bir işletme ve hazır bir görsel bırakın.

## 5. Süre

Samsung sabit gün vermez. Satıcı hesabı onayı ayrı, uygulama incelemesi ayrı sürer. Temiz bir paket çoğu zaman birkaç iş günü içinde sonuçlanır. Bu bir söz değildir. Her ret turu yeniden gönderimdir. Hızlandırma için Seller Office içinde 1:1 Q&A açılır.

## 6. Sık ret nedenleri

| Neden | Bizde durum |
| --- | --- |
| Return tuşunda çıkış onayı yok | Ana ekranda Return, Evet / Hayır sorar. Evet uygulamayı kapatır. |
| Exit tuşunu yakalamak | Exit kaydedilmez. Uzun basışı da yakalamayız. |
| Ekran koruyucu açık kalıyor | `webapis.appcommon.setScreenSaver` ile OFF istenir. Televizyonun kendi otomatik kapanması ayrıca kapatılmalıdır. |
| http adres | İlk kurulum `https://vitrin.cberkuzun.workers.dev` kullanır. |
| Silince veri kalıyor | Kimlik, şifre ve önbellek yalnızca uygulamanın kendi belleğindedir. Kaldırınca silinir. |
| Kullanılmayan yetki | `application.launch` ve `tv.display` çıkarıldı. İnternet, güç, kumanda ve ekran koruyucu yetkileri duruyor. |
| Gizlilik sayfası yok | `https://vitrin.cberkuzun.workers.dev/gizlilik` |
| Görsel ölçüsü yanlış | Dosyalar 512×423 ve 1920×1080. |
| Author sertifikası değişmiş | Yedeklenen aynı `author.p12` kullanılacak. |

## 7. Sizin yapacaklarınız

1. Seller Office hesabını Seyyah Mobile LLC veya YSC Yazılım Ltd üzerinden açın. Vergi ve banka hangi şirketteyse onu seçin.
2. Samsung Certificate Manager ile author sertifikası üretin, yedekleyin, iki GitHub sırrını ekleyin.
3. `vitrin-store.wgt` çıkınca Seller Office’e yükleyin.
4. `LISTING.md` metnini ve bu klasördeki görselleri girin.
5. Gizlilik sayfasındaki köşe ve e-posta yerlerini doldurup söyleyin. Sayfayı biz güncelleriz.
6. Destek e-postasını listing alanına yazın.
7. İnceleme notuna yukarıdaki beş adımı koyun.
