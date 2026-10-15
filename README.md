# 🎮 YouTube Playables Hub

Tamamen reklamsız, çevrimdışı çalışabilen, kişiselleştirilmiş öneri motoruna sahip ve çoklu görev (sol/sağ dock, yüzen pencere, şeffaf arka plan) özellikli profesyonel **YouTube Playables** merkezi.

---

## ✨ Özellikler

- **100% YouTube Playables Kapsamı (1,500+ Oyun):**
  - YouTube Innertube API üzerinden `visitorData` sayfalamasıyla taranan 1,501 benzersiz oyun kataloğu.
  - İstenen oyun tıklandığında anında indirip reklamsız motorla çalıştıran On-Demand universal crawler (`crawler.py`).
  - Unity WebGL, Cocos Creator (UUID bundle resolver), Construct 3 (`offline.json`) ve Phaser/Pixi motor desteği.

- **🛡️ Evrensel Reklam Atlama & Otomatik Ödül Onayı:**
  - `playables_api_mock.js` sayesinde `requestRewardedAd` ve `requestInterstitialAd` çağrıları reklam gösterilmeksizin doğrudan başarıyla onaylanır (`Promise.resolve(true)`).
  - Oyuncuya ödülleri anında verilir, bekleme veya reklam izleme zorunluluğu yoktur.

- **🔄 Otomatik Tespit & Güncelleme Motoru (`sync_engine.py`):**
  - Yeni çıkan Playables oyunlarını otomatik tespit eder.
  - YouTube CDN'inde güncellenen oyunların hash/sürüm değişimlerini izleyip yerel dosyaları otomatik yeniler.

- **🎯 "Senin Oyun Tarzına Özel" Kişiselleştirilmiş Öneri Algoritması:**
  - Oynadığınız oyunların sürelerini (heartbeat) arka planda kaydederek oyuncu arketipinizi belirler (Strateji Ustası, Bulmaca & Zeka Dehası, Aksiyon Şampiyonu, Sporcu, Gündelik Oyuncu).
  - Ağırlıklı puanlama formülüyle oyun tarzınıza en uygun oyunları öne çıkarır.

- **👤 Kullanıcı & Hesap Sistemi:**
  - Kayıt olma, giriş yapma, JWT token & HttpOnly Cookie desteği.
  - Cihazdaki çevrimdışı favorileri ve oyun sürelerini tek tıkla hesaba aktarma (Sync).
  - SMTP üzerinden güvenli tokenlı Şifremi Unuttum ve Şifre Değiştirme akışı.
  - Sharp kütüphanesiyle otomatik optimize edilen (128x128 WebP) profil fotoğrafı yükleme.

- **🖼️ Çoklu Görev & Esnek Ekran Modları:**
  - **Sola / Sağa Yapıştırma:** Dikey ekranlı oyunları sola veya sağa sabitleyip yan tarafta video/YouTube izleyebilirsiniz.
  - **Serbest Sürükle (Floating PiP):** Pencereyi ekranın istediğiniz yerine taşıyabilir, yeniden boyutlandırabilirsiniz.
  - **Şeffaf Arka Plan:** Arka planda oynayan videoyu veya içeriği engellemeden şeffaf modalda oyun oynama.
  - **Daima En Üstte Favoriler:** Yıldızlanan favori oyunlar anında grid'in en başına taşınır.
  - **CDN Görsel Proxy (`/api/thumb`):** Hotlink ve 403 engellerini aşan görsel veled-i koruması.

---

## 🚀 Hızlı Başlangıç

### 1. Yerel Olarak Çalıştırma

```bash
# Bağımlılıkları yükleyin
npm install

# Sunucuyu başlatın
chmod +x oyna.sh
./oyna.sh
```
Tarayıcınızda otomatik olarak `http://localhost:8080` açılacaktır.

---

### 2. Docker & Docker Compose ile Çalıştırma

Sistem **PostgreSQL** ve **Redis** ile tam entegre çalışır. Ortam değişkenleri belirtilmediğinde ise yerel depolama motoruyla sıfır konfigürasyonla çalışmaya devam eder.

```bash
# Ortam değişkenlerini hazırlayın
cp .env.example .env

# Docker container'larını başlatın
docker-compose up -d --build
```

Container'lar ayağa kalktığında:
- **Uygulama:** `http://localhost:8080` (veya `$PORT`)
- **PostgreSQL:** `localhost:5432`
- **Redis:** `localhost:6379`

---

## ⚙️ Ortam Değişkenleri (.env)

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PORT` | `8080` | Web sunucu portu |
| `APP_BASE_URL` | `https://gamehost.dev` | Şifre sıfırlama linkleri için alan adı |
| `DATABASE_URL` | `postgres://playables:playables_secret@postgres:5432/playables_hub` | PostgreSQL bağlantı adresi |
| `REDIS_URL` | `redis://redis:6379` | Redis önbellek bağlantı adresi |
| `SMTP_HOST` | `smtp.example.com` | E-posta SMTP sunucusu |
| `SMTP_PORT` | `587` | SMTP portu |
| `SMTP_SECURE` | `false` | SSL/TLS (465 için true, 587 için false) |
| `SMTP_USER` | `user@example.com` | SMTP kullanıcı adı |
| `SMTP_PASS` | `password` | SMTP şifresi |
| `MAIL_FROM` | `"Playables Hub <no-reply@gamehost.dev>"` | Gönderen e-posta adresi |
| `JWT_SECRET` | - | Oturum doğrulama için gizli anahtar |

---

## 🗂️ Dizin Yapısı

```
Playables/
├── index.html                 # Responsive Web Hub, Modallar, Docking ve UI
├── server.js                  # Production Express API, Auth, Sharp, Proxy
├── db.js                      # PostgreSQL & Local DB çift yönlü katmanı
├── redisClient.js             # Redis & Bellek içi önbellekleme
├── mailer.js                  # Nodemailer SMTP şifre sıfırlama servisi
├── recommendationEngine.js   # Oyuncu arketipi & oyun öneri motoru
├── playables_api_mock.js      # YouTube Playables API taklit ve reklam atlayıcı
├── crawler.py                 # Unity, Cocos, Construct evrensel indirici
├── sync_engine.py             # 100% katalog & güncelleme takipçisi
├── catalog.json               # 1,501 benzersiz oyunluk meta veri kataloğu
├── Dockerfile                 # Node 20 + Python3 + Sharp container imajı
├── docker-compose.yml         # App + Postgres 16 + Redis 7 stack
├── .env.example               # Örnek konfigürasyon şablonu
└── oyna.sh                    # Tek tıkla yerel başlatıcı
```

---

## 📄 Lisans
Özel proje / Kişisel kullanım.
