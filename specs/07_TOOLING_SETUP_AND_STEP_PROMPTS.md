# الملف 07: دليل تجهيز الأدوات، أوامر PowerShell/GitHub، وبروتوكول تنفيذ المراحل

> **الهدف من هذا الملف:** توفير خطوات التشغيل العملية الدقيقة للمرحلة القادمة مباشرةً (تجهيز الأدوات وربط GitHub)، تليها أوامر التحقق والحفظ لكل مرحلة من مراحل البناء السبع داخل **Google Antigravity**.

---

## 1. قائمة التحقق من الأدوات قبل بدء الكود (المرحلة 1 القادمة)

> **ملاحظة مهمة:** **لا تحتاج لتثبيت Unity على جهازك** لبناء هذه اللعبة أو تجربتها — المشروع مبني على الويب (`TypeScript + Phaser 3 + Vite`) ويعمل فوراً في المتصفح لسرعة اختبار النسخة الخشنة قبل اتخاذ قرار النشر.

يتم فحص وتجهيز الأدوات التالية عبر PowerShell داخل مجلد المشروع النشط `i:\Kingdom of Light`:

```powershell
# 1. التحقق من تثبيت Node.js و npm و Git
node -v
npm -v
git --version

# (أداة gh متوفرة مسبقاً عبر إضافة GitHub المتصلة في Antigravity عبر مشغّل gh.cmd ولا يلزم تثبيتها يدوياً)
```

### تهيئة حزم المشروع (`Vite + TypeScript + Phaser 3`):

```powershell
# تهيئة package.json وتثبيت TypeScript و Vite ومحرك Phaser 3 (شاملاً Matter.js)
npm init -y
npm install phaser@^3.80.1
npm install -D typescript vite

# نسخ قاعدة البيانات الموزونة إلى مجلد الكود الفعلي
New-Item -ItemType Directory -Force -Path src/data | Out-Null
Copy-Item specs/06_BALANCED_GAME_DATA.json src/data/levels.json -Force
```

### تهيئة نظام الحفظ `Git` محلياً (والرفع لـ `GitHub` عند الرغبة):

```powershell
git init
git add .
git commit -m "docs: add complete 9-file unified architecture and balanced game specs (v2.3.0)"

# (اختياري الآن أو بعد اجتياز بوابة النسخة الخشنة: الرفع عبر إضافة GitHub المتصلة في Antigravity)
# & "$env:USERPROFILE\.gemini\config\plugins\github\skills\github\scripts\gh.cmd" repo create kingdom-of-light --private --source=. --remote=origin --push
```

---

## 2. بروتوكول التنفيذ المتدرج للمراحل (`Milestones 2 -> 7`)

عند الانتقال للتنفيذ الفعلي، يُمنع دمج جميع المراحل دفعة واحدة؛ بل يُنفَّذ كل باب وفق الترتيب المعتمد في `specs/00_MASTER_EXECUTION_PLAN.md`:

| المرحلة | الملفات البرمجية المستهدفة | فحص القبول الإلزامي قبل الانتقال |
| :---: | :--- | :--- |
| **المرحلة 2** | `index.html`, `src/main.ts`, `src/types/gameTypes.ts`, `SaveSystem.ts`, `I18nSystem.ts`, `PrincessVitalsSystem.ts`, `ProceduralAssets.ts`, `ProceduralAudio.ts`, `BootScene.ts`, `TitleScene.ts` | نجاح `npm run build` + فحص `I18n` (`ar` الفصحى / `en`) + فصل `HP` عن `Soul` + توازن `fatigue` (`0.85`/حركة) والإجهاد بين الجلسات والإكسيرات. |
| **المرحلة 3 (بوابة الاختبار السريع)** | `BoardModel.ts`, `WeightedSpawner.ts`, `MagicSynthesisEngine.ts`, `SpellLogSystem.ts`, `JuiceController.ts`, `Match3Scene.ts`, `SpellLogModal.ts` | **النسخة الخشنة السريعة:** نجاح 500 حركة بلا انسداد + قاعدة العدّ 3 + الـ 16 قاعدة متطابقة + سجل التعويذات بلا شرح + كلام الأميرة الحي بالفصحى/الإنجليزية وزر الإكسير. |
| **المرحلة 4** | `StorySystem.ts`, `HudOverlay.ts`, `StoryOverlay.ts` + حدث صندوق `?` ذي الضربات الثلاث + «همس الأم» | لعب الفصل الأول (`الحديقة الوردية`) كاملاً والتحقق من انقلاب الألوان وتدهور مسميات الواجهة وصوت كشط الإبرة. |
| **المرحلة 5** | `BaseMiniGameScene.ts`, `physicsCategories.ts`, `ProtectDrawScene.ts`, `DigPathScene.ts`, `TangledChainsScene.ts`, `MirrorTrapScene.ts` | اختبار كل حدث نجاة بالماوس والتأكد من ثبات `60 FPS` ونظافة الإعادة (`Retry`). |
| **المرحلة 6** | `WorldMapScene.ts`, `EndingScene.ts` + تفعيل العقبات (`ice`, `lock`, `sand`) عبر الفصول 2–4 | التحقق الرياضي والعملي من الوصول للنهايات الأربع، وعمل اللوحة الفارغة بصوت الريح في نهاية الفناء الصامت. |
| **المرحلة 7** | تحسينات الأداء + أي أصول فنية مخصصة في `public/assets/` + البناء النهائي والنشر عبر `Spacefast` أو `GitHub Pages` | `npm run build` نظيف 100% ورابط حي يعمل على الهاتف والحاسوب. |

---

## 3. أوامر الأمان اليومية على Git أثناء التنفيذ

```powershell
# حفظ كل مرحلة ناجحة ومُختبرة
git add .
git commit -m "feat: complete milestone X"

# التراجع الفوري لأقرب نقطة سليمة في حال فشل تجربة برمجية
git checkout -- .
```
