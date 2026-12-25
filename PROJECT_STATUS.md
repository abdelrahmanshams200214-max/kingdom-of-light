# حالة المشروع — مملكة النور (Kingdom of Light)

> آخر تحديث: اكتمال **المرحلة 7 (جاهزية الإصدار المحلي)** — جميع المراحل 0 إلى 7 مكتملة ومُختبَرة محلياً (دون نشر عام).

---

## 1. سجل المراحل والالتزامات (`Git History`)

| المرحلة | الوصف | رقم الالتزام (`Commit`) | الحالة |
| :--- | :--- | :--- | :--- |
| **المرحلة 0** | نسخ وتوحيد الدستور والمواصفات التسعة وملف البيانات المتوازن `v2.3.0` | `fdfd99b` | مكتملة ✓ |
| **المرحلتان 1 و 2** | تأسيس المشروع (`TypeScript` + `Phaser 3` + `Vite` + `Vitest`)، الأنظمة النقية (`src/core/*`)، الصوت الإجرائي، الخامات، `BootScene` و`TitleScene` | `67748da` | مكتملة ✓ |
| **المرحلة 3** | بوابة النسخة الخشنة: محرك `Match-3` النقي (`BoardModel`, `WeightedSpawner`, `MagicSynthesisEngine`, `JuiceController`)، مذبح الرون المزدوج، سجل التعويذات، وصدمة صندوق `?` | `bb8cd30` | مكتملة ✓ |
| **المرحلة 4** | إغلاق الفصل الأول درامياً: الفراشة الذهبية، تشقق إطار البورتريه، منع تكرار `knowledgeReward`، وقرار الأخ الثالث (`w1_choice`) | `f3d9d3b` | مكتملة ✓ |
| **المرحلة 5** | أحداث النجاة القروسطية الأربع بفيزياء `Matter.js` (`ProtectDrawScene`, `DigPathScene`, `TangledChainsScene`, `MirrorTrapScene`) + وحدة الرياضيات النقية `src/minigames/math/*` | `26c4ef5` | مكتملة ✓ |
| **المرحلة 6** | خريطة العوالم الأربعة (`WorldMapScene`)، تعميم الفصول 2–4 وعقباتها (`ice_1/2`, `lock`, `sand`)، ومشهد النهايات الأربع (`EndingScene`) + وضعَي اللعب الصامت والوردي المستمر | `7518043` | مكتملة ✓ |
| **المرحلة 7** | الصقل النهائي، إخفاء مختبر `Dev` في الإنتاج (`?dev=1`)، فصل حزمة `phaser`، Favicon، تدقيق A11y والفصحى، واختبار الضغط على `vite preview` | *(التزام المرحلة 7 الحالي)* | مكتملة ✓ |

---

## 2. ملخّص الجودة والاختبارات (`Verification Summary`)

- **ملفات الاختبار الآلية (`6` ملفات — `38` اختباراً ناجحاً):**
  1. `tests/foundation.test.ts` (14 اختباراً): تطابق `16/16` بين القواعد والآثار، `SaveSystem`، `PrincessVitalsSystem` (`+24h`, الإكسيرات، المانا)، `StorySystem` (همس الأم والنهايات الأربع)، `SpellLogSystem`.
  2. `tests/match3.test.ts` (9 اختبارات): محاكاة 500 حركة بلا Deadlock، دمج القطع الخاصة الـ 6، القواعد الـ 16 والإفراط الناري، صندوق `?` بـ 3 ضربات، والتلميح القرمزي الخائن.
  3. `tests/chapter1_story.test.ts` (4 اختبارات): الترحيل الآمن للحفظ، منع تكرار مكافأة المعرفة، `w1_choice`، ودرجات تشقق الإطار.
  4. `tests/minigames.test.ts` (4 اختبارات): `chalkGeometry`، `digGrid`، `chainGeometry` (`CCW` 6→0 تقاطعات)، و`mirrorGrid` (`Flood Fill`).
  5. `tests/campaign_endings.test.ts` (4 اختبارات): الـ 28 محطة، توازن `clear_obstacle`، كسر `ice_1/ice_2/lock/sand`، ومحاكاة المسارات الكاملة للنهايات الأربع.
  6. `tests/polish_qa.test.ts` (3 اختبارات): بوابة `isDevLabEnabled`، صفر `console.log`/`debugger` وصفر عامية في `src/`، وحفظ/استرجاع حملة كاملة متقدمة.

---

## 3. هيكلة مجلد `src/`

```text
src/
├── main.ts                        # تهيئة Phaser 3 (360×640 Pixel Art) وحفظ الجلسة عند visibilitychange/blur
├── types/gameTypes.ts             # جميع الأنواع الصارمة وواجهات الحفظ والـ FSM
├── config/
│   ├── balance.ts                 # المصدر الوحيد المطبّع من levels.json + مساعدات المسار الـ 28
│   └── runtimeFlags.ts            # تفعيل/إخفاء مختبر Dev (?dev=1 أو Vite dev)
├── data/levels.json               # البيانات المتوازنة الكاملة (v2.3.0 — 4 عوالم × 7 محطات + 16 قاعدة + 4 نهايات)
├── core/                          # أنظمة نقية 100% (SaveSystem, I18nSystem, PrincessVitalsSystem, StorySystem, SpellLogSystem)
├── systems/match3/                # محرك Match-3 نقي 100% (WeightedSpawner, BoardModel, MagicSynthesisEngine, JuiceController)
├── minigames/                     # القالب المشترك BaseMiniGameScene + المشاهد الأربعة + math/* النقية
├── renderer/ProceduralAssets.ts   # توليد خامات Pixel Art حادة برمجياً
├── audio/ProceduralAudio.ts       # صوت إجرائي كامل عبر Web Audio API
├── scenes/                        # BootScene, TitleScene, WorldMapScene, Match3Scene, EndingScene
└── ui/                            # HudOverlay, StoryOverlay, StoryChoiceOverlay, SpellLogModal
```

---

## 4. مقترحات التحسين المستقبلية (بعد تجربة اللاعبين)

1. **ترقية الأصول الفنية (Pixel Art مخصص):** استبدال الرسوم الإجرائية برسوم Pixel Art مرسومة يدوياً للرموز الستة وبورتريهات الأميرة الثمانية مع خلفيات مخصصة لكل فصل داخل `public/assets/`.
2. **موسيقى ومؤثرات صوتية مخصصة (`.ogg` / `.mp3`):** إضافة مقطوعة صندوق موسيقى أصلية تتبدل طبقاتها ديناميكياً حسب `soul` و`sanity` مع إبقاء الصوت الإجرائي كبديل فوري.
3. **موازنة إحصائية بعد اختبار اللاعبين:** مراجعة حدود الحركات (`movesLimit`) ونسب `bloodSpawnWeight` في العوالم 2–4 بناءً على معدلات إتمام اللاعبين الفعليين.
4. **ترقية عرض الشاشة الكاملة والتعبئة للهواتف:** إضافة دعم PWA (`manifest.webmanifest` + Service Worker للعب دون إنترنت) أو تغليف عبر Capacitor لنشرها على متاجر الهواتف.
