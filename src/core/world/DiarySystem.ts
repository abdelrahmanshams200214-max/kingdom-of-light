import type {
  ConditionNode,
  GameSaveData,
  LocalizedText
} from '../../types/gameTypes';
import { evaluateCondition, type ConditionEvalContext } from './ConditionEvaluator';
import { LEVEL_ID_ALIASES } from './DecisionLedger';

export interface DiaryRevisionSpec {
  id: string;
  /** Minimum chapter required before this revision can ever appear (prevents Chapter 1 spoilers). */
  minChapter: 1 | 2 | 3 | 4;
  condition: ConditionNode;
  datedLabel: LocalizedText;
  revisedThinks: LocalizedText;
  revisedFeels?: LocalizedText;
}

export interface DiaryEntryDefinition {
  id: string;
  chapter: 1 | 2 | 3 | 4;
  title: LocalizedText;
  /** Optional condition within its chapter (e.g. after w1_l3 shatter). */
  unlockCondition?: ConditionNode;
  saw: LocalizedText;
  thinks: LocalizedText;
  feels: LocalizedText;
  revisions: readonly DiaryRevisionSpec[];
}

export interface ResolvedDiaryRevision {
  id: string;
  datedLabel: LocalizedText;
  revisedThinks: LocalizedText;
  revisedFeels?: LocalizedText;
}

export interface ResolvedDiaryEntry {
  id: string;
  chapter: 1 | 2 | 3 | 4;
  title: LocalizedText;
  /** Layer 1: What Layla saw. */
  saw: LocalizedText;
  /** Layer 2: Original thought (kept struck-through when revisions exist). */
  originalThinks: LocalizedText;
  /** Layer 2 (current): Latest revised thought or original thought if unrevised. */
  currentThinks: LocalizedText;
  /** Layer 3: What Layla feels (latest revised feeling or original feeling). */
  feels: LocalizedText;
  /** True when at least one later realization revised the earlier margin note. */
  hasRevision: boolean;
  /** Ordered dated margin updates shown alongside the struck-through original note. */
  revisions: ResolvedDiaryRevision[];
}

/**
 * Princess Layla's 3-Layer Personal Diary (`saw` / `thinks` / `feels`) with preserved struck-through
 * margin revisions whenever new clues arrive.
 *
 * CRITICAL SPOILER RULE:
 * Chapter 1 entries (`chapter: 1`) MUST NEVER mention Queen Arwa, Solaris, Astral,
 * or any forbidden Chapter 1 spoiler term in either Arabic or English.
 * Entries from Chapters 2–4 are NEVER emitted (not even as locked titles) while the player is in Chapter 1.
 */
const DIARY_ENTRIES: readonly DiaryEntryDefinition[] = [
  {
    id: 'diary_w1_garden',
    chapter: 1,
    title: {
      ar: 'صفحة الحديقة والنافورة',
      en: 'Garden & Fountain Page'
    },
    saw: {
      ar: 'ورقةٌ صغيرةٌ في النافورةِ لم تَدُر مع الماء، وابتسامةُ الحارسة مَيس الدافئة، ونقشٌ انطفأ على حافةِ المذبحِ لنصفِ ثانية.',
      en: 'A small leaf in the fountain refused to spin with the water, Warden Mays smiled warmly, and a glyph on the altar rim dimmed for half a heartbeat.'
    },
    thinks: {
      ar: 'أظنُّ أن الجميعَ في القصرِ يعتنون بهذه الحديقة كي لا أشعرَ بالحزنِ أبداً.',
      en: 'I think everyone in the palace tends this garden so I will never feel sad.'
    },
    feels: {
      ar: 'دفءٌ لطيفٌ وفضولٌ صغير... مع رجفةٍ خفيفةٍ لا أعرفُ لها اسماً.',
      en: 'Gentle warmth and quiet curiosity... alongside a faint shiver I cannot name.'
    },
    revisions: [
      {
        id: 'rev_w1_truth_requested',
        minChapter: 1,
        condition: { type: 'FACT_PRESENT', factId: 'w1_truth_requested' },
        datedLabel: {
          ar: 'هامش لاحق — بعد كلام كِنان',
          en: 'Later note — after Kinan spoke'
        },
        revisedThinks: {
          ar: 'طلبتُ أن أعرفَ الحقيقة؛ حتى الحرّاسُ المبتسمون يُخفون وراء البوابةِ ورقةً مختومةً لا يُسمَح لي برؤيتها.',
          en: 'I asked to know the truth; even the smiling guards conceal a sealed paper behind the gate that I am not meant to see.'
        },
        revisedFeels: {
          ar: 'لم أعُد مطمئنّةً لهدوءِ الحديقة، لكني لم أعُد أخشى السؤال.',
          en: 'The garden stillness no longer comforts me, yet I am no longer afraid to ask.'
        }
      },
      {
        id: 'rev_w1_confrontation_delayed',
        minChapter: 1,
        condition: { type: 'FACT_PRESENT', factId: 'w1_confrontation_delayed' },
        datedLabel: {
          ar: 'هامش لاحق — بعد كلام كِنان',
          en: 'Later note — after Kinan spoke'
        },
        revisedThinks: {
          ar: 'لم أسألهم اليوم لأني لم أكنْ مستعدّة... لكنني لم أنسَ ما رأيتُه تحت البلاط.',
          en: 'I did not ask them today because I was not ready... yet I have not forgotten what I saw beneath the stone.'
        },
        revisedFeels: {
          ar: 'أحتفظُ بالصمتِ كمعطفٍ صغيرٍ يحميني حتى أقوى على المواجهة.',
          en: 'I hold onto silence like a small cloak until I am strong enough to face them.'
        }
      }
    ]
  },
  {
    id: 'diary_w1_stone',
    chapter: 1,
    title: {
      ar: 'صفحة الحجر والظّلّ',
      en: 'Page of Stone & Shadow'
    },
    unlockCondition: {
      type: 'any',
      conditions: [
        { type: 'FACT_PRESENT', factId: 'question_box_broken' },
        { type: 'FACT_PRESENT', factId: 'shadow_seen' },
        { type: 'FACT_PRESENT', factId: 'w1_truth_requested' },
        { type: 'FACT_PRESENT', factId: 'w1_confrontation_delayed' }
      ]
    },
    saw: {
      ar: 'تحوّلتِ الفراشةُ الذهبيّةُ رماداً فوق الحجر الداكن، ورأيتُ أقفالاً على نوافذَ لا تطلُّ على شيء، وسمعتُ همساً يصعدُ من تحت البلاط.',
      en: 'The golden butterfly turned to ash above the dark stone, locks sealed windows facing nothing, and a whisper rose from beneath the flagstones.'
    },
    thinks: {
      ar: 'ربّما حبسَ أحدهم لغزاً مخيفاً تحت الرخام عن طريقِ الخطأ.',
      en: 'Perhaps someone trapped a frightening riddle under the marble by accident.'
    },
    feels: {
      ar: 'يضيقُ صدري كلّما مررتُ بالممرّ الشرقيّ، لكنّ الحارسة مَيس بقيتْ بجانبي رغم خوفها.',
      en: 'My chest tightens near the eastern passage, yet Warden Mays stayed beside me even while afraid.'
    },
    revisions: [
      {
        id: 'rev_w1_stone_arwa_verified',
        minChapter: 4,
        condition: { type: 'FACT_PRESENT', factId: 'queen_arwa_sacrifice_verified' },
        datedLabel: {
          ar: 'هامش متأخّر — بعد غرفة المرايا',
          en: 'Late margin — after the Chamber of Mirrors'
        },
        revisedThinks: {
          ar: 'لم يكن خطأً... ذلك الهمسُ تحت البلاط كان صوتَ أمّي الملكة أروى التي دخلتِ الختمَ طوعاً كي لا يُساقَ أطفالُها إليه.',
          en: 'It was no accident... that whisper beneath the stone was my mother, Queen Arwa, who entered the seal willingly so her children would not be taken.'
        },
        revisedFeels: {
          ar: 'حزنٌ صافٍ وامتنانٌ ثقيل؛ لن أدعَ تضحيتَها تتحوّل إلى قفصٍ جديد.',
          en: 'Clear sorrow and heavy gratitude; I will not let her sacrifice harden into another cage.'
        }
      }
    ]
  },
  {
    id: 'diary_w2_archive',
    chapter: 2,
    title: {
      ar: 'صفحة دار السجل والرماد',
      en: 'Archive House & Ash Page'
    },
    saw: {
      ar: 'صفحاتٌ بيضاء ممسوحة في دار السجل، ويدا الأمير نَديم المرتجفتان، والأوراقُ التي خبّأها إياس من النار، ووقفةُ رائد المتوترة أمام مَيس.',
      en: 'Blank bleached pages in the Archive House, Prince Nadim’s trembling hands, the folios Iyas hid from the fire, and Raed’s tense distance from Mays.'
    },
    thinks: {
      ar: 'لعلّ إحراقَ السجلاتِ كان طريقةَ نَديم المرتبكةَ لحفظِ السلام في سولاريس.',
      en: 'Maybe burning the ledgers was Nadim’s clumsy way of keeping peace in Solaris.'
    },
    feels: {
      ar: 'ثقلٌ في قلبي... لماذا تتحوّل أسماءُ الناسِ الحقيقيّين إلى «ملاحظاتٍ مؤقّتة» على ورقِ القصر؟',
      en: 'A heavy ache... why do real people’s names shrink into “temporary notes” on palace parchment?'
    },
    revisions: [
      {
        id: 'rev_w2_archive_public',
        minChapter: 2,
        condition: { type: 'FACT_PRESENT', factId: 'archive_disclosed_publicly' },
        datedLabel: {
          ar: 'هامش لاحق — بعد حفظ الأسماء',
          en: 'Later note — after memorizing the names'
        },
        revisedThinks: {
          ar: 'إخفاءُ الأسماء لا يداوي الجرح؛ حفظتُها كي لا يجرؤ أحدٌ على تسميةِ الجريمة «استثناءً مؤقّتاً» مرّةً أخرى.',
          en: 'Hiding names never heals a wound; I memorized them so no one dares call a crime a “temporary exception” again.'
        },
        revisedFeels: {
          ar: 'خوفٌ ممزوجٌ بالوضوح... الأوراقُ التي أنقذها إياس لم تعد مجرّدَ حبرٍ قديم.',
          en: 'Fear mixed with clarity... the pages Iyas saved are no longer mere old ink.'
        }
      }
    ]
  },
  {
    id: 'diary_w3_astral',
    chapter: 3,
    title: {
      ar: 'صفحة أسوار أسترال',
      en: 'Astral Ramparts Page'
    },
    saw: {
      ar: 'في أسترال تعدُّ أمٌّ شموعَ علاجِ طفلِها بينما تتوهّجُ سولاريس؛ الأمير باسل يتحدّثُ عن البقاءِ بصدقٍ قاسٍ، و«أبناء الرماد» منقسمون على أنفسهم.',
      en: 'In Astral a mother counts candles for her child’s clinic while Solaris glows; Prince Basil speaks of survival with grim candor, and the Children of Ash are split against themselves.'
    },
    thinks: {
      ar: 'ربّما لا بدّ أن تظلمَ مدينةٌ كي تنجو المدينةُ الأخرى من الشتاء.',
      en: 'Perhaps one city truly must grow dark so the other can survive the winter.'
    },
    feels: {
      ar: 'غضبٌ وارتباكٌ صغير... إن كان لا بدّ أن يتألّم أحد، فلماذا لا يبدأ الألمُ من سولاريس أبداً؟',
      en: 'Small, sharp anger... if someone must hurt, why does the hurt never start in Solaris?'
    },
    revisions: [
      {
        id: 'rev_w3_energy_ledger',
        minChapter: 3,
        condition: { type: 'FACT_PRESENT', factId: 'energy_ledger_verified' },
        datedLabel: {
          ar: 'هامش لاحق — بعد توثيق سجل الطاقة',
          en: 'Later note — after verifying the energy ledger'
        },
        revisedThinks: {
          ar: 'أراني سِراج وسلمى الأرقامَ الحقيقيّة: لم يُطلَب رأيُ أسترال قبل تحويل النقصِ إليها، وتقاسمُ العبءِ بشفافيّةٍ ممكنٌ بلا طاقةٍ من العدم.',
          en: 'Siraj and Salma showed me the real ledger: Astral was never asked before taking the shortage, and transparent load-sharing is possible without pretending energy comes from nothing.'
        },
        revisedFeels: {
          ar: 'ارتياحٌ حذرٌ ومسؤوليّةٌ أكبر؛ العدالةُ تعني أن يرى الجميعُ الكلفةَ معاً.',
          en: 'Cautious relief and heavier duty; justice means letting everyone see the real cost together.'
        }
      }
    ]
  },
  {
    id: 'diary_w4_mirrors',
    chapter: 4,
    title: {
      ar: 'صفحة غرفة المرايا',
      en: 'Chamber of Mirrors Page'
    },
    saw: {
      ar: 'مرايا تعكسُ خطيئةَ الملك تَيم التي جدّدها قبل ثلاثين عاماً، وكِنان يرفضُ الصمتَ علناً، ويداً خفيّةً تحرّكُ أحجاري من وراء الزجاج.',
      en: 'Mirrors repeating the sin King Taym renewed thirty years ago, Kinan refusing silence aloud, and an unseen hand moving my stones from beyond the glass.'
    },
    thinks: {
      ar: 'ربّما كان من يحرّكُ يدي طوال الطريقِ يريدُ حمايتي فحسب.',
      en: 'Maybe whoever guided my hand all along only wanted to protect me.'
    },
    feels: {
      ar: 'استيقظتُ أخيراً؛ أنا في الثانية عشرة، لستُ دميةً صامتة، وثمنُ كلِّ حجرٍ أواجهُه بوعيٍ كامل.',
      en: 'Awake at last; I am twelve, not a silent doll, and I will face the cost of every stone with open eyes.'
    },
    revisions: [
      {
        id: 'rev_w4_mother_verified',
        minChapter: 4,
        condition: { type: 'FACT_PRESENT', factId: 'queen_arwa_sacrifice_verified' },
        datedLabel: {
          ar: 'هامش أخير — بعد همس الملكة أروى',
          en: 'Final note — after Queen Arwa’s whisper'
        },
        revisedThinks: {
          ar: 'لم تهربْ أمّي الملكة أروى يوماً؛ دخلتِ الختمَ طوعاً لتمنعَ سَوقَنا إليه، وطلبتْ منّي ألّا أصير نسخةً من قفصِ أبي.',
          en: 'My mother Queen Arwa never fled; she entered the seal willingly so none of us would be taken, and asked me never to become another copy of Father’s cage.'
        },
        revisedFeels: {
          ar: 'سكينةٌ موجعةٌ وصدقٌ لا يتراجع... أعرفُ الآن لمن أرفعُ يدي ولماذا.',
          en: 'Aching calm and steady honesty... I know now why I raise my hand and for whom.'
        }
      }
    ]
  }
];

function extractWorldFromLevelId(levelId: string): number {
  const m = /^w([1-4])_/.exec(levelId);
  return m ? Number(m[1]) : 1;
}

/**
 * Pure 3-layer Princess Diary system (ZERO Phaser/DOM/eval).
 * Enforces strict Chapter 1 spoiler isolation and keeps earlier margin thoughts visible
 * beside dated revisions when later clues arrive.
 */
export class DiarySystem {
  public static getAllDefinitions(): readonly DiaryEntryDefinition[] {
    return DIARY_ENTRIES;
  }

  /**
   * Computes highest chapter reached (`1..4`) strictly from unlocked stages and currentWorldId.
   * Stays `1` throughout Chapter 1 until World 2 (`w2_*`) is unlocked or entered.
   */
  public static getHighestChapterReached(saveData: GameSaveData): 1 | 2 | 3 | 4 {
    let highest = Math.max(1, Math.min(4, Math.floor(saveData.currentWorldId || 1)));
    for (const lvlId of saveData.unlockedLevelIds ?? []) {
      const w = extractWorldFromLevelId(lvlId);
      if (w > highest) highest = w;
    }
    if (saveData.chapterChoicesMade?.w1_choice && highest < 2) highest = 2;
    if (saveData.chapterChoicesMade?.w2_choice && highest < 3) highest = 3;
    if (saveData.chapterChoicesMade?.w3_choice && highest < 4) highest = 4;
    return highest as 1 | 2 | 3 | 4;
  }

  public static buildDiaryEntries(saveData: GameSaveData): ResolvedDiaryEntry[] {
    const highestChapter = DiarySystem.getHighestChapterReached(saveData);
    const ctx: ConditionEvalContext = {
      worldState: saveData.worldState,
      decisionLedger: saveData.decisionLedger,
      chapterChoicesMade: saveData.chapterChoicesMade,
      narrative: saveData.narrative,
      spellLog: saveData.spellLog,
      levelIdAliases: LEVEL_ID_ALIASES
    };

    const resolved: ResolvedDiaryEntry[] = [];

    for (const def of DIARY_ENTRIES) {
      // Strict spoiler guard: NEVER emit entries (or locked titles!) from future chapters
      if (def.chapter > highestChapter) {
        continue;
      }

      // Chapter 1 secondary entry also unlocks if curseTriggered is already active in W1
      if (def.unlockCondition) {
        const unlockedByCondition = evaluateCondition(def.unlockCondition, ctx);
        const unlockedByCurse = def.id === 'diary_w1_stone' && Boolean(saveData.curseTriggered);
        if (!unlockedByCondition && !unlockedByCurse) {
          continue;
        }
      }

      const activeRevisions: ResolvedDiaryRevision[] = [];
      for (const rev of def.revisions) {
        if (rev.minChapter > highestChapter) {
          continue;
        }
        if (evaluateCondition(rev.condition, ctx)) {
          activeRevisions.push({
            id: rev.id,
            datedLabel: rev.datedLabel,
            revisedThinks: rev.revisedThinks,
            ...(rev.revisedFeels ? { revisedFeels: rev.revisedFeels } : {})
          });
        }
      }

      const latestRev = activeRevisions.length > 0 ? activeRevisions[activeRevisions.length - 1] : null;
      const latestFeels =
        [...activeRevisions].reverse().find((r) => Boolean(r.revisedFeels))?.revisedFeels ??
        def.feels;

      resolved.push({
        id: def.id,
        chapter: def.chapter,
        title: def.title,
        saw: def.saw,
        originalThinks: def.thinks,
        currentThinks: latestRev ? latestRev.revisedThinks : def.thinks,
        feels: latestFeels,
        hasRevision: activeRevisions.length > 0,
        revisions: activeRevisions
      });
    }

    return resolved;
  }
}
