# دليل الإطلاق والتحديث الهوائي (OTA) وبناء Android APK — مملكة النور

دليل عملي خطوة بخطوة لإدارة إصدارات لعبة **«مملكة النور» (Kingdom of Light)** على الويب (**GitHub Pages**) وهواتف الأندرويد (**Capacitor APK** + **التحديث الهوائي المجاني Self-Hosted OTA** عبر `@capgo/capacitor-updater`).

---

## 1. كيف تنشر تحديثاً هوائياً (`OTA`) في 3 أوامر فقط؟

أي تعديل في كود اللعبة أو المراحل أو القصص أو الرسوم أو الصوت (داخل `src/` أو `index.html`) يصل تلقائياً إلى هواتف اللاعبين المثبّتة عليها اللعبة **دون بناء أو تثبيت APK جديد**:

1. **ارفع رقم الإصدار** في `package.json` (مثلاً من `"0.1.0"` إلى `"0.1.1"`).
2. **احفظ التغيير وادفعه إلى GitHub:**
   ```bash
   git add .
   git commit -m "chore: release v0.1.1"
   git push
   ```
3. **ماذا يحدث تلقائياً؟**
   - يعمل مسار `.github/workflows/deploy-web-and-ota.yml` تلقائياً.
   - يبني الويب (`dist/`)، ويضغطه في `dist/ota/bundle-0.1.1.zip` مع توقيع `SHA-256` داخل `dist/ota/latest.json`.
   - ينشرهما على **GitHub Pages**.
   - عند فتح اللاعب لتطبيق الأندرويد، يتحقق `OtaUpdater.ts` في الخلفية بصمت، يحمّل الحزمة، ويعرض شريطاً لطيفاً غير معطّل (`«يتوفر تحديث جديد — اضغط للتطبيق»`) أو يطبّقها تلقائياً في التشغيل التالي — **مع الحفاظ الكامل على حفظ اللاعب (`kol_save_v2_2`)**.

---

## 2. متى تحتاج بناء APK جديد (`minNativeVersion`)؟

لا تحتاج بناء APK جديد إلا عند تغيير طبقة الأندرويد الأصلية، مثل:
- تغيير **أيقونة التطبيق** أو اسمه أو `appId`.
- إضافة **صلاحية جديدة** في `AndroidManifest.xml`.
- تثبيت أو ترقية **إضافة Capacitor أصلية** (Plugin) أو ترقية `compileSdkVersion`.

عند إجراء أحد هذه التغييرات:
1. ارفع `versionCode` في `android/app/build.gradle` (مثلاً من `1` إلى `2`) و`NATIVE_VERSION` في `src/config/release.ts` إلى `'2'`.
2. اضبط `MIN_NATIVE_VERSION` إلى `2` عند تجميع حزمة OTA الجديدة حتى لا تحاول النسخ القديمة من التطبيق تحميل كود يحتاج ميزة أصلية غير موجودة فيها.
3. ادفع وسماً جديداً (مثلاً `git tag v0.2.0 && git push origin v0.2.0`) لبناء APK جديد ونشره تلقائياً في تبويب **Releases**.

---

## 3. إنشاء مفتاح توقيع Android (`Keystore`) بأمان لإصدار `Release APK`

> **تحذير أمان مهم:** لا تحفظ ملف `.keystore` أو كلمات المرور داخل مجلد المشروع أو Git أبداً! (ملف `.gitignore` يحجبها تلقائياً للحماية).

1. على جهازك (أو أي جهاز به `keytool` ضمن JDK)، أنشئ المفتاح مرة واحدة واحفظه في مكان آمن خارج المشروع (مثل Google Drive مشفّر أو مدير كلمات مرور):
   ```bash
   keytool -genkey -v -keystore kol-release.keystore -alias kol-key -keyalg RSA -keysize 2048 -validity 10000
   ```
2. حوّل الملف إلى نص `Base64` (في PowerShell):
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("kol-release.keystore")) | Set-Clipboard
   ```
3. افتح مستودع المشروع على GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret** وأضف الأسرار الأربعة:
   - `ANDROID_KEYSTORE_BASE64`: النص المنسوخ من الخطوة السابقة.
   - `ANDROID_KEYSTORE_PASSWORD`: كلمة مرور ملف الـ keystore.
   - `ANDROID_KEY_ALIAS`: الاسم المستعار (مثل `kol-key`).
   - `ANDROID_KEY_PASSWORD`: كلمة مرور المفتاح.

*(ملاحظة: قبل إضافة هذه الأسرار الأربعة، يبني مسار `Build Android APK` تلقائياً نسخة `kingdom-of-light-debug.apk` صالحة للتثبيت المباشر والاختبار على هاتفك!)*

---

## 4. كيفية تنزيل `kingdom-of-light.apk` وتثبيته على هاتفك الأندرويد

1. **من تبويب `Actions` (للتجربة السريعة):**
   - افتح مستودع المشروع على GitHub → تبويب **Actions** → اختر **Build Android APK (Capacitor)** → اضغط **Run workflow**.
   - بعد اكتمال البناء (~3–5 دقائق)، انزل إلى قسم **Artifacts** واضغط **`kingdom-of-light-apk`** لتحميل الملف المضغوط واستخراج ملف `.apk`.
2. **من تبويب `Releases` (عند دفع وسم إصدار `v*`):**
   - نفّذ `git tag v0.1.0 && git push origin v0.1.0` ← يظهر ملف الـ `.apk` مباشرةً للتحميل في صفحة **Releases** دون الحاجة لفك ضغط!
3. **التثبيت على الأندرويد:** انقل ملف `.apk` إلى هاتفك، افتحه، واسمح بالتثبيت من مصادر غير معروفة (*Install unknown apps*) عند الطلب، ثم ابدأ اللعب!

---

## 5. التوقيع التشفيري لحزم التحديث الهوائي (`Ed25519` — حماية النزاهة)

يدعم `OtaUpdater.ts` و`scripts/pack-ota.mjs` توقيعاً رقمياً مستقلاً بخوارزمية **`Ed25519`** (`@noble/ed25519`) فوق السلسلة المعيارية `version|minNativeVersion|url|checksum` لمنع قبول أي `latest.json` غير موقّع بمفتاحك الخاص.

1. **ولّد زوج مفاتيح `Ed25519` مرة واحدة فقط على جهازك** (لا تحفظ المفتاح الخاص داخل المشروع أبداً!):
   ```bash
   node -e "import('@noble/ed25519').then(async ed => { const priv = ed.utils.randomSecretKey(); const pub = await ed.getPublicKeyAsync(priv); console.log('OTA_SIGNING_PRIVATE_KEY=' + Buffer.from(priv).toString('hex')); console.log('VITE_OTA_PUBLIC_KEY_HEX=' + Buffer.from(pub).toString('hex')); })"
   ```
2. **أضف المفتاحين في GitHub Repository Settings → Secrets and variables → Actions:**
   - **Secret سري:** `OTA_SIGNING_PRIVATE_KEY` (64 حرف hex — يُستخدم فقط داخل `deploy-web-and-ota.yml` لتوقيع `latest.json`).
   - **Variable (أو Secret):** `VITE_OTA_PUBLIC_KEY_HEX` (64 حرف hex — المفتاح العام الآمن الذي يتحقق به التطبيق من التوقيع ويرفض أي ملف غير موقّع).

