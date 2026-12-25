# AEGIS Multiplayer & LAN Fan Mod — Kurulum ve Yayınlama Rehberi

> **Atıf ve Lisans:** Orijinal oyun: **Mnilax (AEGIS)** — Bu sürüm ticari olmayan multiplayer fan modudur.
> Orijinal kaynak: [https://github.com/Mnilax/aegis](https://github.com/Mnilax/aegis) · Yazar: [https://x.com/mnilax](https://x.com/mnilax)
> Orijinal `LICENSE` dosyası korunmuştur.

Bu rehber; **Supabase Realtime** veritabanı kurulumunu, **LAN'da Oyna (Yerel Ağ)** sunucusunu, **GitHub fork** push işlemlerini ve **`aegismultiplayer.vercel.app`** adresinde Vercel deploy adımlarını sıfırdan anlatır.

---

## 1. Hangi Veritabanını Seçtik ve Neden?

Ücretsiz katmanda (free tier) ve Vercel ile **kredi kartı istemeden** sorunsuz çalışan en uygun çözüm: **Supabase Realtime + PostgreSQL**'dir.

Avantajları:
- **Presence** kanalları sayesinde sekme kapandığında veya bağlantı koptuğunda oyuncu ismi **otomatik boşa düşer** (hayalet oyuncu kalmaz).
- **Broadcast** kanalları ile konum, yön, uçuş durumu, silah efektleri ve bina yıkımı düşük gecikmeyle (20 Hz smooth interpolation / lerp) senkronize olur.
- `supabase/schema.sql` ile eklenen `active_players` tablosu ve atomik RPC fonksiyonları sayesinde **küresel benzersiz kullanıcı adı** kontrolü veritabanı seviyesinde de garanti edilir.
- Ekstra npm paketi gerektirmez; doğrudan sıfır bağımlılıklı Phoenix WebSocket istemcisi (`src/mp/supabase-realtime.js`) kullanır.

---

## 2. Supabase Kurulumu (Adım Adım)

### Adım 2.1 — Ücretsiz Proje Oluşturma
1. [https://supabase.com](https://supabase.com) adresine gidin ve GitHub hesabınızla giriş yapın.
2. **New Project** butonuna tıklayın.
3. Proje adını `aegis-multiplayer` yazın, güçlü bir veritabanı şifresi belirleyin.
4. Region olarak size en yakın Avrupa bölgesini seçin (ör. `Frankfurt (eu-central-1)`).
5. **Create new project** deyin ve 1–2 dakika hazır olmasını bekleyin.

### Adım 2.2 — Tablo, RLS Güvenlik Kuralları ve Benzersiz İsim Fonksiyonlarını Oluşturma
1. Sol menüden **SQL Editor** → **New query** açın.
2. Depo içindeki [`supabase/schema.sql`](supabase/schema.sql) dosyasının tamamını kopyalayıp yapıştırın.
3. **Run** butonuna basın. (`Success. No rows returned` görmelisiniz.)

Bu SQL şunları oluşturur:
- `public.active_players` tablosu (`client_id`, `username`, `username_key` unique, `mode`, `room_code`, `last_seen`).
- **Row Level Security (RLS)** politikası: anon kullanıcılar sadece aktif (`last_seen > now() - interval '45 seconds'`) kayıtları okuyabilir; doğrudan ekleme/silme kapalıdır.
- Atomik RPC fonksiyonları:
  - `aegis_claim_username(p_client_id, p_username, p_mode, p_room_code)` — 45 saniyedir sessiz kalan eski oturumları siler, isim başkasındaysa `false` döner.
  - `aegis_heartbeat_username(p_client_id, p_room_code)` — 15 saniyede bir canlılık günceller.
  - `aegis_release_username(p_client_id)` — Çıkışta / sekme kapanınca ismi anında serbest bırakır.

### Adım 2.3 — API Anahtarlarını Alma
1. Sol menüden **Project Settings** → **API** sayfasına gidin.
2. Şu iki değeri kopyalayın:
   - **Project URL** (ör. `https://abcdefghijkl.supabase.co`)
   - **anon public** API anahtarı (`eyJ...` ile başlayan)

> **Güvenlik Notu:** **Asla** `service_role` anahtarını Vercel'e (frontend'e) veya GitHub'a eklemeyin! Sadece `anon public` anahtarı kullanılır.

### Adım 2.4 — Realtime Özelliğini Kontrol Etme
- **Project Settings** → **API** / **Realtime** bölümünde Realtime servisinin açık olduğundan emin olun (yeni Supabase projelerinde varsayılan olarak açıktır).

---

## 3. Vercel Environment Variables ve Deploy (`aegismultiplayer.vercel.app`)

1. Kendi GitHub fork deponuzu [https://vercel.com](https://vercel.com) üzerinden **Add New → Project** ile içe aktarın.
2. `vercel.json` otomatik algılanır:
   - Install Command: `npm ci --ignore-scripts --include=dev --no-audit --no-fund`
   - Build Command: `npm run build`
   - Output Directory: `dist`
3. **Environment Variables** bölümüne şu değişkenleri ekleyin:
   | Key | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://YOUR_PROJECT_REF.supabase.co` |
   | `VITE_SUPABASE_ANON_KEY` | Supabase `anon public` anahtarınız |
   | `VITE_LAN_WS_URL` | *(İsteğe bağlı / boş bırakabilirsiniz)* |
4. **Deploy** butonuna tıklayın.
5. **Project Settings → Domains** kısmından `aegismultiplayer.vercel.app` alan adını bağlayın.

> Environment Variable değiştirdikten sonra **Deployments → Redeploy** yapmayı unutmayın; `scripts/build.mjs` bu değerleri derleme sırasında HTML içine gömer.

---

## 4. "LAN'da Oyna" (Yerel Ağ) Modu Nasıl Çalışır?

Tarayıcılar güvenlik nedeniyle yerel ağ IP taraması yapamadığı için LAN modu **3 farklı yöntemle** çalışır:

### Yöntem A — Bulut LAN (Oda Kodu, Supabase ile — Vercel'de Direkt Çalışır)
1. Her iki oyuncu da `aegismultiplayer.vercel.app` adresini açar.
2. **LAN'da Oyna** sekmesini seçer ve **aynı oda kodunu** girer (ör. `EV-WIFI-1`).
3. Listede karşı taraf canlı görünür → **"İstek At"** butonuna basın.
4. Karşı taraf **"X kişisi seninle oynamak istiyor — [Kabul Et] / [Reddet]"** bildiriminde **Kabul Et** deyince ikisi de aynı özel oturuma bağlanır.

### Yöntem B — Gerçek Yerel Wi-Fi / LAN Sunucusu (İnternetsiz Node.js WebSocket)
1. Önce oyunu derleyin:
   ```sh
   npm run build
   ```
2. Yerel LAN sunucusunu başlatın:
   ```sh
   npm run lan
   ```
3. Terminalde şu çıktıyı göreceksiniz:
   ```text
   Yerel adres : http://127.0.0.1:4174/  (WS: ws://127.0.0.1:4174/ws)
   Ağ (LAN)    : http://192.168.1.XX:4174/  (WS: ws://192.168.1.XX:4174/ws)
   ```
4. Aynı Wi-Fi ağındaki diğer bilgisayar/telefon tarayıcısında `http://192.168.1.XX:4174/` adresini açın.
5. **LAN'da Oyna** → Bağlantı Türü: **Yerel Sunucu (Node.js WS)** seçin → Ayarlar'dan WebSocket adresini `ws://192.168.1.XX:4174/ws` yapın.

> Windows Güvenlik Duvarı uyarı verirse **Özel Ağlar (Private Networks)** için Node.js erişimine izin verin.

### Yöntem C — Aynı Tarayıcıda Anında Test (Demo / Sekme Modu)
Supabase ayarlamadan bile **iki tarayıcı sekmesi** açarak (ör. `http://127.0.0.1:4173/` adresinde 2 sekme) şunları hemen test edebilirsiniz:
- Benzersiz isim engelleme (`Bu isim kullanılıyor, başka bir isim seçin`)
- Çıkış / sekme kapanınca ismin boşa düşmesi
- LAN oyuncu listesi + **İstek At / Kabul Et / Reddet**
- Gerçek zamanlı hareket senkronizasyonu ve isim etiketi kuralı (kendi isminiz asla görünmez!)

---

## 5. Tarayıcıda Kaydedilen Ayarlar

Tüm kullanıcı tercihleri (`localStorage` → `aegis.mp.settings.v1`) cihazınızda otomatik kaydedilir:
- Oyuncu ismi
- Son seçilen mod (`Online` / `LAN`)
- LAN oda kodu ve bağlantı türü
- Yerel LAN WebSocket adresi
- Diğer oyuncu isim etiketlerini aç/kapa
- Oyun içi ping & ağ göstergesi
- Bina yıkımı senkronizasyonu
- Davet bildirim sesi
- İsteğe bağlı özel Supabase URL & Anon Key (env ayarlanmamışsa doğrudan tarayıcıdan girmek için)

---

## 6. Yerel Çalıştırma, Test ve GitHub Fork Push Adımları

### Yerel Kurulum ve Çalıştırma
```sh
npm run setup
npm start
```
Tarayıcıda `http://127.0.0.1:4173/` adresini açın.

### GitHub Fork'a Push'lama (`origin` ve `upstream`)
1. Önce GitHub'da `https://github.com/Mnilax/aegis` reposunu kendi hesabınıza **Fork** edin.
2. Ardından terminalde remote'ları yapılandırın (`upstream` zaten `Mnilax/aegis.git` olarak ayarlı):
   ```sh
   git remote add origin https://github.com/KULLANICI_ADINIZ/aegis.git
   git remote -v
   ```
3. Değişiklikleri commit'leyip kendi fork'unuza gönderin:
   ```sh
   git add .
   git commit -m "Add online multiplayer, LAN mode, unique usernames, saved settings and Vercel config"
   git push -u origin main
   ```
4. İleride orijinal repodan güncelleme çekmek isterseniz:
   ```sh
   git fetch upstream
   git merge upstream/main
   ```

---

## 7. Kısa Kontrol Listesi
- [x] Orijinal `LICENSE` ve Mnilax atıf bağlantıları korundu.
- [x] Giriş modalı ve footer'da ticari olmayan fan mod atıfı eklendi.
- [x] Kendi ismimiz kendi ekranımızda **asla** gösterilmez; yalnızca diğer oyuncuların isimleri görünür.
- [x] Oyun ayarları ve multiplayer tercihleri tarayıcıda (`localStorage`) kalıcıdır.
- [x] Orijinal oyun mekanikleri, fizik, kontroller ve arayüz bozulmadan korundu.
