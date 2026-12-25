# مملكة النور | Kingdom of Light

لعبة ألغاز سحرية رونية (**Match-3**) وسرد قروسطي مظلم ثنائية اللغة (**العربية الفصحى السردية `RTL`** و**الإنجليزية `LTR`**)، مبنية بـ **TypeScript (Strict Mode)** + **Phaser 3** + **Matter.js** (على مستوى أحداث النجاة فقط) + **Vite** بدون أطر واجهات ثقيلة.

> **Kingdom of Light** is a bilingual (`AR` Modern Standard Arabic RTL / `EN` LTR) dark medieval narrative Match-3 & runic magic web game powered by TypeScript, Phaser 3, per-scene Matter.js physics, procedural Pixel Art, and Web Audio synthesis.

---

## المميزات الأساسية | Core Features

- **لوحة رونية (`8×8`) + مذبح الرون المزدوج (`2-Rune Altar`):** 6 رموز رونية متمايزة شكلاً ولوناً (آمنة لعمى الألوان) و**16 قاعدة سحرية مخفية** تُكتشف بالتجربة والخطأ فقط وتُدوَّن تلقائياً في **سجل التعويذات (`0/16`)**.
- **الأميرة الحيّة وتأثير الجلسات المتواصل:** موارد قصيرة المدى (`HP`، `Mana`، `Fatigue`، الإكسيرات مع تعافٍ زمني حقيقي بين الجلسات) مفصولة عن عدادات نفسية طويلة المدى (`Soul`، `Sanity`، `Knowledge`) وإنقاذ «همس الأم» الوحيد.
- **حملة كاملة من 4 عوالم (28 محطة):**
  1. الحديقة الوردية (`w1_l1..w1_choice`) + صدمة صندوق `?` والفراشة الذهبية + حدث النجاة **طباشير الختم (`ProtectDrawScene`)**.
  2. أروقة الصمت (`w2_l1..w2_choice`) + عقبات الجليد (`ice_1/2`) + حدث النجاة **رماد الأرشيف (`DigPathScene`)**.
  3. ساحة الرماد والأسوار (`w3_l1..w3_choice`) + عقبات الأقفال (`lock`) + حدث النجاة **سلاسل الأسوار (`TangledChainsScene`)**.
  4. غرفة المرايا والقرار (`w4_l1..w4_choice`) + عقبات الرمل (`sand`) + حدث النجاة **حصر المرآة (`MirrorTrapScene`)**.
- **4 نهايات متكاملة بلا ثغرات:** *الفناء الصامت* (مع اللوحة الصامتة المستمرة)، *سجن التصورات الوردية* (مع الحلم الوردي الأبدي)، *العرش والعدل*، و*الرحيل الحر*.
- **أصول وصوت إجرائيان 100%:** لا تعتمد على ملفات صور أو صوت خارجية للعمل؛ تعمل حتى عند انقطاع الإنترنت.

---

## التشغيل المحلي خطوة بخطوة | Local Development

المتطلبات: **Node.js 20+** و**npm 10+** (لا حاجة لتثبيت Unity).

```bash
# 1. تثبيت الحزم الخفيفة (Phaser + Vite + TypeScript + Vitest)
npm install

# 2. تشغيل خادم التطوير المحلي (مع إتاحة مختبر Dev تلقائياً)
npm run dev

# 3. تشغيل جميع اختبارات الوحدة الآلية
npm test

# 4. فحص سلامة أنواع TypeScript
npm run typecheck

# 5. بناء نسخة الإنتاج المحسّنة داخل مجلد dist/
npm run build

# 6. معاينة نسخة الإنتاج محلياً قبل النشر
npm run preview

# 7. مزامنة أصول الويب مع مشروع Android (Capacitor)
npm run cap:sync

# 8. تجهيز حزمة التحديث الهوائي (dist-ota/ota/ + dist/ota/)
npm run ota:pack
```

---

## الإطلاق على GitHub Pages وبناء Android APK والتحديث الهوائي (OTA)

المشروع مجهّز بالكامل بمسارَي **GitHub Actions** مجانيين:
- **`.github/workflows/deploy-web-and-ota.yml`:** ينشر اللعبة تلقائياً على **GitHub Pages** مع ملفات الـ OTA (`/ota/latest.json` و`/ota/bundle-<version>.zip` بـ `SHA-256`).
- **`.github/workflows/build-android-apk.yml`:** يبني ملف **`kingdom-of-light.apk`** في السحابة باستخدام **JDK 21** و**Capacitor** (نسخة `Debug` فوراً، أو `Release` موقّعة عند إضافة أسرار التوقيع).

اقرأ الدليل التفصيلي خطوة بخطوة في **[docs/RELEASE_AND_OTA_GUIDE.md](docs/RELEASE_AND_OTA_GUIDE.md)**.

---

## تفعيل مختبر الاختبار (`?dev=1`) | Activating Dev Lab

- في وضع التطوير (`npm run dev`): يظهر قسم **مختبر التطوير (`Dev`)** تلقائياً داخل نافذة الإعدادات (`⚙`).
- في نسخة الإنتاج (`npm run build` / `npm run preview` أو بعد النشر): يُحجب مختبر التطوير تلقائياً عن اللاعبين العاديين (وتبقى إعدادات اللغة والصوت وتقليل الحركة وزر إعادة تعيين الحفظ متاحة).
- لفتحه عند الحاجة للاختبار على نسخة الإنتاج، أضف `?dev=1` إلى نهاية الرابط، مثلاً:
  ```text
  http://127.0.0.1:4173/?dev=1
  ```

---

## إضافة أصول خارجية اختيارية مستقبلاً | Optional External Assets

تعمل اللعبة حالياً بالكامل عبر [ProceduralAssets.ts](src/renderer/ProceduralAssets.ts) و[ProceduralAudio.ts](src/audio/ProceduralAudio.ts). عند رغبتك في استبدال الخامات أو الموسيقى بملفات مخصصة لاحقاً دون كسر اللعبة، ضعها في المسارات التالية داخل مجلد `public/`:

```text
public/
└── assets/
    ├── sprites/      # رموز رونية 32×32 وبورتريهات الأميرة 64×64 بصيغة PNG
    ├── backgrounds/  # خلفيات العوالم الأربعة 360×640 بصيغة PNG/WebP
    └── audio/        # مقاطع صندوق الموسيقى والمؤثرات بصيغة OGG/MP3
```

---

## خيارات النشر المستقبلية (موثّقة للتشغيل عند قرارك) | Future Publishing Options

مضبوطة مسبقاً على `base: './'` في [vite.config.ts](vite.config.ts) لتعمل على جميع منصات الاستضافة دون تعديل المسارات:

1. **itch.io (الأسرع لألعاب الويب):**
   - نفّذ `npm run build`، ثم اضغط **محتويات مجلد `dist/`** (بحيث يكون `index.html` في جذر ملف الـ ZIP) وارفعه كمشروع HTML5 بأبعاد `360×640` أو متجاوب.
2. **GitHub Pages:**
   - انشر محتوى `dist/` على فرع `gh-pages` أو عبر GitHub Actions (`actions/deploy-pages`).
3. **Spacefast / Cloudflare Pages / Netlify / Vercel:**
   - أمر البناء: `npm run build` — مجلد الإخراج: `dist`.
4. **تطبيق هاتف (Android / iOS) عبر Capacitor:**
   - ثبّت `@capacitor/core` و`@capacitor/cli`، واضبط `webDir: "dist"` في `capacitor.config.json`، ثم شغّل `npm run build` و`npx cap sync` لبناء حزمة APK/IPA.
