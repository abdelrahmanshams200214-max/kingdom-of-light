# V2 / 06 — برومبتات التنفيذ المتدرّجة لنسخة `Kingdom of Light v2.0`

> **قاعدة أمان إلزامية قبل أول أمر:** وسم `v1.0` وإنشاء فرع مستقل حتى تبقى **`v1.0` (`2eff844`)** وتطبيق الأندرويد سليمَين تماماً:
> ```powershell
> git -C "I:\Kingdom of Light" tag -a v1.0-stable 2eff844 -m "Stable v1.0 release"
> git -C "I:\Kingdom of Light" checkout -b v2-redesign
> ```

---

## قيود غير قابلة للكسر (`2eff844 Invariants` — تُختبَر في كل شريحة `V2-A..V2-F`!)
1. **الأمان:** صفر `innerHTML` في `src/`، صفر `eval` أو `new Function`، بقاء `Content-Security-Policy` بلا `'unsafe-eval'`، وبقاء الخطوط المحلية Offline (لا روابط `fonts.googleapis.com`).
2. **الحفظ الموقَّع:** تبقى `kol_save_v2_2` **للقراءة فقط (لا تُمسح!)**؛ أي قراءة من `v2.2` تمر عبر `sanitizeV2SaveData` ثم فحص توقيع `SignedSaveEnvelope` (`64-bit FNV-1a`) قبل الترقية إلى `kol_save_v3_0`.
3. **حارس الزمن:** يبقى `maxSeenWallClockMs` وسقف `48h` سليمَين لـ `lastSessionAt`، بينما `storyTick` معزول تماماً عن `Date.now()` ومحمي بـ `storyTickAdvancedLevelIds`.
4. **نظام الرجوع بالأندرويد:** كل نافذة جديدة (`Companion Picker`, «قاعة الخرائط») تُربط بـ `src/ui/BackButtonHandler.ts` (أو مسار BackButton المعتمد).
5. **بوابة الخروج الإلزامية في كل شريحة:** `npx vitest run` (يشمل **`tests/security_hardening.test.ts`**!) + `npm run typecheck` + `npm run build` + فحص المتصفح على **`360×640`** و**`1280×800`** بصفر أخطاء Console. *(تذكير: على `390×844` يُعرض إطار `9/16` فعلياً بأبعاد `390×693px`.)*

---

## البرومبت `V2-A`: العناصر الستة المحايدة + `AIR` + `Crimson Overload` + ترحيل `SignedSaveEnvelope`

```markdown
أنت مهندس ألعاب رئيسي تعمل داخل `I:\Kingdom of Light` على فرع مستقل `v2-redesign` (لا تلمس فرع `master` أو وسم `v1.0-stable`).
اقرأ: `specs/v2/00_V2_MASTER_DECISIONS_AND_ROADMAP.md`، `specs/v2/02_ELEMENTAL_MAGIC_AND_CRIMSON_COST.md`، `specs/v2/03_DECISIONS_WORLDSTATE_AND_ENDINGS.md`، و`specs/v2/05_V2_CORE_DATA_SCHEMA.json`.

قيود `2eff844` ملزمة: صفر `innerHTML`/`eval`، بقاء CSP والخطوط المحلية، الحفاظ على `kol_save_v2_2` للقراءة فقط، والتحقق من توقيع `SignedSaveEnvelope` بـ `sanitizeV2SaveData` قبل الترحيل، وإبقاء `maxSeenWallClockMs`.

المطلوب في `V2-A` فقط:
1. انسخ `specs/v2/05_V2_CORE_DATA_SCHEMA.json` إلى `src/data/v2_core.json` كمصدر الحقيقة الوحيد لطبقة `v2`، وأضف دالة فحص تطابق تمنع تعارض `insightThreshold (13)` و`overheatPenalty (soul: 0)` مع `balance.ts`.
2. أنشئ `src/magic/ElementSystem.ts` و`src/magic/ElementMatrix.ts` (21 علاقة = 15 زوجاً + 6 ذاتية، مع `princessNote` و`soulAffecting` في 5 وصفات فقط، وسقوف منع الحلقات اللانهائية: `int_water_earth` سقف 2/مرحلة، `int_water_water` حركة إضافية مرة/مرحلة، `int_light_light` `soul:+2` لـ `5-match` مرة/مرحلة فقط، `rewardedSpellKnowledgeKeys` مرة واحدة لكل `ruleId`/مرحلة).
3. عدّل:
   - `src/types/gameTypes.ts` و`src/config/balance.ts`
   - `src/core/SaveSystem.ts` (`kol_save_v3_0` + `sanitizeV2SaveData` للتحقق من توقيع `kol_save_v2_2` قبل الترحيل + `legacySpellLogMigration` صريح `16 → v2` + توسيع `VALID_OUTCOMES` + بقاء `maxSeenWallClockMs`)
   - `src/core/SpellLogSystem.ts` و`src/ui/SpellLogModal.ts` (21 عائلة + `legacy: true` + `crimsonTitle` المخفية حتى `Crimson Overload`)
   - `src/systems/match3/BoardModel.ts` (`involvesCorrupted` + منع إخفاء `corrupted` تحت `sand`/`lock` في `w3_l1..l2`)
   - `src/systems/match3/WeightedSpawner.ts` (`worldElementSchedule` `4→5→6` + `corruptedSpawnWeight` + `goalElementWeightBonus`)
   - `src/systems/match3/MagicSynthesisEngine.ts` (إزالة `if (a === b) return null;` + قراءة `overheatPenalty` من `v2_core.json` + عدم جمع `defaultPenalty` فوق `crimson`)
   - `src/systems/match3/JuiceController.ts` (`betrayingHint` مرتبط بـ `involvesCorrupted` + خطوط مائلة متقطعة + أيقونة عين)
   - `src/renderer/ProceduralAssets.ts` (عنصر `AIR` بلون `#64748B` وقلب `#F8FAFC` وحد `2px #0F172A` وشكل جناح حلزوني سميك، `crimson_overlay` بـ 4 علامات زاوية وشارة `8×8px` وقلب `#FB7185/#FDA4AF` على `depth 17`، وخفض شفافية `obs_sand` إلى `0.62`)
   - `src/scenes/Match3Scene.ts` (تحديث `CELL_SIZE`/الطبقات).
4. الاختبارات:
   - أنشئ `tests/v2_elements.test.ts` (21/21 علاقة، 5 وصفات فقط `soulAffecting`، صفر سكور سالب في `safe`، سقوف الحلقات اللانهائية، ترحيل `SignedSaveEnvelope` السليم + رفض المزوّر، `legacySpellLogMigration` بلا تصادم، وعدم مسح `kol_save_v2_2`).
   - حدّث عمداً اختبارات الطول الثابت المتأثرة: `tests/foundation.test.ts` (`toHaveLength(16)`), `tests/match3.test.ts` (`toBe(16)`), `tests/polish_qa.test.ts` (`toHaveLength(16)`).
5. بوابات الخروج: `npx vitest run` (يشمل `tests/security_hardening.test.ts`) + `npm run typecheck` + `npm run build` + فحص `/browser` على `360×640` و`1280×800`.
6. التزام Git: `git commit -m "feat(v2): neutral 6-element matrix, AIR/crimson contrast, and signed save migration"`.
```

---

## البرومبت `V2-B`: `DecisionLedger` + `WorldState` + `ConditionEvaluator` + `PolicySystem` + `storyTick`

```markdown
أنت تعمل في `I:\Kingdom of Light` على الفرع `v2-redesign` بعد إنجاز `V2-A` (`3cdb5b2`) ومهمة التوازن والإيقاع (`4d9dfbe`). ممنوع لمس فرع `master` أو وسم `v1.0-stable` (`2d9eacf`).
اقرأ: `specs/v2/03_DECISIONS_WORLDSTATE_AND_ENDINGS.md` و`specs/v2/05_V2_CORE_DATA_SCHEMA.json` (وملاحظات `src/data/v2_core.json`).
التزم بقيود `v1.0-stable`: صفر `innerHTML`/`eval`، بقاء CSP والخطوط المحلية، بقاء `kol_save_v2_2` للقراءة فقط، وبقاء `maxSeenWallClockMs`.

المطلوب في `V2-B` فقط (صفر استيراد Phaser/DOM داخل `src/core/world/`):
1. أنشئ داخل `src/core/world/`:
   - `ConditionEvaluator.ts`: يدعم `ALWAYS`, `FACT_PRESENT`, `FACT_ABSENT`, `DECISION_CHOSEN`, `POLICY_STATUS`, `COMPANION_PRESENT`, `SPELL_DISCOVERED`, `EVIDENCE_STATUS`, `EVIDENCE_AT_LEAST` (رتبة موجبة غير خطية: `contested`/`discredited` تُرجع `false` دائماً!)، `STAT_COMPARE`, `COMPARE_COUNTERS`, `all`, `any`, `not`.
     * **فشل مغلق ثلاثي صارم (`true | false | 'invalid'`)** بعمق `maxDepth = 16` وصفر `eval`:
       - `not('invalid') === 'invalid'` دائماً (لا تنقلب إلى `true` أبداً!).
       - أي `'invalid'` داخل `all` أو `any` ينتشر ولا يتحوّل إلى `true` أبداً.
       - بوابة التحويل المنطقي النهائية هي `evalResult === true` فقط.
   - `DecisionLedger.ts`: تسجيل ذرّي بلا محو، ترحيل `chapterChoicesMade → legacyRecord: true` مرة واحدة بمفتاح عدم التكرار `decisionId` وقيم حتمية، وتعطيل عكس `legacyRecord` داخل Dev Lab.
   - `PolicySystem.ts`: تحويل `reviewOffsetStoryTicks`/`sunsetOffsetStoryTicks` إلى قيم مطلقة، جدول `ALLOWED_POLICY_TRANSITIONS` (ممنوع الرجوع من `expired/terminated/breached`)، `stopConditions: ConditionNode[]`، `autoRenew: false`، وإنهاء السياسة المتعارضة في المنطقة نفسها عند تبديل القرار.
   - `ConsequenceScheduler.ts`: `storyTick` منفصل كلياً عن `Date.now()` ومحمي بـ **`storyTickAdvancedLevelIds`**؛ `schedule()` تتجاهل الموجود في `pending`/`completed`؛ ترتيب حتمي `dueStoryTick ASC, priority DESC, id ASC`؛ سقف `maxCascadeDepth = 4`.
   - `WorldStateSystem.ts`: دالة تطبيق قرار ذرّية (`validateAll -> safeClone -> apply -> commit` مع rollback عند فشل الحفظ) باستخدام `safeClone` المتوافق مع Android WebView القديم (`typeof structuredClone === 'function' ? structuredClone(s) : JSON.parse(JSON.stringify(s))`) + `levelIdAliases: { w3_choice: 'w3_temporary_decree' }` + `buildEpilogueVariants()` للمحاور الـ 4.
2. عدّل:
   - `src/core/StorySystem.ts` و`src/core/SaveSystem.ts` (تطهير `storyTick` بلا لمس `nowMs`، وتأكيد أن `SaveSystem.reset()` يكتب `kol_save_v3_0` فارغاً وموقّعاً حتى لا يعيد `load()` استيراد `kol_save_v2_2` القديمة بعد التصفير!).
   - `src/data/levels.json`: تعديل `w1_choice` لإزالة `mercyChoices` و`leaveChoices` (الإبقاء على `knowledge: 6` و`sanity: 5` فقط) + توحيد `overheatConfig.soulDelta` إلى `0` لمطابقة `src/data/v2_core.json`.
   - `src/ui/StoryChoiceOverlay.ts` (تحضير `levelIdAliases` لـ `w3_choice`).
   - نفّذ قاعدة النهايات المصلّحة: `death_silent` ← `rosy_delusion (sanity <= 15 || knowledge < 58 at ending gate)` ← `sovereign_redress (knowledge >= 75 && sanity >= 40 && mercyChoices > leaveChoices && choice_throne_justice)` ← `free_departure`.
3. الاختبارات:
   - أنشئ `tests/v2_world_state.test.ts`:
     * كل عقد `ConditionEvaluator` بما فيها `discredited`/`contested`، و`not('invalid') === 'invalid'`، وانتشار `'invalid'` في `all`/`any`، و`maxDepth`.
     * ذريّة التطبيق و`rollback`، عدم تكرار `schedule()` أو `storyTick`، انتقالات `PolicyStatus`.
     * **`SaveSystem.reset()` مع وجود `kol_save_v2_2`:** التحقق أن `load()` بعد التصفير يُرجع حفظ `v3.0` فارغاً ولا يعيد استيراد `chapterChoicesMade` القديمة كـ `legacyRecord: true`.
     * **محاكاة الـ 32 مساراً** (`insight=0` و`insight=15`) مع تأكيد `reachable >= 1` لكل نهاية من النهايات الـ 3 للناجين + اختبار وصول صريح لـ `ending_death_silent` (تأكيد 4/4 نهايات بلا نهاية ميتة، و`0` تتويج لـ `choice_free_departure`).
   - حدّث عمداً التأكيدات المتأثرة في `tests/chapter1_story.test.ts` و`tests/campaign_endings.test.ts`.
4. بوابات الخروج: `npx vitest run` (يشمل **`tests/security_hardening.test.ts`**) + `npm run typecheck` + `npm run build` + `/browser` على **`360×640`** و**`1280×800`** (مع التحقق **بدون `?dev=1`** أيضاً للتأكد من عدم ظهور أدوات Dev Lab في وضع الإنتاج) بصفر أخطاء Console.
5. التزام Git: `git commit -m "feat(v2): world state, non-linear evidence evaluator, atomic ledger, and storyTick"`.
```

---

## البرومبت `V2-C`: إعادة إخراج الفصل الأول («الحديقة التي لا تذبل» + الحارسة مَيس + حظر الحرق المبكر)

```markdown
أنت تعمل في `I:\Kingdom of Light` على الفرع `v2-redesign` بعد إنجاز `V2-B` (`34ee603`). ممنوع لمس فرع `master` أو وسم `v1.0-stable` (`2d9eacf`).
اقرأ: `specs/v2/01_UNIFIED_WORLD_AND_CHARACTERS.md` و`specs/v2/04_CHAPTER1_REWRITE_AND_W3_VERTICAL_SLICE.md` و`specs/v2/05_V2_CORE_DATA_SCHEMA.json`.
التزم بقيود `v1.0-stable`: صفر `innerHTML`/`eval`، بقاء `CSP` والخطوط المحلية، بقاء `kol_save_v2_2` للقراءة فقط، وبقاء `src/core/BackButtonHandler.ts` و`maxSeenWallClockMs`.

المطلوب في `V2-C` فقط:
1. عدّل (عند الحاجة): `src/data/levels.json`، `src/scenes/Match3Scene.ts`، `src/minigames/ProtectDrawScene.ts`، `src/audio/ProceduralAudio.ts`، `src/ui/StoryOverlay.ts`، `src/ui/StoryChoiceOverlay.ts`، و`src/scenes/WorldMapScene.ts` (لربط `DecisionLedger` و`storyTick` عند إتمام المحطة):
   - تثبيت الأسماء والتشكيل الموحد (`ليلى`, `تَيم`, `أروى`, `باسل`, `نَديم`, `كِنان`, `مَيس`, `سِراج`, `سولاريس`, `أسترال`) — مع **منع ذكر `أروى` في الفصل الأول تماماً**.
   - الحفاظ على `4` عناصر في `w1_l1..l3, l5` و`5` (`+SHADOW`) في `w1_l4` (ممنوع `AIR` في الفصل 1!)، مع الحفاظ على `movesLimit` و`knowledgeReward = 44` و`break_question_box = 3` بلا تغيير.
   - **إعادة إخراج جميع حوارات الفصل الأول (`w1_intro_garden`, `w1_brother3_gate`, `w1_question_box_appear`, `w1_curse_explosion`, `w1_after_curse_board`, `w1_brother3_panic`, وحوار/خيارات `w1_choice`، ومشهد `w1_mg1` داخل `ProtectDrawScene.ts`):**
     * `w1_l1`: دفء الحديقة والورقة التي لا تدور في النافورة مع **الحارسة مَيس**؛ وفي النهاية ينطفئ رمز على حافة المذبح لنصف ثانية.
     * `w1_l2`: ظهور الفراشة الذهبية + جملة مَيس (*«ليس كل من يحرس باباً يعرف ما وراءه»*) + انعكاس الفراشة الصامت خلف الختم في الماء.
     * `w1_l3`: **تصاعد هادئ غير صاخب** (تخفيف أي قفزة صوتية مفاجئة في `ProceduralAudio.ts` / `Match3Scene.ts`!) عند الضربات الثلاث لصندوق `?`؛ اسم المتكلم الوحيد **`"همسٌ من تحت البلاط"` / `"Whisper Beneath the Stone"`**؛ ونص الضربة الثالثة حرفياً:
       - `ar`: *«أخيراً... التفتتْ عينٌ واحدة. لا تصدّقي ما يلمعُ فوق الحجر... تفقّدي إلى أين ينحدر.»*
       - `en`: *"At last... one eye has looked down. Do not trust what gleams above the stone... trace where it sinks."*
     * `w1_l4`: دخول `SHADOW` (**الظّلّ** المحايد) + اكتشاف أن الأقفال وُضعت على نوافذ لا تطل على شيء.
     * `w1_l5`: **`breather_reward` — هدوء موحش قبل العاصفة** (لا انفجار صاخب!).
     * `w1_mg1`: حماية فانوس الروح مع مساندة **الحارسة مَيس** داخل `ProtectDrawScene.ts` واعترافها بأن الحراس يخافون أيضاً.
     * `w1_choice`: لقاء **الأمير كِنان** الخائف والحنون (`«لا.»` + `«ابدئي بالسؤال: إلى أين يذهب الضوء؟ لا من أين يأتي...»` + `«قبل أن يُخبِرَكِ أحدٌ بما رأيتِه»`)؛ وخيار **`w1_hide_eyes`**: *«سأنتظر... لستُ مستعدةً للمواجهة الآن.»* / *"I will wait... I am not ready to face this yet."* مع خاتمة *«لم أسألهم اليوم... لكنني لم أنسَ ما رأيت.»*، وخاتمة `w1_demand_truth` بلقطة الحارس والورقة المختومة (وبقاء `w1_choice` بلا `mercyChoices`/`leaveChoices`!).
   - **ربط `DecisionLedger` و`WorldState`:** ضمان تسجيل قرار `w1_choice` في `DecisionLedger` مع ضبط الحقيقة (`w1_truth_requested` أو `w1_confrontation_delayed`) وتقدّم `storyTick` مرة واحدة لكل محطة فريدة.
2. **اختبار آلي إلزامي داخل `tests/chapter1_story.test.ts` (أو `tests/v2_chapter1.test.ts`):**
   - **تنظيف التشكيل والتطويل أولاً** (`text.replace(/[\u064B-\u065F\u0670\u0640]/g, '')`) قبل فحص **جميع نصوص وحوارات وخيارات الفصل الأول (`ar` و`en`)** ضد الكلمات المحظورة مع السوابق الشائعة (دون الاصطدام بـ `الأميرة`!):
     * `ar`: `/(^|[^\p{L}])(?:(?:[وفبلك])?(?:ابنتي|أروى|أمي|والدتي)|(?:[وفبلك])?الأم|الزائف)(?=$|[^\p{L}])/u`
     * `en`: `/\b(daughter|arwa|mother|mom|false light)\b/i`
   - يتحقق من أن اسم المتكلم في `w1_curse_explosion` هو `همسٌ من تحت البلاط` / `Whisper Beneath the Stone`، ومن خلوّ `w1_l1..w1_l5` من `AIR`، ومن بقاء `w1_l5` بدور `breather_reward`.
   - **يتحقق آلياً من ربط `DecisionLedger` و`storyTick`:** تسجيل قرار `w1_choice` في `DecisionLedger`، وضبط `w1_truth_requested` أو `w1_confrontation_delayed` في `WorldState.facts`، وعدم مضاعفة `storyTick` عند إعادة إتمام محطة مكتملة مسبقاً.
3. بوابات الخروج: `npx vitest run` (يشمل **`tests/security_hardening.test.ts`**) + `npm run typecheck` + `npm run build` + `node scripts/spell_balance_sim.mjs` + `/browser` على **`360×640`** و**`1280×800`** (مع الفحص **بدون `?dev=1`** أيضاً) بصفر أخطاء Console.
4. التزام Git: `git commit -m "feat(v2): chapter 1 rewrite with Warden Mays, quiet horror, and spoiler guard"`.
```

---

## البرومبت `V2-D`: الشريحة الرأسية للفصل الثالث («مدينة أسترال» + هالة + سلمى وسِراج + `w3_choice` / `w3_mg1`)

```markdown
أنت تعمل في `I:\Kingdom of Light` على الفرع `v2-redesign` بعد إنجاز `V2-C` (`7856f8f`). ممنوع لمس فرع `master` أو وسم `v1.0-stable` (`2d9eacf`).
اقرأ: `specs/v2/01_UNIFIED_WORLD_AND_CHARACTERS.md`، `specs/v2/04_CHAPTER1_REWRITE_AND_W3_VERTICAL_SLICE.md`، و`specs/v2/05_V2_CORE_DATA_SCHEMA.json` (`src/data/v2_core.json`).
التزم بقيود `v1.0-stable`: صفر `innerHTML`/`eval`، بقاء `CSP` والخطوط المحلية، بقاء `kol_save_v2_2` للقراءة فقط، وبقاء `maxSeenWallClockMs` و`src/core/BackButtonHandler.ts`.

المطلوب في `V2-D` فقط:
1. أنشئ `src/core/world/CompanionSystem.ts` (صفر استيراد Phaser/DOM):
   - مرافِقان نشطان فقط في هذه الشريحة: **سلمى (`salma`: `WATER + LIGHT`)** و**سِراج (`siraj`: `EARTH + AIR`)**، مع حفظ المرافقين النشطين في حالة العالم/الحفظ (مع تطهير آمن في `SaveSystem.ts` و`safeClone`).
   - توافق **`REPAIRING_CURRENT`** (يُتاح عند `FACT_PRESENT: energy_ledger_verified` واصطحاب `salma + siraj` معاً؛ يعرض من سيتأثر بالانقطاع ولا يخلق طاقة من العدم).
2. ضبط إتمام **`w3_l2`** داخل `src/scenes/Match3Scene.ts` / `WorldStateSystem.ts` ليضبط الحقيقة **`energy_ledger_verified = true`** (مرة واحدة وبشكل دائم في `WorldState.facts`).
3. ترقية **`src/minigames/math/chainGeometry.ts`** و**`src/minigames/TangledChainsScene.ts`** و`src/data/levels.json` (`w3_mg1`):
   - إضافة حقل اختياري **`role?: 'clinic' | 'reserve'`** في `ChainEdge` (مع وسم سلسلة `c1` بـ `role: 'clinic'` ورمز `+` ولون أخضر سماوي `#14B8A6` مميّز لعمى الألوان).
   - **بلا اختراع آلية «قطع» غير موجودة وبلا حلقة تكرار مع `w3_choice`:** عند إتمام `w3_mg1` بلا تقاطع لسلسلة العيادة وخلال `initialMovesTarget` (أو هدف حركات أشد في `soloFallback` عند غياب `salma + siraj`)، تُضبَط الحقيقة **`w3_mg1_clinic_preserved = true`**. **أمّا تجاوز هدف الحركات فلا يمنع الفوز والانتقال الطبيعي إلى `w3_choice` عبر `BaseMiniGameScene.ts` — بل يمنع فقط ضبط `w3_mg1_clinic_preserved = true`**، مع عرض عدّاد واضح **`movesUsed / target`** في شريط الحالة ليعرف اللاعب الشرط مسبقاً.
4. ترقية **`src/ui/StoryChoiceOverlay.ts`** (صفر `innerHTML`):
   - دعم مفاتيح لوحة المفاتيح **`1..N` (`1..4`)** إضافةً إلى الأسهم + `Enter`، **مع تجاهل الاختصارات عند ضغط `Ctrl`/`Alt`/`Meta`، وعدم تنفيذ أي خيار حالته `disabled` عند ضغط `1..4` أو `Enter`** (بل إظهار نبضة/تلميح `lockedReason` بدلاً من ذلك!).
   - دعم حالة **`disabled` + `lockedReason`** (بالعربية الفصحى والإنجليزية) المحسوبة عبر `ConditionEvaluator`، وتمرير عمودي آمن على `360×640` بحيث تبقى كل البطاقات الـ 4 مقروءة وقابلة للنقر (`>= 48px`) دون قصّ أو تداخل.
5. مشهد **قاعة الخرائط** وربط **`w3_choice` ↔ `w3_temporary_decree`** (`src/data/levels.json`, `src/scenes/WorldMapScene.ts`, `src/ui/StoryOverlay.ts`):
   - حوار «قاعة الخرائط» قبل `w3_choice`: مشاركة **الملك تَيم + الأمير باسل (خطاب الواقعية الإمبراطورية: القتل والسبي وهدم البيوت تحت شعار الضرورة!) + الأمير نَديم + الأمير كِنان + هالة (صوت أسترال: «ومن سيختار من يتحمّل النقص...؟») + الأميرة ليلى (بصوت طفلة في الـ 12: «فلماذا لا يبدأ الألم من هنا؟»)**.
   - ترقية خيارات **`w3_choice`** إلى الخيارات الـ **4 المتوازنة** من `src/data/v2_core.json` (`accept_as_is`, `reject_immediately`, `accept_with_safeguards`, `prepare_alternative_first` مع `soloFallback.extraFatigue: 6` عند غياب `salma + siraj`، وتنفيذ `review_regional_energy_policy` عند `+3 storyTick` دون ضبط `temporary_policy_reviewed` مبكراً!).
   - الإبقاء على دعم `legacyRecord` في `DecisionLedger` لحفظ `v1.0` القديم الذي سجّل `w3_heal_guard` / `w3_pass_silently`.
6. **ميزانية `HudOverlay` على `360×640` ومسار `Companion Picker` و`BackButtonHandler`** (`src/ui/HudOverlay.ts`, `index.html`, `src/core/BackButtonHandler.ts`, `src/scenes/Match3Scene.ts`, `src/scenes/WorldMapScene.ts`):
   - **ممنوع إضافة صفّ أفقي ثانٍ فوق أو أسفل اللوحة!** تُدمج شارتا المرافقَين/التوافق داخل `.kol-altar-bar` نفسه (مع شارة مدمجة غير تفاعلية عند اللعب)، ويُختصر زر الإكسير إلى `🧪 ×3` لتحرير عرض أفقي، ويُنقل `.kol-bark-bubble` من `top: 126px` إلى تدفق `relative` أو `bottom: 68px`، ويتراكب مؤشر `lowMana` فوق شريط المانا.
   - **وضوح `Companion Picker` في الوضع العادي (بدون `?dev=1`):** تظهر نافذة اختيار المرافقَين تلقائياً قبل أول دخول لمراحل الفصل 3 من `WorldMapScene` + زر واضح داخل بطاقة الفصل 3 لتعديلهما في أي وقت (حتى لا يقع اللاعب في `soloFallback` بالخطأ).
   - ربط نافذة `Companion Picker` ومشهد «قاعة الخرائط» بـ **`src/core/BackButtonHandler.ts`**، بحيث يعود زر الرجوع في «قاعة الخرائط» بأمان إلى `WorldMapScene` **دون ترك قرار نصف مسجّل**.
7. الاختبارات:
   - أنشئ **`tests/v2_slice_w3.test.ts`**: تحقق من `CompanionSystem` + `REPAIRING_CURRENT`، ضبط `energy_ledger_verified` عند `w3_l2`، جميع الخيارات الـ 4 لـ `w3_temporary_decree` (بما فيها القفل عبر `ConditionEvaluator`، منع تنفيذ الخيار المقفل بمفاتيح `1..4`/`Enter`، `soloFallback` بـ `extraFatigue: 6`، عدم ضبط `temporary_policy_reviewed` مبكراً، وتنفيذ `review_regional_energy_policy` عند `+3 storyTick`، وجدولة العواقب الـ 4 بلا تكرار).
   - حدّث **`tests/minigames.test.ts`** (`role: 'clinic'` و`w3_mg1_clinic_preserved` وتجاوز الهدف بلا منع الفوز)، وراجع/حدّث عند الحاجة أي تأكيد قديم في **`tests/campaign_endings.test.ts`** و**`tests/v2_world_state.test.ts`** تأثّر بترقية `w3_choice` إلى 4 خيارات (مع إبقاء 4/4 نهايات قابلة للوصول!).
8. بوابات الخروج: `npx vitest run` (يشمل **`tests/security_hardening.test.ts`**) + `npm run typecheck` + `npm run build` + `node scripts/spell_balance_sim.mjs` + `/browser` على **`360×640`** و**`1280×800`** (مع الفحص **بدون `?dev=1`** أيضاً) للتأكد من `Companion Picker` و«قاعة الخرائط» و`w3_mg1` و`w3_choice` (`1..4` وتمرير آمن) و`HudOverlay` بصفر تداخل وصفر أخطاء Console.
9. التزام Git: `git commit -m "feat(v2): chapter 3 Astral vertical slice, Hala map hall, and 360x640 HUD fit"`.
```

---

## البرومبت `V2-E`: ترقية الفصلَين 2 و4 + المرافقون الأربعة الباقون + اليوميات ذات الطبقات الـ 3 + `Epilogue Variants`

```markdown
أنت تعمل في `I:\Kingdom of Light` على الفرع `v2-redesign` بعد إنجاز `V2-D` (`14bdd28`). ممنوع لمس فرع `master` أو وسم `v1.0-stable` (`2d9eacf`).
اقرأ: `specs/v2/01_UNIFIED_WORLD_AND_CHARACTERS.md`، `specs/v2/03_DECISIONS_WORLDSTATE_AND_ENDINGS.md`، و`specs/v2/05_V2_CORE_DATA_SCHEMA.json` (`src/data/v2_core.json`).
التزم بقيود `v1.0-stable`: صفر `innerHTML`/`eval`، بقاء `CSP` والخطوط المحلية، بقاء `kol_save_v2_2` للقراءة فقط، بقاء `maxSeenWallClockMs` و`src/core/BackButtonHandler.ts`، وبقاء `safeClone` المتوافق مع Android WebView القديم.

المطلوب في `V2-E` فقط:
1. تحديث **`src/core/world/CompanionSystem.ts`** و`src/core/SaveSystem.ts` و`src/scenes/WorldMapScene.ts`:
   - تفعيل المرافقين الأربعة الباقين (**إياس `iyas`**, **رائد `raed`**, **ليان `layan`**, **هالة `hala`**) بجانب `salma` و`siraj` (الإجمالي 6 مرافقين مع إبقاء الحد الأقصى للمرافقين النشطين معاً = **`2`** حتى لا ينفجر `#hud-altar-bar` على `360×640`!).
   - **منع حرق الفصل 1:** إتاحة المرافقين الجدد محصورة في **الفصول 2–4 فقط** وفق شروط الفتح، و**يبقى الفصل 1 خالياً تماماً من زر أو نافذة `Companion Picker`**.
   - إظهار زر `Companion Picker` في بطاقات **الفصول التي يُتاح فيها مرافقون (2–4، لا الفصل 3 فقط)**، مع بقاء النافذة قابلة للتمرير السلس على `360×640` ومربوطة بـ `BackButtonHandler.ts`.
2. ترقية حوارات الفصول 2 و3 و4 داخل **`src/data/levels.json`** (بفصحى عربية سليمة وإنجليزية متطابقة، **وممنوع لمس حوارات الفصل 1 `w1_*` أو كسر حارس الحرق في `tests/chapter1_story.test.ts`!**):
   - **الفصل 2 (`w2_blood_temptation`, `w2_brother2_encounter`, `w2_mother_record_hint`, `w2_archive_ledger`):**
     * توضيح أصل لفظَي **سولاريس** و**أسترال** (اللسان الإمبراطوري القديم) بجملة واحدة داخل دار السجل.
     * توضيح ماضي **الأمير نَديم** (شارك سابقاً في صياغة الخدعة وإتلاف السجلات ثم تحوّل للإصلاح) وتوتره المشترك مع **إياس** (الذي حفظ خلسةً ما أُمر بإحراقه)، والتوتر بين **رائد** (الحارس السابق) و**الحارسة مَيس**.
     * بدء الكشف التدريجي المتعارض حول اختفاء **الملكة أروى** (دون الحسم الكامل قبل الفصل 4).
   - **الفصل 3 (`w3_brother1_walls`, `w3_brother1_reason`, `w3_wounded_guard`, و`w3_mg1.storyWinLine` — مع إبقاء `w3_map_hall` سليمة!):**
     * إعادة صياغة نبرة **الأمير باسل** ليظهر كضابط نظام صادق وقاسٍ لا طاغية كرتوني، مع الإشارة الصريحة لانقسام **«أبناء الرماد»** (فريق يحمي المدنيين وفريق يقبل بالتضحية بهم).
   - **الفصل 4 (`w4_king_mirrors`, `w4_forest_betrayal_truth`, `w4_mother_final_whisper`, `w4_fourth_wall_final`):**
     * توحيد جسر **الملك تَيم** (ورث شبكة المؤسسين وجدّد خطيئتها قبل 30 عاماً)، وتحوّل **الأمير كِنان** من الخوف إلى الرفض، والحسم الكامل لتضحية **الملكة أروى** الطوعية داخل الختم، ومشهد **غرفة المرايا** وكسر الجدار الرابع (*«هل كنتَ تحميني يا من تحرّك يدي... أم تستعملني لتصل إلى النهاية؟»*).
3. **ضبط منتِجي حقائق محاور الخاتمة الـ 4 داخل `src/core/world/WorldStateSystem.ts` / `DecisionLedger.ts`** (حتى لا تبقى أي خاتمة ميتة!):
   - محور **`policy`**: مضبوط مسبقاً من `V2-D`.
   - محور **`archive`**: اختيار `w2_memorize_names` في `w2_choice` يضبط **`archive_disclosed_publicly = true`** (و`w2_close_ledger` يتركها غائبة ← `epi_archive_sealed`).
   - محور **`brothers`**: اختيار `choice_throne_justice` مع تحقق (`w1_truth_requested` أو `temporary_policy_reviewed` أو `alternative_network_prepared`) يضبط **`brothers_reconciled_council = true`** (وإلا ← `epi_brothers_fractured`).
   - محور **`mother`**: إتمام `w4_l4` / مشاهدة `w4_mother_final_whisper` مع فحص الشرط **`(archive_disclosed_publicly || knowledge >= 65)` *بعد* إضافة `knowledgeReward` الخاص بـ `w4_l4` (وليس قبلها!)** يضبط **`queen_arwa_sacrifice_verified = true`** (وإلا ← `epi_mother_truth_hidden`).
4. **يوميات الأميرة ذات الطبقات الـ 3** (`src/core/world/DiarySystem.ts` النقي + تبويب خفيف داخل `src/ui/SpellLogModal.ts` بصفر `innerHTML`):
   - كل مدخل يحوي: *ما رأته* / *ما تظنّه* / *ما تشعر به* — وعند انكشاف قرائن جديدة (`w1_truth_requested`/`w1_confrontation_delayed`, `archive_disclosed_publicly`, `energy_ledger_verified`, `queen_arwa_sacrifice_verified`) يُضاف التحديث **مع إبقاء الهامش القديم مرئياً (مشطوباً/مؤرّخاً) بجانب الإدراك الجديد**!
   - **منع حرق الفصل 1:** لا يعرض `DiarySystem` أي عناوين مقفلة أو إشارات لـ `أروى` أو `أسترال` أو `سولاريس` أثناء وجود اللاعب في الفصل 1.
   - ربط التبويب بـ `BackButtonHandler.ts`، وبقاء `HudOverlay` على `360×640` بلا أي صف إضافي.
5. **ترقية `src/scenes/EndingScene.ts`:**
   - عرض مخرجات **`buildEpilogueVariants()`** (المحاور الـ 4 فوق النهاية المختارة من النهايات الـ 4 دون إنشاء نهاية خامسة!) داخل حاوية قابلة للتمرير الآمن على `360×640` و`1280×800` باللغتَين RTL/LTR وبصفر `innerHTML`.
   - **التباين اللوني عبر سمات النهايات الـ 4:** ضمان تباين مقروء لبطاقات المحاور الـ 4 في كل سمة — خصوصاً الخلفية الفاتحة لـ **`ending_rosy_delusion`** مقابل الخلفية الداكنة لـ **`ending_death_silent`** (منع ظهور نص فاتح فوق خلفية فاتحة!).
6. الاختبارات:
   - أنشئ **`tests/v2_endings_epilogues.test.ts`**: يتحقق من قابلية وصول جميع الـ **10 `epilogueVariants`** عبر المحاور الـ 4 (بما فيها `epi_policy_halted_shock`)، عدم تعارض أي متغيرَين في المحور نفسه، توقيت ضبط `queen_arwa_sacrifice_verified` **بعد** إضافة `knowledgeReward` لـ `w4_l4` (مثلاً `63 + 2 = 65`)، عمل `DiarySystem` مع بقاء الهوامش القديمة عند المراجعة + **تمرير مخرجات `DiarySystem` في حالة الفصل 1 على حارس الحرق من `chapter1_story.test.ts` وخلوّها من `أروى/أسترال/سولاريس`**، وتفعيل المرافقين الـ 6 في الفصول 2–4 فقط بسقف `2` نشطَين وخلوّ الفصل 1 من `Companion Picker`.
   - تأكد من بقاء `tests/chapter1_story.test.ts` (حارس الحرق!)، `tests/v2_world_state.test.ts` (الـ 32 مساراً و4/4 نهايات)، `tests/v2_slice_w3.test.ts`، و`tests/security_hardening.test.ts` خضراء بالكامل.
7. بوابات الخروج: `npx vitest run` + `npm run typecheck` + `npm run build` + `node scripts/spell_balance_sim.mjs` + `/browser` على **`360×640`** و**`1280×800`** (مع الفحص **بدون `?dev=1`** أيضاً) للتأكد من تبويب اليوميات و`Companion Picker` في الفصول 2–4 (وغيابه في الفصل 1) و`EndingScene` مع تباين `Epilogue Variants` في `rosy_delusion` و`death_silent` بصفر تداخل وصفر أخطاء Console.
8. التزام Git: `git commit -m "feat(v2): chapters 2 & 4 lore continuity, 3-layer diary, and 4-axis epilogues"`.
```

---

## البرومبت `V2-F`: التحصين النهائي، تدقيق الأمان والتوازن، Capacitor Android / OTA، وقرار الدمج

```markdown
أنت تعمل في `I:\Kingdom of Light` على الفرع `v2-redesign` بعد إنجاز `V2-E` (`bcd7ad5`).
**قاعدة أمان صارمة:** ممنوع الدمج في `master` أو حذف وسم `v1.0-stable` (`2d9eacf`) أو الدفع إلى GitHub (`git push`) أو نشر أي حزمة OTA قبل موافقة المالك الصريحة!

المطلوب في `V2-F`:
1. **تشغيل كامل حزمة الاختبارات والتحقق الآلي:**
   - `npm test` (`npx vitest run` — جميع الملفات الـ **13+** بما فيها **`tests/security_hardening.test.ts`**, **`tests/ota_release.test.ts`**, **`tests/polish_qa.test.ts`**, **`tests/chapter1_story.test.ts`**, وجميع اختبارات **`v2_*`**)
   - `npm run typecheck` (`tsc --noEmit`)
   - `npm run build` (`vite build`)
   - `node scripts/spell_balance_sim.mjs` (تأكيد `10/10` فحوص توازن، `min avgMoves >= 8.00`، `max deadlockRate < 1.00%`).
2. **تدقيق التطابق الكامل (`Parity Audit`) بين `src/data/v2_core.json` و`src/data/levels.json`:**
   - صفر تعارض في: `fatiguePerMove (0.62)`، `overheatPenalty (soulDelta: 0)`، `insightThreshold (13)`، `worldElementSchedule (20/20 movesLimit)`، `knowledgeReward (44)`، `break_question_box (3)`، `w1_choice`، `w3_choice`، وخلوّ الفصل 1 (الحوارات + اليوميات + غياب `Companion Picker`) من أي حرق.
   - التحقق من قيود `v1.0-stable`: صفر `innerHTML`/`eval`/`new Function` في `src/`، بقاء `CSP` بلا `'unsafe-eval'`، بقاء الخطوط المحلية Offline، بقاء `kol_save_v2_2` للقراءة فقط، وبقاء `maxSeenWallClockMs` و`safeClone`.
3. **اختبار `/browser` شامل على نسخة الإنتاج (`vite preview`) بالمقاسَين `360×640` و`1280×800` (بدون `?dev=1` ومع `?dev=1`):**
   - **بدون `?dev=1`:** تأكيد `0` عناصر Dev Lab، عمل تبديل `AR RTL ↔ EN LTR`، وغياب `Companion Picker` في الفصل 1.
   - **تباين العناصر والواجهات:** وضوح `AIR (#64748B)` و`crimson_overlay (#FB7185)` والتلميح الخادع على خلفيات W1..W4، `HudOverlay` بلا تداخل على `360×640`، `Companion Picker` بسقف `2`، و`w3_choice` بمفاتيح `1..4`.
   - **اليوميات والنهايات:** تبويب اليوميات الـ 3 طبقات + `EndingScene` مع تباين `Epilogue Variants` في `ending_rosy_delusion` (الخلفية الفاتحة) و`ending_death_silent` (الخلفية الداكنة) — بصفر أخطاء Console وصفر تمرير أفقي.
4. **جاهزية Capacitor Android وOTA محلياً (دون نشر أو حفظ مفاتيح خاصة):**
   - تشغيل **`npm run cap:sync`** والتحقق من سلامة `android/app/src/main/AndroidManifest.xml` (بقاء خصائص الأمان وعدم تلف `BackButtonHandler`).
   - **فحص وتوثيق إعدادات Gradle (`android/variables.gradle` و`android/app/build.gradle`)** لتفادي خطأ `App not installed` على أجهزة أندرويد (مثل سامسونج):
     * توثيق قيم `compileSdkVersion` و`targetSdkVersion` (هل ما زالت `37` أم خُفّضت إلى `35`؟) و`minSdkVersion` و`versionCode` و`versionName`.
     * توثيق حالة `signingConfigs` (هل يوجد إعداد `Release Keystore` عبر متغيرات بيئة خارج Git، أم يعتمد على `Debug Keystore` فقط؟).
   - **التحقق من تطابق `android/app/src/main/assets/public/ota-builtin-hashes.json`** بعد `cap:sync` مع ملفات `dist/` الجديدة تماماً (لضمان عدم بقاء بصمات `v1` القديمة داخل مشروع أندرويد).
   - التحقق من **`tests/ota_release.test.ts`** وجاهزية `scripts/pack-ota.mjs` وتوقيع `Ed25519` محلياً دون رفع الحزمة أو ترك ملفات مؤقتة أو مفاتيح في شجرة Git.
5. **إصلاح أي عطل يُكتشف (إن وُجد) بحفظ التزام نظيف على `v2-redesign` فقط:**
   - إذا أصلحتَ شيئاً: `git commit -m "chore(v2): final QA, parity audit, and Android/OTA readiness"`.
   - إبقاء `git status` نظيفاً (بلا ملفات مؤقتة من `ota:pack` أو `cap:sync`).
6. **تقرير الجاهزية النهائي للمالك:**
   - ملخص الفروقات بين `v1.0-stable` (`2d9eacf`) و`v2-redesign` (`git diff --stat v1.0-stable..HEAD`).
   - **حجم حزمة الإنتاج `dist/`:** إدراج حجم `index-*.js` (العادي و`gzip`) ومقارنته بنسخة `v1.0-stable` (`~309 kB`) لتوثيق أثر `v2.0` على سرعة إقلاع WebView.
   - جدول نتائج كل الاختبارات والـ Monte Carlo و`cap:sync` و`Gradle`/`ota-builtin-hashes.json` ولقطات `360×640` و`1280×800`.
   - أوامر الدمج في `master` أو التراجع الآمن (`git checkout master`) **لينفرد المالك بقرار الدمج وإصدار `v2.0`**.
```
