# V2 / 03 — نظام القرارات (`DecisionLedger`)، حالة العالم (`WorldState`)، الحفظ الموقَّع، ومنطق النهايات

> **مبدأ معماري:** صفر `eval`، صفر `Date.now()` للعواقب السياسية، صفر عدّاد «خير/شر»، تطبيق ذرّي للقرارات، وترحيل موثّق لـ `SignedSaveEnvelope`.

---

## 1. الفصل النظيف بين 4 طبقات بيانات

1. **`DecisionLedger` (سجل القرارات الدائم):** يحفظ كل قرار كما اتُّخذ (`decisionId`, `choiceId`, `sequence`, `chapterId`, `storyTick`, `evidenceSnapshot`, `companionsPresent`, `effectsApplied`, `legacyRecord?`). لا يُعدَّل بأثر رجعي.
2. **`WorldState` (الحالة الراهنة للمملكة):** حقول مهيّأة بالكامل في `05_V2_CORE_DATA_SCHEMA.json` (`facts`, `network`, `regions`, `institutions`, `factions`, `royalFamily`, `activePolicies`, `evidence`, `pendingConsequences`, `completedConsequenceIds`, `rewardedSpellKnowledgeKeys`, `storyTickAdvancedLevelIds`).
3. **`TemporaryPolicy` (قيد الضرورة):** أي سياسة مؤقتة تحفظ `purpose`, `affectedRegions`, `startStoryTick`, `reviewStoryTick`, `sunsetStoryTick`, `mitigations`, `alternativePlanId`, `oversightActor`, `stopConditions: ConditionNode[]`, `autoRenew: false`, `status: PolicyStatus`. **يُمنع أي انتقال عكسي من `expired` / `terminated` / `breached` إلى `active` أو `under_review`.** وعند تبديل قرار يمسّ المنطقة نفسها، تُنهى السياسة المتعارضة (`terminated`) ذرّياً.
4. **`ConsequenceScheduler` (العواقب المؤجلة):**
   - يعمل بـ **`storyTick`** (يتقدّم **`+1` مرة واحدة فقط لكل محطة فريدة مكتملة**، محمياً بـ **`storyTickAdvancedLevelIds: string[]`** ضد إعادة لعب `w1_l1` أو `w1_l3` لتجاوز موعد المراجعة!).
   - **`schedule()` محصّن ضد التكرار:** يتجاهل أي `consequenceId` موجود مسبقاً في `pendingConsequences` أو `completedConsequenceIds`.
   - **ترتيب حتمي:** `dueStoryTick ASC, priority DESC, id ASC`، مع سقف **`maxCascadeDepth = 4`** لمنع حلقات الجدولة المتسلسلة، ومعالجة صريحة عند قفز `storyTick` فوق `reviewStoryTick` و`sunsetStoryTick` معاً (تُنفَّذ المراجعة قبل الانتهاء).
   - **الذريّة (`Atomic Commit`):** أي قرار يُطبَّق عبر `validateAll → structuredClone → apply → commit(save)` مع تراجع كامل (`rollback`) عند فشل التحقق أو فشل الحفظ.

---

## 2. عقود `TypeScript` الموحّدة (مع إصلاحات التدقيق الحرجة)

```ts
export type ElementV2 = 'FIRE' | 'WATER' | 'EARTH' | 'AIR' | 'LIGHT' | 'SHADOW';

export type EvidenceStatus =
  | 'rumor'
  | 'single_source'
  | 'corroborated'
  | 'verified'
  | 'contested'
  | 'discredited';

// ⚠️ CRITICAL: EvidenceStatus ليست مرتبة خطياً!
// contested و discredited تُرجِعان false دائماً في EVIDENCE_AT_LEAST!
export const POSITIVE_EVIDENCE_RANK: Partial<Record<EvidenceStatus, number>> = {
  rumor: 1,
  single_source: 2,
  corroborated: 3,
  verified: 4,
};

export type PolicyStatus =
  | 'proposed'
  | 'active'
  | 'under_review'
  | 'amended'
  | 'suspended'
  | 'expired'
  | 'terminated'
  | 'breached';

export const ALLOWED_POLICY_TRANSITIONS: Record<PolicyStatus, readonly PolicyStatus[]> = {
  proposed: ['active', 'terminated'],
  active: ['under_review', 'amended', 'suspended', 'expired', 'terminated', 'breached'],
  under_review: ['active', 'amended', 'suspended', 'expired', 'terminated', 'breached'],
  amended: ['under_review', 'suspended', 'expired', 'terminated', 'breached'],
  suspended: ['under_review', 'terminated', 'expired'],
  expired: [],
  terminated: [],
  breached: [],
};

export type ConditionNode =
  | { type: 'ALWAYS' }
  | { type: 'FACT_PRESENT'; factId: string }
  | { type: 'FACT_ABSENT'; factId: string }
  | { type: 'DECISION_CHOSEN'; decisionId: string; choiceId?: string }
  | { type: 'POLICY_STATUS'; policyId: string; status: PolicyStatus }
  | { type: 'COMPANION_PRESENT'; companionId: string }
  | { type: 'SPELL_DISCOVERED'; ruleId: string }
  | { type: 'EVIDENCE_STATUS'; evidenceId: string; status: EvidenceStatus }
  | { type: 'EVIDENCE_AT_LEAST'; evidenceId: string; status: 'rumor' | 'single_source' | 'corroborated' | 'verified' }
  | { type: 'STAT_COMPARE'; stat: 'knowledge' | 'sanity' | 'soul' | 'deaths' | 'mercyChoices' | 'leaveChoices'; op: 'gte' | 'lte' | 'gt' | 'lt' | 'eq'; value: number }
  | { type: 'COMPARE_COUNTERS'; left: 'mercyChoices' | 'leaveChoices'; op: 'gte' | 'gt' | 'lte' | 'lt' | 'eq'; right: 'mercyChoices' | 'leaveChoices' }
  | { type: 'all'; conditions: ConditionNode[] }
  | { type: 'any'; conditions: ConditionNode[] }
  | { type: 'not'; condition: ConditionNode };
```

> **قواعد `ConditionEvaluator` الأمنية (صفر `eval`):**
> - **فشل مغلق (`Fail-Closed`):** يرجع نتيجة داخلية ثلاثية (`true | false | 'invalid'`)؛ فلو كانت عقدة غير معروفة أو تخطّت العمق **`maxDepth = 16`**، يرجع **`false`** حتى داخل `not(...)` (فلا يحوّل الخطأ إلى `true`!).
> - **صيغة الزمن الموحّدة في السياسات:** تخزّن البيانات (`05`) القيم النسبية **`reviewOffsetStoryTicks`** و**`sunsetOffsetStoryTicks`**؛ وعند التفعيل يحوّلها `PolicySystem` إلى **`reviewStoryTick = currentTick + offset`** و**`sunsetStoryTick = currentTick + offset`**.

---

## 3. ترحيل الحفظ الموقَّع (`SignedSaveEnvelope` — التزام `2eff844`)

`SaveSystem.ts` في `v1.0` يخزّن `kol_save_v2_2` داخل غلاف **`{ v: 1, payload, sig }`** (توقيع `64-bit FNV-1a` مزدوج على `canonicalStringify`). **التحقق من حفظ `v2.2` بمطهّر `v3.0` سيكسر التوقيع ويمسح حفظ اللاعب الشرعي!**

لذا تُلزم الخطوات التالية حرفياً:
1. **`SaveSystem.load()`** يقرأ **`kol_save_v3_0`** أولاً.
2. إذا غاب، يقرأ **`kol_save_v2_2` للقراءة فقط** (*ممنوع مسحه أو تعديله لحفظ إمكانية الرجوع لـ `v1.0`!*).
3. يتحقق من التوقيع باستخدام **`sanitizeV2SaveData(parsed.payload)`** المطابق لمخطط `2.2.0` **قبل** أي ترقية! إذا كان التوقيع مزوّراً ← يرفض الحفظ ولا يرحّل `payload` غير موثّق.
4. إذا صحّ التوقيع، تُنشأ نسخة `v3.0` في الذاكرة ثم تُوقَّع وتحفظ في `kol_save_v3_0`:
   - تبقى `vitals`, `narrative`, `rewardedLevelIds`, `chapterChoicesMade`, `unlockedLevelIds`, `settings`, `curseTriggered`, و**`maxSeenWallClockMs`** *(حارس التلاعب بساعة الجهاز وسقف `48h`!)* كما هي.
   - تُرحَّل `chapterChoicesMade` **مرة واحدة فقط** إلى `decisionLedger` بمفتاح عدم التكرار `decisionId` وقيم حتمية (`sequence` حسب ترتيب الفصول، `storyTick: 0`, `companionsPresent: []`, `evidenceSnapshot: []`, `legacyRecord: true`).
   - يُرحَّل `spellLog` عبر **`legacySpellLogMigration`** الصريح (`16 → v2`) لا بالتحويل الميكانيكي للأحجار.
   - يبدأ `storyTick` بـ `0` معزولاً كلياً عن `Date.now()` و`lastSessionAt` و`onSimulate24h`.
   - يُعطَّل عكس `legacyRecord` داخل Dev Lab مع تنبيه لمنع بقاء `mercyChoices` شبحياً من `w1_choice` القديم.
5. توسيع `VALID_OUTCOMES` داخل `sanitizeSaveData` لتشمل مخرجات `v2` الجديدة (`crimson_overload`, `purify`, `neutral`, إلخ) قبل حساب التوقيع.

---

## 4. جسر معرفات الفصول + إصلاح `w1_choice` و`w3_temporary_decree` والنهايات الأربع

### أ. جسر التوافق مع `WorldMapScene` و`BaseMiniGameScene` و`SpellLogModal`:
- يبقى معرّف المرحلة **`levelId: "w3_choice"`** في الخريطة وموجه نهاية `w3_mg1`!
- يُربط بـ **`decisionId: "w3_temporary_decree"`** عبر جدول alias صريح: `{ "w3_choice": "w3_temporary_decree" }`، فلا ينكسر `completedCount` ولا `SpellLogModal`.

### ب. قاعدة `w1_choice` (قرار طفلة خائفة):
- **`w1_demand_truth`**: `w1_truth_requested = true` + `knowledge +6` (**بلا تعديل في `mercyChoices` أو `leaveChoices`**).
- **`w1_hide_eyes`**: `w1_confrontation_delayed = true` + `sanity +5` (**بلا تعديل في `mercyChoices` أو `leaveChoices`**).

### ج. قاعدة `w3_temporary_decree` المتوازنة (مع كلفة لكل خيار!):
- **`accept_as_is`**: يحمي مرافق سولاريس مقابل استمرار استنزاف أسترال؛ `knowledge +2`, **`leaveChoices: 0`**, **`mercyChoices: 0`**, يجدول **`decree_burden_escalates`**.
- **`reject_immediately`**: يوقف السحب فوراً لكن يهدد خدمات حيوية في سولاريس؛ `knowledge +3`, **`mercyChoices: 0`**, **`leaveChoices: 0`**, يجدول **`solaris_service_disrupted`**.
- **`accept_with_safeguards`**: مشروط بـ `energy_ledger_verified`؛ ينشئ سياسة `regional_energy_transition` (`reviewOffset: +3`, `sunsetOffset: +6`, `autoRenew: false`)؛ `mercyChoices +1, knowledge +5` — **ولا تُضبَط حقيقة `temporary_policy_reviewed` إلا عند تنفيذ عاقبة المراجعة الفعلية، لا لحظة اتخاذ القرار!**
- **`prepare_alternative_first`**: `mercyChoices +1, knowledge +6`؛ **يتطلب اجتياز `w3_mg1` ويجدول `transition_delay_strain`** (ضغط مؤقت على العيادة أثناء البناء)؛ وله **مسار بديل أصعب** عند غياب `salma` أو `siraj` (`energy_ledger_verified` فقط مع تحدٍ أشد).

### د. النهايات الأربع (تم إغلاق فجوة `59 < 60` وتناقض `choice_free_departure`!):
بما أن `knowledgeReward` الإلزامي عبر العوالم 1–4 هو **`44`** (`10+12+10+12`)، والعتبات تُقيَّم **عند بوابة النهاية فقط** (باستثناء `death_silent` و`sanity <= 15`):

1. **`ending_death_silent` (أثناء اللعب أو النهاية):** `soul <= 0 || deaths >= 12` (بعد استنفاد «همس الأم» الوحيد).
2. **`ending_rosy_delusion` (`sanity <= 15` أثناء اللعب، أو `knowledge < 58` عند بوابة النهاية):**
   *(إصلاح فجوة `59 < 60`: حتى أشد مسارات التجاهل/الرحيل مع مكافأة السجل `44 + 15 = 59` لن يسقط خطأً بنقطة واحدة داخل «الوهم الوردي»!)*
3. **`ending_sovereign_redress` (عند بوابة النهاية):** `knowledge >= 75 && sanity >= 40 && mercyChoices > leaveChoices && choiceId('w4_choice') === 'choice_throne_justice'` *(منع تتويج من اختار خلع التاج `choice_free_departure` بنهاية التاج والعدل، وجعل الموازنة تتطلب `>` لا تعادلاً `>=`!)*.
   *(كما يمكن بلوغ `knowledge >= 75` من القرارات + مكافأة السجل `15` حتى دون `energy_ledger_verified`: `44 + 6 + 8 + 3 + 12 + 15 = 88 >= 75`!)*
4. **`ending_free_departure` (`Default Fallback`):** أي ناجٍ لم يطابق 1–3 (يشمل من اختار `choice_free_departure` مع `knowledge >= 58`، ومن تعادل عند التردد).

### هـ. تنويعات الخاتمة (`Epilogue Variants` — 4 محاور موحّدة بين `03` و`05`):
1. **محور المرسوم (`policy`):** `epi_policy_reviewed` / `epi_policy_unreviewed` / `epi_policy_halted_shock` / `epi_alt_network`
2. **محور الأرشيف (`archive`):** `epi_archive_public` / `epi_archive_sealed`
3. **محور الإخوة (`brothers`):** `epi_brothers_aligned` / `epi_brothers_fractured`
4. **محور الملكة أروى (`mother`):** `epi_mother_truth_found` / `epi_mother_truth_hidden`
*(تُعرَض فوق النهاية المختارة في `V2-E` دون إضافة نهاية خامسة!)*
