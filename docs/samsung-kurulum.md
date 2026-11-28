# Samsung Smart TV — Vitrin uygulamasını kurma

Vitrin, Samsung’da tarayıcı sekmesi olarak çalışmaz. Televizyona imzalanmış bir Tizen uygulaması (`Vitrin.wgt`) kurulur. Uygulama kendi `index.html` dosyasını açar, `tizen.power` ile ekranı açık tutar ve `webapis.appcommon.setScreenSaver` ile ekran koruyucuyu kapatır.

Bu paket şunları ister (`tizen/config.xml`):

- `http://tizen.org/privilege/internet` — menüyü indirmek
- `http://tizen.org/privilege/power` — `tizen.power.request("SCREEN", "SCREEN_NORMAL")`
- `http://tizen.org/privilege/tv.display` — ekran kontrolü
- `http://developer.samsung.com/privilege/tvinfo` — `setScreenSaver`
- `http://developer.samsung.com/privilege/productinfo` — cihaz bilgisi
- `http://tizen.org/privilege/tv.inputdevice` — kumanda tuşları

## 1. Televizyonda Geliştirici Modu

1. Televizyonu ev ağınıza bağlayın. Bilgisayar aynı ağda olsun.
2. Uzaktan kumandada **Uygulamalar** (Smart Hub) açıkken sırayla `1 2 3 4 5` tuşlarına basın.
3. Bazı modellerde: **Ayarlar → Destek → Cihaz Bakımı → Geliştirici modu**.
4. **Geliştirici modu**nu açın.
5. **Host PC IP** alanına bu bilgisayarın yerel IP adresini yazın (`ipconfig` veya `ip addr`).
6. Televizyonu kapatıp açın. Geliştirici modu yeniden başlamadan sdb bağlanmaz.

## 2. Tizen Studio ve sertifika eklentisi

1. [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) kurun.
2. Package Manager’da **TV Extensions** ve **Samsung Certificate Extension** paketlerini kurun.
3. Kurulumdan sonra yeni bir terminal açın. `tizen version` ve `sdb version` komutları çalışmalı. Çalışmıyorsa Tizen Studio’nun `tools` ve `tools/ide/bin` klasörlerini PATH’e ekleyin.

## 3. Samsung sertifikası (yazar + dağıtıcı)

Yan yükleme için hem author hem distributor sertifikası gerekir. Certificate Manager ikisini bir profilde üretir.

1. Tizen Studio → **Tools → Certificate Manager**.
2. **+** ile **Samsung** sertifikası seçin. Tizen (mobil) sertifikası TV’ye kurulmaz.
3. Profil adı verin, örneğin `VitrinTV`. Bu ad, aşağıdaki `--profile` değeridir.
4. Samsung hesabınızla giriş yapın.
5. Televizyonun **DUID** değerini ekleyin. DUID’yi Geliştirici modu penceresinde görürsünüz. Birden fazla TV varsa her birinin DUID’ini aynı profile ekleyin.
6. Sihirbazı bitirin. Author ve distributor sertifikaları bu profilin içine yazılır.

Geliştirici sertifikası yaklaşık bir yıl sonra dolar. Süre dolunca uygulama açılmaz; yeni sertifikayla yeniden imzalayıp kurun.

## 4. İmzala ve kur

Depodan:

```bash
bash scripts/tizen-sign-install.sh --profile VitrinTV --ip 192.168.1.40
```

Komut şunları yapar:

1. `scripts/build-wgt.sh` ile güncel oynatıcıyı pakete koyar.
2. `tizen package -t wgt -s VitrinTV` ile imzalar.
3. `sdb connect` ile TV’ye bağlanır.
4. `tizen install` ile `Vitrin-signed.wgt` dosyasını kurar.

İmzalı dosya `dist-pkg/Vitrin-signed.wgt` olarak da kalır. Elle kurmak için:

```bash
sdb connect 192.168.1.40
tizen install -n dist-pkg/Vitrin-signed.wgt -t 192.168.1.40:26101
```

Kurulum bitince uygulamayı **Smart Hub uygulama listesinden** açın. Adres çubuğuna site yazmak bu paket değildir.

İlk açılışta ekranda 4 haneli kimlik ve 4 haneli şifre görünür. İşletme panelinde **Ekran ekle** formuna bu ikisini, ekran adını ve şubeyi yazın.

## 5. Ekranın kapanmaması

Uygulama çalışırken `tizen.power` ve ekran koruyucu kapatma çağrıları dakikada bir yinelenir. Yine de televizyonun kendi zamanlayıcılarını kapatın:

- **Ayarlar → Genel → Güç ve Enerji Tasarrufu** (eski modeller: **Sistem → Eco Solution**)
- **Otomatik kapanma / Auto Power Off:** Kapalı
- **Uyku zamanlayıcısı:** Kapalı
- **Anynet+ (HDMI-CEC):** Çubuk veya kaynak kullanıyorsanız açık bırakın; yalnızca Tizen uygulaması varsa CEC’in TV’yi kapatmadığından emin olun

Ayrıntılı çubuk kurulumu için `docs/stick-kurulum.md`.

## 6. Mağaza — şimdilik yok

Google Play ve Samsung Seller Office yayını ertelendi. Ekip uygulamayı geliştirici moduyla kurar. İleride mağaza açılırsa imza ve liste ayrı bir iş olur; bugünkü kurulum yolu yukarıdaki yan yüklemedir.
