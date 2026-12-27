import Phaser from 'phaser';
import {
  ELEMENTS,
  findCampaignNode,
  GAME_CENTER_X,
  GAME_HEIGHT,
  GAME_WIDTH,
  getMiniGameSceneKey,
  getNextCampaignNode,
  getWorldConfig,
  LIVE_LINES,
  STORY_DIALOGUES,
  UI_LABELS,
  WORLDS
} from '../config/balance';
import {
  getEffectiveCorruptedSpawnWeight,
  getEffectiveLevelElements,
  getEffectiveMovesLimit,
  normalizeElementId,
  WORLD_SCHEDULE_BY_LEVEL_ID
} from '../magic/ElementSystem';
import { CompanionSystem } from '../core/world/CompanionSystem';
import { DecisionLedger, resolveLevelIdFromDecisionId } from '../core/world/DecisionLedger';
import { getV2DecisionById, WorldStateSystem } from '../core/world/WorldStateSystem';
import {
  CRIMSON_OVERLAY_TEXTURE_KEY,
  ELEMENT_TEXTURE_KEY,
  PORTRAIT_CRACK_TEXTURE_KEY,
  PORTRAIT_TEXTURE_KEY
} from '../renderer/ProceduralAssets';
import {
  BoardModel,
  type GridPos,
  type Piece,
  type QuestionBoxHitRecord,
  type ResolutionStep
} from '../systems/match3/BoardModel';
import {
  computeRemainingMovesBonus,
  JuiceController,
  REMAINING_MOVE_BONUS_SCORE,
  type HintSelection
} from '../systems/match3/JuiceController';
import {
  MagicSynthesisEngine,
  type MagicResolutionResult
} from '../systems/match3/MagicSynthesisEngine';
import { WeightedSpawner } from '../systems/match3/WeightedSpawner';
import type {
  AppState,
  BoardPhase,
  ElementType,
  EndingId,
  EternalMode,
  LevelConfig,
  Match3OverlayMode,
  ObstacleType,
  PortraitKey,
  SpecialType,
  StoryChoiceOption,
  WorldConfig
} from '../types/gameTypes';
import { HudOverlay, type GoalProgressItem } from '../ui/HudOverlay';
import { SpellLogModal } from '../ui/SpellLogModal';
import { StoryChoiceOverlay } from '../ui/StoryChoiceOverlay';
import { StoryOverlay } from '../ui/StoryOverlay';
import { REGISTRY_SERVICES_KEY, type GameRuntimeServices } from './BootScene';

const CELL_SIZE = 38;
const BOARD_ROWS = 8;
const BOARD_COLS = 8;
const BOARD_PX = BOARD_ROWS * CELL_SIZE; // 304
const BOARD_CENTER_X = GAME_CENTER_X; // 180
const BOARD_CENTER_Y = 370;
const BOARD_LEFT = BOARD_CENTER_X - BOARD_PX / 2; // 28
const BOARD_TOP = BOARD_CENTER_Y - BOARD_PX / 2; // 218
const SWIPE_THRESHOLD_PX = 14;

const ROSY_DREAM_WHISPER = {
  ar: 'كل شيء جميل في مملكة النور! لا تنظر خلف الجدار...',
  en: 'Everything is lovely in the Kingdom of Light! Do not look behind the wall...'
};

interface PooledParticle {
  sprite: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  active: boolean;
}

interface PooledFloatText {
  text: Phaser.GameObjects.Text;
  vy: number;
  life: number;
  maxLife: number;
  active: boolean;
}

interface AmbientMote {
  sprite: Phaser.GameObjects.Image;
  speedY: number;
  baseX: number;
  swayAmp: number;
  swayFreq: number;
  phase: number;
}

export interface Match3SceneInitData {
  levelId?: string;
  openW1Choice?: boolean;
  openChoiceLevelId?: string;
  eternalMode?: EternalMode;
}

export class Match3Scene extends Phaser.Scene {
  private services!: GameRuntimeServices;
  private currentWorld!: WorldConfig;
  private currentLevel!: LevelConfig;
  private spawner!: WeightedSpawner;
  private board!: BoardModel;
  private magicEngine!: MagicSynthesisEngine;
  private juice!: JuiceController;

  private appState: AppState = 'PLAYING_MATCH3';
  private boardPhase: BoardPhase = 'IDLE';
  private overlayMode: Match3OverlayMode = 'none';
  private eternalMode: EternalMode = 'none';
  private silentContinueMode = false;

  private movesLeft = 25;
  private score = 0;
  private collectedByElement: Partial<Record<ElementType, number>> = {};
  private clearedObstaclesByType: Partial<Record<ObstacleType, number>> = {};
  private questionBoxHits = 0;

  private selectedCell: GridPos | null = null;
  private dragStartCell: GridPos | null = null;
  private dragStartWorld: { x: number; y: number } | null = null;
  private dragHandled = false;
  private cursorCell: GridPos = { row: 3, col: 3 };
  private keyboardGrabbed = false;

  private hud!: HudOverlay;
  private storyOverlay!: StoryOverlay;
  private storyChoiceOverlay!: StoryChoiceOverlay;
  private spellLogModal!: SpellLogModal;
  private unsubscribeI18n: (() => void) | null = null;

  private magicCircle?: Phaser.GameObjects.Image;
  private boardPanel?: Phaser.GameObjects.Graphics;
  private selectionGfx?: Phaser.GameObjects.Graphics;
  private hintGfx?: Phaser.GameObjects.Graphics;
  private hintTween: Phaser.Tweens.Tween | null = null;
  private activeHint: HintSelection | null = null;
  private colorMatrixFx: Phaser.FX.ColorMatrix | null = null;

  private butterflySprite: Phaser.GameObjects.Image | null = null;
  private butterflyMode: 'none' | 'flutter_top' | 'perched_qbox' | 'frozen' = 'none';
  private butterflyFrameTimerMs = 0;
  private butterflyFrameIndex = 0;
  private butterflyOrigin: { x: number; y: number } = { x: BOARD_CENTER_X, y: BOARD_TOP - 10 };
  private shadowHaloGfx: Phaser.GameObjects.Graphics | null = null;

  private pieceViews = new Map<number, Phaser.GameObjects.Container>();
  private crimsonOverlayViews = new Map<number, Phaser.GameObjects.Image>();
  private obstacleViews = new Map<string, Phaser.GameObjects.Image>();
  private questionBoxSprite: Phaser.GameObjects.Image | null = null;

  private particlePool: PooledParticle[] = [];
  private floatTextPool: PooledFloatText[] = [];
  private ambientMotes: AmbientMote[] = [];
  private petalsFrozen = false;
  private elapsedSec = 0;
  private glitchElapsedSec = 0;
  private nextGlitchIntervalSec = 10;
  private activeTimers: Phaser.Time.TimerEvent[] = [];
  private sceneDisposed = false;
  private openChoiceLevelIdOnCreate: string | null = null;
  private inMapHallOrChoiceGate = false;
  private rosyWhisperMoveCounter = 0;

  constructor() {
    super({ key: 'Match3Scene' });
  }

  public init(data?: Match3SceneInitData): void {
    this.services = this.game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices;
    this.eternalMode = data?.eternalMode ?? 'none';
    this.openChoiceLevelIdOnCreate =
      data?.openChoiceLevelId ?? (data?.openW1Choice ? 'w1_choice' : null);

    const requestedId = data?.levelId ?? this.services.saveData.currentLevelId;
    const resolved = this.resolveCampaignMatch3Level(requestedId);
    this.currentWorld = resolved.world;
    this.currentLevel = resolved.level;

    if (this.eternalMode === 'none') {
      this.services.saveData.currentLevelId = this.currentLevel.id;
      this.services.saveData.currentWorldId = this.currentWorld.worldId;
      if (this.currentWorld.worldId >= 2) {
        this.services.saveData.curseTriggered = true;
      }
      this.services.saveSystem.save(this.services.saveData);
    }
  }

  public create(): void {
    this.sceneDisposed = false;
    this.elapsedSec = 0;
    this.glitchElapsedSec = 0;
    this.nextGlitchIntervalSec = 9 + Math.random() * 3;
    this.petalsFrozen = false;
    this.rosyWhisperMoveCounter = 0;
    this.activeTimers = [];
    this.pieceViews.clear();
    this.obstacleViews.clear();
    this.questionBoxSprite = null;
    this.particlePool = [];
    this.floatTextPool = [];
    this.ambientMotes = [];
    this.silentContinueMode =
      this.eternalMode === 'silent_empty' ||
      (this.eternalMode === 'none' && this.services.story.isPermanentDeath());

    this.appState = 'PLAYING_MATCH3';
    this.boardPhase = 'IDLE';
    this.overlayMode = 'none';

    this.magicEngine = new MagicSynthesisEngine();
    this.juice = new JuiceController();

    this.buildStageVisuals();
    this.initPools();
    this.mountOverlays();
    this.setupInputs();
    this.startLevelState(
      this.currentWorld,
      this.currentLevel,
      !this.openChoiceLevelIdOnCreate && this.eternalMode === 'none'
    );

    if (this.openChoiceLevelIdOnCreate) {
      const chId = this.openChoiceLevelIdOnCreate;
      this.openChoiceLevelIdOnCreate = null;
      this.openChapterChoice(chId);
    } else if (this.eternalMode === 'rosy_dream') {
      this.hud.showBark(ROSY_DREAM_WHISPER, true, 4200);
    }

    this.unsubscribeI18n = this.services.i18n.subscribe(() => {
      this.syncHud();
      this.storyOverlay.refreshLocalization();
      this.storyChoiceOverlay.refreshLocalization();
      this.spellLogModal.refresh();
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.cleanup, this);
  }

  public update(_time: number, delta: number): void {
    if (this.sceneDisposed) return;
    const dt = Math.min(delta / 1000, 0.05);
    const dtMs = dt * 1000;
    this.elapsedSec += dt;

    const reducedMotion = this.services.saveData.settings.reducedMotion;

    // 1. Slowly rotate runic circle behind board
    if (this.magicCircle && !reducedMotion && this.overlayMode !== 'paused') {
      this.magicCircle.rotation += 0.08 * dt;
    }

    // 2. Ambient petals / ash flakes + Golden Butterfly animation (180ms wing flap)
    if (!reducedMotion && !this.petalsFrozen && this.overlayMode !== 'paused') {
      for (const m of this.ambientMotes) {
        m.sprite.y += m.speedY * dt;
        m.sprite.x = m.baseX + Math.sin(this.elapsedSec * m.swayFreq + m.phase) * m.swayAmp;
        if (m.sprite.y > GAME_HEIGHT + 12) {
          m.sprite.y = -10;
          m.baseX = Phaser.Math.Between(16, GAME_WIDTH - 16);
        }
      }
    }

    if (
      this.butterflySprite &&
      this.butterflyMode !== 'none' &&
      this.butterflyMode !== 'frozen' &&
      !reducedMotion &&
      this.overlayMode !== 'paused'
    ) {
      this.butterflyFrameTimerMs += dtMs;
      if (this.butterflyFrameTimerMs >= 180) {
        this.butterflyFrameTimerMs -= 180;
        this.butterflyFrameIndex = this.butterflyFrameIndex === 0 ? 1 : 0;
        this.butterflySprite.setTexture(
          this.butterflyFrameIndex === 0 ? 'butterfly_gold_0' : 'butterfly_gold_1'
        );
      }
      if (this.butterflyMode === 'flutter_top') {
        this.butterflySprite.x = Math.round(BOARD_CENTER_X + Math.sin(this.elapsedSec * 0.9) * 112);
        this.butterflySprite.y = Math.round(this.butterflyOrigin.y + Math.sin(this.elapsedSec * 3.1) * 5);
      } else if (this.butterflyMode === 'perched_qbox') {
        this.butterflySprite.y = Math.round(this.butterflyOrigin.y + Math.sin(this.elapsedSec * 2.6) * 1.5);
      }
    }

    // 3. Pooled particles update
    for (const p of this.particlePool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        p.sprite.setVisible(false);
        continue;
      }
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.vy += 220 * dt;
      p.sprite.setAlpha(1 - p.life / p.maxLife);
    }

    // 4. Pooled floating text update
    for (const ft of this.floatTextPool) {
      if (!ft.active) continue;
      ft.life += dt;
      if (ft.life >= ft.maxLife) {
        ft.active = false;
        ft.text.setVisible(false);
        continue;
      }
      ft.text.y += ft.vy * dt;
      ft.text.setAlpha(1 - ft.life / ft.maxLife);
    }

    // 5. Idle 5000ms smart / betraying crimson hint
    if (this.canAcceptBoardInput()) {
      if (this.juice.tickIdle(dtMs)) {
        this.showIdleHint();
      }
    }

    // 6. Sanity < 30 portrait horizontal micro-glitch every 9-12s
    if (!reducedMotion && this.services.story.getState().sanity < 30 && this.overlayMode === 'none') {
      this.glitchElapsedSec += dt;
      if (this.glitchElapsedSec >= this.nextGlitchIntervalSec) {
        this.glitchElapsedSec = 0;
        this.nextGlitchIntervalSec = 9 + Math.random() * 3;
        this.hud.triggerPortraitGlitch(60);
      }
    }
  }

  public pauseFromVisibility(): void {
    if (this.sceneDisposed) return;
    this.services.saveSystem.touchSessionTimestamp(this.services.saveData, Date.now());
    if (this.overlayMode === 'none') {
      this.setOverlayMode('paused');
    }
  }

  private resolveCampaignMatch3Level(levelId: string): { world: WorldConfig; level: LevelConfig } {
    const node = findCampaignNode(levelId);
    if (node && node.level.type === 'match3') {
      return { world: node.world, level: node.level };
    }
    if (node) {
      const match3InWorld = node.world.levels.find((l) => l.type === 'match3');
      if (match3InWorld) return { world: node.world, level: match3InWorld };
    }
    return { world: WORLDS[0], level: WORLDS[0].levels[0] };
  }

  private hexToInt(hex: string): number {
    return Phaser.Display.Color.HexStringToColor(hex).color;
  }

  private cellToWorld(row: number, col: number): { x: number; y: number } {
    return {
      x: Math.round(BOARD_LEFT + col * CELL_SIZE + CELL_SIZE / 2),
      y: Math.round(BOARD_TOP + row * CELL_SIZE + CELL_SIZE / 2)
    };
  }

  private worldToCell(x: number, y: number): GridPos | null {
    const col = Math.floor((x - BOARD_LEFT) / CELL_SIZE);
    const row = Math.floor((y - BOARD_TOP) / CELL_SIZE);
    if (row < 0 || row >= BOARD_ROWS || col < 0 || col >= BOARD_COLS) return null;
    return { row, col };
  }

  private canAcceptBoardInput(): boolean {
    return (
      !this.sceneDisposed &&
      this.appState === 'PLAYING_MATCH3' &&
      this.overlayMode === 'none' &&
      this.boardPhase === 'IDLE' &&
      !this.storyOverlay.isOpen() &&
      !this.storyChoiceOverlay.isOpen() &&
      !this.spellLogModal.isOpen()
    );
  }

  private buildStageVisuals(): void {
    this.magicCircle = this.add
      .image(BOARD_CENTER_X, BOARD_CENTER_Y, 'magic_circle')
      .setDepth(1)
      .setAlpha(0.32);

    this.boardPanel = this.add.graphics().setDepth(2);
    this.selectionGfx = this.add.graphics().setDepth(25);
    this.hintGfx = this.add.graphics().setDepth(24);

    // Optional WebGL postFX ColorMatrix for Soul desaturation
    if (this.cameras.main.postFX) {
      this.colorMatrixFx = this.cameras.main.postFX.addColorMatrix();
    }

    this.applyAtmosphereTheme();
    this.createAmbientMotes();
  }

  private applyAtmosphereTheme(): void {
    const { saveData, story } = this.services;
    const isSilent = this.eternalMode === 'silent_empty' || (this.eternalMode === 'none' && story.isPermanentDeath());
    const isRosyDream = this.eternalMode === 'rosy_dream';
    const isWorld1Innocent = this.currentWorld.worldId === 1 && !saveData.curseTriggered && !isSilent;

    let bgHex: string;
    let panelFill: number;
    let borderCol: number;
    let tileA: number;
    let tileB: number;
    let circleTint: number;
    let circleAlpha: number;

    if (isSilent) {
      bgHex = '#141414';
      panelFill = 0x1f1f22;
      borderCol = 0x52525b;
      tileA = 0x27272a;
      tileB = 0x1c1c1f;
      circleTint = 0x52525b;
      circleAlpha = 0.16;
    } else if (isRosyDream) {
      bgHex = '#FF9CE3';
      panelFill = 0xffc2f0;
      borderCol = 0xff1493;
      tileA = 0xffd6f4;
      tileB = 0xffb3ea;
      circleTint = 0xff1493;
      circleAlpha = 0.44;
    } else if (isWorld1Innocent) {
      bgHex = this.currentWorld.palette.bg;
      panelFill = this.hexToInt(this.currentWorld.palette.panel);
      borderCol = 0xf472b6;
      tileA = 0xfce7f3;
      tileB = 0xffe4e6;
      circleTint = 0xec4899;
      circleAlpha = 0.3;
    } else {
      const palette =
        this.currentWorld.worldId === 1 ? getWorldConfig(2).palette : this.currentWorld.palette;
      bgHex = palette.bg;
      panelFill = this.hexToInt(palette.panel);
      borderCol = this.hexToInt(palette.accent);
      tileA = this.hexToInt(palette.bg);
      tileB = this.hexToInt(palette.panel);
      circleTint = this.hexToInt(palette.corrupted);
      circleAlpha = 0.4;
    }

    this.cameras.main.setBackgroundColor(bgHex);

    if (this.magicCircle) {
      this.magicCircle.setTint(circleTint);
      this.magicCircle.setAlpha(circleAlpha);
    }

    if (this.boardPanel) {
      this.boardPanel.clear();
      this.boardPanel.fillStyle(panelFill, 0.92);
      this.boardPanel.fillRoundedRect(BOARD_LEFT - 4, BOARD_TOP - 4, BOARD_PX + 8, BOARD_PX + 8, 10);
      this.boardPanel.lineStyle(2, borderCol, 0.78);
      this.boardPanel.strokeRoundedRect(BOARD_LEFT - 4, BOARD_TOP - 4, BOARD_PX + 8, BOARD_PX + 8, 10);

      for (let r = 0; r < BOARD_ROWS; r++) {
        for (let c = 0; c < BOARD_COLS; c++) {
          this.boardPanel.fillStyle((r + c) % 2 === 0 ? tileA : tileB, 0.85);
          this.boardPanel.fillRect(
            BOARD_LEFT + c * CELL_SIZE + 1,
            BOARD_TOP + r * CELL_SIZE + 1,
            CELL_SIZE - 2,
            CELL_SIZE - 2
          );
        }
      }
    }

    this.updateSoulDesaturation();
  }

  private updateSoulDesaturation(): void {
    if (!this.colorMatrixFx) return;
    this.colorMatrixFx.reset();
    if (this.eternalMode === 'rosy_dream') {
      this.colorMatrixFx.saturate(0.35);
      return;
    }
    if (this.eternalMode === 'silent_empty') {
      this.colorMatrixFx.saturate(-1);
      return;
    }
    const soul = this.services.story.getState().soul;
    const offset = this.juice.getSoulSaturationOffset(soul);
    if (offset < -0.01) {
      this.colorMatrixFx.saturate(offset);
    }
  }

  private createAmbientMotes(): void {
    for (const m of this.ambientMotes) m.sprite.destroy();
    this.ambientMotes = [];

    const isRosy = this.eternalMode === 'rosy_dream';
    const isCursed =
      !isRosy &&
      (this.currentWorld.worldId > 1 ||
        this.services.saveData.curseTriggered ||
        this.services.story.isPermanentDeath() ||
        this.eternalMode === 'silent_empty');
    const key = isCursed ? 'ash_flake' : 'petal_pink';
    const count = this.services.saveData.settings.reducedMotion ? 5 : 12;

    for (let i = 0; i < count; i++) {
      const baseX = Phaser.Math.Between(16, GAME_WIDTH - 16);
      const sprite = this.add
        .image(baseX, Phaser.Math.Between(20, GAME_HEIGHT - 20), key)
        .setDepth(0)
        .setAlpha(isCursed ? 0.45 : 0.65);
      this.ambientMotes.push({
        sprite,
        speedY: Phaser.Math.Between(14, 26),
        baseX,
        swayAmp: Phaser.Math.Between(6, 14),
        swayFreq: 0.75 + (i % 4) * 0.22,
        phase: i * 1.1
      });
    }
  }

  private initPools(): void {
    for (let i = 0; i < 48; i++) {
      const sprite = this.add
        .image(0, 0, 'particle_px')
        .setDepth(35)
        .setVisible(false);
      this.particlePool.push({ sprite, vx: 0, vy: 0, life: 0, maxLife: 0.4, active: false });
    }

    for (let i = 0; i < 14; i++) {
      const text = this.add
        .text(0, 0, '', {
          fontFamily: 'Cairo, sans-serif',
          fontSize: '14px',
          fontStyle: 'bold',
          color: '#fef08a',
          stroke: '#09090b',
          strokeThickness: 3
        })
        .setOrigin(0.5)
        .setDepth(36)
        .setVisible(false);
      this.floatTextPool.push({ text, vy: -36, life: 0, maxLife: 0.9, active: false });
    }
  }

  private spawnBurstParticles(x: number, y: number, colorHex: string, count = 6): void {
    if (this.services.saveData.settings.reducedMotion) return;
    const tint = Phaser.Display.Color.HexStringToColor(colorHex).color;
    const limit = Math.min(count, 12);
    let spawned = 0;

    for (const p of this.particlePool) {
      if (p.active) continue;
      const angle = Math.random() * Math.PI * 2;
      const speed = 35 + Math.random() * 95;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.28 + Math.random() * 0.22;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 35;
      p.sprite.setPosition(x, y).setTint(tint).setAlpha(1).setVisible(true);
      spawned += 1;
      if (spawned >= limit) break;
    }
  }

  private spawnFloatingText(x: number, y: number, label: string, color = '#fef08a'): void {
    for (const ft of this.floatTextPool) {
      if (ft.active) continue;
      ft.active = true;
      ft.life = 0;
      ft.maxLife = 0.95;
      ft.vy = -34;
      ft.text
        .setPosition(Math.round(x), Math.round(y))
        .setText(label)
        .setColor(color)
        .setAlpha(1)
        .setVisible(true);
      return;
    }
  }

  private extractTextureDataUrl(key: string): string {
    try {
      const tex = this.textures.get(key);
      const src = tex.getSourceImage() as HTMLCanvasElement | HTMLImageElement | undefined;
      if (src && typeof (src as HTMLCanvasElement).toDataURL === 'function') {
        return (src as HTMLCanvasElement).toDataURL();
      }
      return this.textures.getBase64(key);
    } catch {
      return '';
    }
  }

  private mountOverlays(): void {
    const overlayRoot = document.getElementById('ui-overlay');
    if (!overlayRoot) return;

    const runeIcons = {} as Record<ElementType, string>;
    for (const el of ELEMENTS) {
      runeIcons[el.id] = this.extractTextureDataUrl(ELEMENT_TEXTURE_KEY[el.id]);
    }

    const portraitIcons = {} as Record<PortraitKey, string>;
    (Object.keys(PORTRAIT_TEXTURE_KEY) as PortraitKey[]).forEach((k) => {
      portraitIcons[k] = this.extractTextureDataUrl(PORTRAIT_TEXTURE_KEY[k]);
    });

    const crackIcons: Record<1 | 2 | 3, string> = {
      1: this.extractTextureDataUrl(PORTRAIT_CRACK_TEXTURE_KEY[1]),
      2: this.extractTextureDataUrl(PORTRAIT_CRACK_TEXTURE_KEY[2]),
      3: this.extractTextureDataUrl(PORTRAIT_CRACK_TEXTURE_KEY[3])
    };

    this.hud = new HudOverlay(
      overlayRoot,
      this.services.i18n,
      {
        onUseElixir: this.handleUseElixir,
        onOpenSpellLog: this.handleOpenSpellLog,
        onToggleLanguage: this.handleToggleLanguage,
        onToggleMute: this.handleToggleMute,
        onOpenSettings: this.handleOpenSettings,
        onOpenWorldMap: () => this.scene.start('WorldMapScene'),
        onResume: () => this.setOverlayMode('none'),
        onRestart: () => this.instantRestartLevel(),
        onNextLevel: () => this.advanceToNextLevel(),
        onReturnTitle: () => this.scene.start('TitleScene'),
        onContinueSilent: () => {
          this.eternalMode = 'silent_empty';
          this.silentContinueMode = true;
          this.setOverlayMode('none');
          this.applyAtmosphereTheme();
          this.syncHud();
        },
        onResetSave: () => this.handleResetSave()
      },
      runeIcons,
      portraitIcons,
      crackIcons
    );

    const modalHost = this.hud.getModalHost();
    this.storyOverlay = new StoryOverlay(
      modalHost,
      this.services.i18n,
      portraitIcons,
      () => this.services.saveData.settings.reducedMotion
    );

    this.storyChoiceOverlay = new StoryChoiceOverlay(
      modalHost,
      this.services.i18n,
      portraitIcons,
      crackIcons
    );

    this.spellLogModal = new SpellLogModal(
      modalHost,
      this.services.i18n,
      this.services.spellLog,
      runeIcons
    );
  }

  private setupInputs(): void {
    this.input.on('pointerdown', this.onPointerDown, this);
    this.input.on('pointermove', this.onPointerMove, this);
    this.input.on('pointerup', this.onPointerUp, this);
    this.input.keyboard?.on('keydown', this.onKeyDown, this);
  }

  private startLevelState(world: WorldConfig, level: LevelConfig, playIntroDialogue: boolean): void {
    this.clearTimersAndTweens();
    this.clearHint();

    this.currentWorld = world;
    this.currentLevel = level;
    if (this.eternalMode === 'none') {
      this.services.saveData.currentWorldId = world.worldId;
      this.services.saveData.currentLevelId = level.id;
      if (world.worldId >= 2) {
        this.services.saveData.curseTriggered = true;
      }
      this.services.saveSystem.save(this.services.saveData);
    }

    this.movesLeft = getEffectiveMovesLimit(level.id, level.movesLimit ?? 22);
    this.score = 0;
    this.collectedByElement = {};
    this.clearedObstaclesByType = {};
    this.questionBoxHits = 0;
    this.selectedCell = null;
    this.keyboardGrabbed = false;
    this.petalsFrozen = false;
    this.boardPhase = 'IDLE';
    this.appState = 'PLAYING_MATCH3';
    this.overlayMode = 'none';
    this.hud.clearStatusModal();
    this.spellLogModal.close();
    this.storyChoiceOverlay.close();
    this.storyOverlay.close(false);
    this.magicEngine.reset();
    this.juice.resetIdle();

    const goalElements: ElementType[] = (level.goals ?? [])
      .filter((g) => g.kind === 'collect_element' && g.element)
      .map((g) => normalizeElementId(g.element!));

    const seed =
      level.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17) ^
      (Date.now() & 0xffff);

    this.spawner = new WeightedSpawner({
      seed,
      levelId: level.id,
      allowedElements: getEffectiveLevelElements(level.id, level.allowedElements),
      consecutiveFails: this.services.saveData.consecutiveFailsByLevel[level.id] ?? 0,
      goalElements,
      corruptedDebugEnabled: this.services.saveData.bloodDebugEnabled,
      corruptedSpawnWeight: getEffectiveCorruptedSpawnWeight(level.id, level.bloodSpawnWeight)
    });

    this.board = new BoardModel(this.spawner, {
      levelId: level.id,
      rows: level.rows ?? BOARD_ROWS,
      cols: level.cols ?? BOARD_COLS,
      obstacles: this.eternalMode !== 'none' ? [] : (level.obstacles ?? []),
      hasQuestionBox: this.eternalMode !== 'none' ? false : level.hasQuestionBox,
      questionBoxPos: level.questionBoxPos,
      questionBoxHitsRequired: level.questionBoxHitsRequired
    });

    this.applyAtmosphereTheme();
    this.createAmbientMotes();
    this.rebuildBoardSprites();
    this.setupGoldenButterflyForLevel(level);
    this.triggerFirstShadowGlimpse(level);
    this.syncHud();

    // Dynamic world palette & audio (with slight sanity slowdown when sanity < 50)
    const sanitySlowdown = this.services.story.getState().sanity < 50 ? 0.92 : 1.0;
    if (this.eternalMode === 'silent_empty' || this.services.story.isPermanentDeath()) {
      this.services.audio.setMusicMode('wind_empty', 1.0, 0);
      this.services.audio.startMusic();
    } else if (this.eternalMode === 'rosy_dream') {
      this.services.audio.setMusicMode('innocent_major', 1.18, 0.12);
      this.services.audio.startMusic();
    } else if (world.worldId === 1 && this.services.saveData.curseTriggered) {
      this.services.audio.setMusicMode('cursed_minor', 0.9 * sanitySlowdown, 0.22);
    } else {
      this.services.audio.setMusicMode(
        world.audio.mode,
        world.audio.tempoMultiplier * sanitySlowdown,
        world.audio.droneVolume
      );
    }

    if (this.eternalMode === 'none' && this.services.offlineRecovery.isStillExhaustedNextDay) {
      this.services.offlineRecovery.isStillExhaustedNextDay = false;
      this.hud.showBark(LIVE_LINES.nextDayStillTired[0], false, 4000);
    }

    if (
      playIntroDialogue &&
      this.eternalMode === 'none' &&
      level.storyTriggerBefore &&
      STORY_DIALOGUES[level.storyTriggerBefore]
    ) {
      this.openStoryDialogue(level.storyTriggerBefore);
    }
  }

  private instantRestartLevel(): void {
    this.services.audio.playUiClick();
    if (this.services.vitals.isCollapsed()) {
      this.services.vitals.reviveForRetry();
      this.services.saveSystem.save(this.services.saveData);
    }
    this.startLevelState(this.currentWorld, this.currentLevel, false);
  }

  private rebuildBoardSprites(): void {
    for (const c of this.pieceViews.values()) c.destroy();
    this.pieceViews.clear();
    for (const ov of this.crimsonOverlayViews.values()) ov.destroy();
    this.crimsonOverlayViews.clear();
    for (const img of this.obstacleViews.values()) img.destroy();
    this.obstacleViews.clear();
    if (this.questionBoxSprite) {
      this.questionBoxSprite.destroy();
      this.questionBoxSprite = null;
    }

    for (let r = 0; r < this.board.rows; r++) {
      for (let c = 0; c < this.board.cols; c++) {
        const cell = this.board.grid[r][c];
        const pos = this.cellToWorld(r, c);

        if (cell.isQuestionBox) {
          const hitFrame = Math.min(2, cell.questionBoxHits);
          this.questionBoxSprite = this.add
            .image(pos.x, pos.y, `question_box_${hitFrame}`)
            .setDepth(14);
          continue;
        }

        if (cell.piece) {
          const view = this.createPieceView(cell.piece, pos.x, pos.y);
          this.pieceViews.set(cell.piece.id, view);
          if (cell.piece.corrupted) {
            const overlay = this.createCrimsonOverlayView(pos.x, pos.y);
            this.crimsonOverlayViews.set(cell.piece.id, overlay);
          }
        }

        if (cell.obstacle !== 'none') {
          const obsImg = this.add
            .image(pos.x, pos.y, `obs_${cell.obstacle}`)
            .setDepth(16);
          this.obstacleViews.set(`${r},${c}`, obsImg);
        }
      }
    }

    this.drawSelectionHighlight();
  }

  private createCrimsonOverlayView(x: number, y: number): Phaser.GameObjects.Image {
    // Depth 17: strictly ABOVE obstacles (depth 16) so Crimson Overload is never hidden by sand/ice!
    return this.add.image(x, y, CRIMSON_OVERLAY_TEXTURE_KEY).setDepth(17);
  }

  private createPieceView(piece: Piece, x: number, y: number): Phaser.GameObjects.Container {
    const container = this.add.container(x, y).setDepth(10);
    const sprite = this.add.image(0, 0, ELEMENT_TEXTURE_KEY[piece.element]);
    container.add(sprite);

    if (piece.special !== 'none') {
      const badge = this.createSpecialBadge(piece.special);
      container.add(badge);
    }
    return container;
  }

  private createSpecialBadge(special: SpecialType): Phaser.GameObjects.Graphics {
    const g = this.add.graphics();
    if (special === 'striped_h') {
      g.fillStyle(0xffffff, 0.95);
      g.fillRect(-13, -2, 26, 4);
      g.lineStyle(1, 0x09090b, 1);
      g.strokeRect(-13, -2, 26, 4);
    } else if (special === 'striped_v') {
      g.fillStyle(0xffffff, 0.95);
      g.fillRect(-2, -13, 4, 26);
      g.lineStyle(1, 0x09090b, 1);
      g.strokeRect(-2, -13, 4, 26);
    } else if (special === 'wrapped') {
      g.lineStyle(2.5, 0xfef08a, 1);
      g.strokeRect(-14, -14, 28, 28);
    } else if (special === 'color_bomb') {
      g.fillStyle(0x09090b, 0.92);
      g.fillCircle(0, 0, 11);
      g.lineStyle(2, 0xfef08a, 1);
      g.strokeCircle(0, 0, 11);
      g.fillStyle(0xf59e0b, 1);
      g.fillRect(-5, -5, 4, 4);
      g.fillStyle(0x10b981, 1);
      g.fillRect(1, -5, 4, 4);
      g.fillStyle(0x38bdf8, 1);
      g.fillRect(-5, 1, 4, 4);
      g.fillStyle(0xec4899, 1);
      g.fillRect(1, 1, 4, 4);
    }
    return g;
  }

  private drawSelectionHighlight(): void {
    if (!this.selectionGfx) return;
    this.selectionGfx.clear();

    if (this.selectedCell) {
      const pos = this.cellToWorld(this.selectedCell.row, this.selectedCell.col);
      this.selectionGfx.lineStyle(2.5, 0xfef08a, 1);
      this.selectionGfx.strokeRoundedRect(
        pos.x - CELL_SIZE / 2 + 2,
        pos.y - CELL_SIZE / 2 + 2,
        CELL_SIZE - 4,
        CELL_SIZE - 4,
        6
      );
    } else if (this.keyboardGrabbed) {
      const pos = this.cellToWorld(this.cursorCell.row, this.cursorCell.col);
      this.selectionGfx.lineStyle(2.5, 0x38bdf8, 1);
      this.selectionGfx.strokeRoundedRect(
        pos.x - CELL_SIZE / 2 + 2,
        pos.y - CELL_SIZE / 2 + 2,
        CELL_SIZE - 4,
        CELL_SIZE - 4,
        6
      );
    }
  }

  private onPointerDown(pointer: Phaser.Input.Pointer): void {
    this.services.audio.unlock();
    if (!this.canAcceptBoardInput()) return;

    const cell = this.worldToCell(pointer.x, pointer.y);
    if (!cell) {
      this.selectedCell = null;
      this.drawSelectionHighlight();
      return;
    }

    this.juice.resetIdle();
    this.clearHint();

    // If a neighbor is already selected, swap immediately!
    if (this.selectedCell) {
      const dist =
        Math.abs(this.selectedCell.row - cell.row) + Math.abs(this.selectedCell.col - cell.col);
      if (dist === 1) {
        const from = this.selectedCell;
        this.selectedCell = null;
        this.drawSelectionHighlight();
        void this.attemptSwap(from, cell);
        return;
      }
      if (dist === 0) {
        this.selectedCell = null;
        this.drawSelectionHighlight();
        return;
      }
    }

    const boardCell = this.board.getCell(cell.row, cell.col);
    if (!boardCell || boardCell.isQuestionBox || boardCell.obstacle === 'lock' || !boardCell.piece) {
      return;
    }

    this.selectedCell = cell;
    this.dragStartCell = cell;
    this.dragStartWorld = { x: pointer.x, y: pointer.y };
    this.dragHandled = false;
    this.drawSelectionHighlight();
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (!pointer.isDown || !this.dragStartCell || !this.dragStartWorld || this.dragHandled) return;
    if (!this.canAcceptBoardInput()) return;

    const dx = pointer.x - this.dragStartWorld.x;
    const dy = pointer.y - this.dragStartWorld.y;
    if (Math.hypot(dx, dy) < SWIPE_THRESHOLD_PX) return;

    const target: GridPos =
      Math.abs(dx) >= Math.abs(dy)
        ? { row: this.dragStartCell.row, col: this.dragStartCell.col + (dx > 0 ? 1 : -1) }
        : { row: this.dragStartCell.row + (dy > 0 ? 1 : -1), col: this.dragStartCell.col };

    this.dragHandled = true;
    const from = this.dragStartCell;
    this.dragStartCell = null;
    this.dragStartWorld = null;
    this.selectedCell = null;
    this.drawSelectionHighlight();

    if (this.board.inBounds(target.row, target.col)) {
      void this.attemptSwap(from, target);
    }
  }

  private onPointerUp(): void {
    this.dragStartCell = null;
    this.dragStartWorld = null;
    this.dragHandled = false;
  }

  private onKeyDown(event: KeyboardEvent): void {
    const key = event.key;

    if (key === 'Escape' || key === 'p' || key === 'P') {
      if (this.spellLogModal.isOpen()) {
        this.spellLogModal.close();
        this.setOverlayMode('none');
      } else if (this.overlayMode === 'paused') {
        this.setOverlayMode('none');
      } else if (this.overlayMode === 'none') {
        this.setOverlayMode('paused');
      }
      return;
    }

    if (key === 'r' || key === 'R') {
      if (this.overlayMode === 'none' || this.overlayMode === 'paused' || this.overlayMode === 'stage_collapse') {
        this.instantRestartLevel();
      }
      return;
    }

    if (key === 'l' || key === 'L') {
      if (this.overlayMode === 'none') {
        this.handleOpenSpellLog();
      } else if (this.overlayMode === 'spell_log') {
        this.spellLogModal.close();
        this.setOverlayMode('none');
      }
      return;
    }

    if (!this.canAcceptBoardInput()) return;

    let dr = 0;
    let dc = 0;
    if (key === 'ArrowUp' || key === 'w' || key === 'W') dr = -1;
    else if (key === 'ArrowDown' || key === 's' || key === 'S') dr = 1;
    else if (key === 'ArrowLeft' || key === 'a' || key === 'A') dc = -1;
    else if (key === 'ArrowRight' || key === 'd' || key === 'D') dc = 1;
    else if (key === ' ' || key === 'Enter') {
      this.keyboardGrabbed = !this.keyboardGrabbed;
      this.selectedCell = this.keyboardGrabbed ? { ...this.cursorCell } : null;
      this.drawSelectionHighlight();
      return;
    } else {
      return;
    }

    const nextRow = Phaser.Math.Clamp(this.cursorCell.row + dr, 0, BOARD_ROWS - 1);
    const nextCol = Phaser.Math.Clamp(this.cursorCell.col + dc, 0, BOARD_COLS - 1);
    if (this.keyboardGrabbed && this.selectedCell) {
      const from = { ...this.selectedCell };
      const to = { row: nextRow, col: nextCol };
      this.keyboardGrabbed = false;
      this.selectedCell = null;
      this.cursorCell = to;
      this.drawSelectionHighlight();
      void this.attemptSwap(from, to);
    } else {
      this.cursorCell = { row: nextRow, col: nextCol };
      this.selectedCell = { ...this.cursorCell };
      this.drawSelectionHighlight();
    }
  }

  private async attemptSwap(from: GridPos, to: GridPos): Promise<void> {
    if (!this.board.canSwap(from, to)) return;

    this.juice.resetIdle();
    this.clearHint();
    this.boardPhase = 'SWAPPING';

    const pieceA = this.board.grid[from.row][from.col].piece!;
    const pieceB = this.board.grid[to.row][to.col].piece!;
    const viewA = this.pieceViews.get(pieceA.id);
    const viewB = this.pieceViews.get(pieceB.id);
    const ovA = this.crimsonOverlayViews.get(pieceA.id);
    const ovB = this.crimsonOverlayViews.get(pieceB.id);
    const posA = this.cellToWorld(from.row, from.col);
    const posB = this.cellToWorld(to.row, to.col);

    // Animate swap (160ms Cubic.Out)
    await this.animateSwapPair(viewA, viewB, ovA, ovB, posB, posA, 160);
    if (this.sceneDisposed) return;

    const swapResult = this.board.executeSwap(from, to);
    if (!swapResult.valid) {
      // Bounce back invalid swap (150ms)
      this.services.audio.playUiClick();
      await this.animateSwapPair(viewA, viewB, ovA, ovB, posA, posB, 150);
      if (!this.sceneDisposed) {
        this.boardPhase = 'IDLE';
      }
      return;
    }

    // Valid move! Apply move cost ONCE per player move (NOT per Cascade!)
    if (this.eternalMode === 'none' && !this.silentContinueMode) {
      this.movesLeft = Math.max(0, this.movesLeft - 1);
    }
    const manaBeforeMove = this.services.vitals.getState().mana;
    if (this.eternalMode === 'none') {
      this.services.vitals.recordNormalMove(false);
    } else if (this.eternalMode === 'rosy_dream') {
      this.rosyWhisperMoveCounter += 1;
      if (this.rosyWhisperMoveCounter % 2 === 1) {
        this.hud.showBark(ROSY_DREAM_WHISPER, true, 3200);
      }
    }

    this.boardPhase = 'RESOLVING';
    let questionBoxShatteredNow = false;

    for (const step of swapResult.steps) {
      if (this.sceneDisposed) return;
      this.score = this.juice.computeSafeScore(this.score, step.scoreFromMatches);
      this.mergeGoalCounters(step.collectedByElement, step.clearedObstaclesByType);

      await this.animateResolutionStep(step);
      if (step.questionBoxHit) {
        this.questionBoxHits = step.questionBoxHit.hitNumber;
        await this.animateQuestionBoxHit(step.questionBoxHit);
        if (step.questionBoxHit.broken) {
          questionBoxShatteredNow = true;
        }
      }
    }

    if (this.sceneDisposed) return;

    // 2-Rune Altar & Magic Synthesis (ONCE per player move!)
    this.boardPhase = 'SYNTHESIS_CAST';
    if (swapResult.primaryElement && this.eternalMode === 'none' && !this.silentContinueMode) {
      const knowledgeSet = new Set<string>(this.services.saveData.rewardedSpellKnowledgeKeys);
      const magicRes = this.magicEngine.processPlayerMove({
        primaryElement: swapResult.primaryElement,
        involvesCorrupted: swapResult.involvesCorrupted,
        maxMatchLength: swapResult.maxMatchLength,
        hasLTShape: swapResult.hasLTShape,
        cascadeStepsCount: swapResult.steps.length,
        directPair: swapResult.directSpellPair,
        directPairCorrupted: swapResult.directSpellPairCorrupted,
        currentMana: manaBeforeMove,
        baseMoveScore: swapResult.totalScoreFromMatches,
        levelId: this.currentLevel.id,
        rewardedSpellKnowledgeKeys: knowledgeSet
      });
      this.services.saveData.rewardedSpellKnowledgeKeys = Array.from(knowledgeSet);

      await this.applyMagicResolution(magicRes, to);
    }

    if (this.sceneDisposed) return;

    if (swapResult.shuffled) {
      this.boardPhase = 'SHUFFLING';
      this.rebuildBoardSprites();
      this.spawnFloatingText(
        BOARD_CENTER_X,
        BOARD_CENTER_Y,
        this.services.i18n.t({ ar: 'إعادة ترتيب اللوحة', en: 'Board Reshuffled' }),
        '#fde68a'
      );
      await this.delay(220);
    } else if (this.board.findValidMoves().length === 0) {
      // Honest unshuffleable deadlock safety net: unlock a lock if locks jammed the board, else reset board pieces
      this.boardPhase = 'SHUFFLING';
      const unlocked = this.board.applySpellBoardEffect('unlock_one');
      if (unlocked.unlockedCells.length > 0) {
        this.mergeGoalCounters(unlocked.collectedByElement, unlocked.clearedObstaclesByType);
      }
      if (!this.board.smartShuffle() && this.board.findValidMoves().length === 0) {
        this.board.initBoard({
          rows: this.currentLevel.rows ?? BOARD_ROWS,
          cols: this.currentLevel.cols ?? BOARD_COLS,
          obstacles: this.eternalMode !== 'none' ? [] : (this.currentLevel.obstacles ?? []),
          hasQuestionBox: false
        });
      }
      this.rebuildBoardSprites();
      this.spawnFloatingText(
        BOARD_CENTER_X,
        BOARD_CENTER_Y,
        this.services.i18n.t({ ar: 'فكّ انسداد الدائرة', en: 'Seal Deadlock Cleared' }),
        '#fde68a'
      );
      await this.delay(220);
    }

    if (this.sceneDisposed) return;

    // Sync final visuals & save state
    this.rebuildBoardSprites();
    this.updateSoulDesaturation();
    this.syncHud();
    this.services.saveSystem.save(this.services.saveData);

    // Check Win / Stage Collapse / Permanent Death
    this.boardPhase = 'WIN_LOSS_CHECK';
    await this.evaluatePostMoveState(questionBoxShatteredNow);

    if (!this.sceneDisposed && this.overlayMode === 'none') {
      this.boardPhase = 'IDLE';
    }
  }

  private async applyMagicResolution(res: MagicResolutionResult, anchorPos: GridPos): Promise<void> {
    const { vitals, story, spellLog, audio, saveData } = this.services;

    // Slow mana tick for safe calm match
    if (res.safeMatchManaRegen > 0) {
      vitals.applySafeMatchManaTick(res.safeMatchManaRegen);
    }

    // Cascade 3+ Bonus: +4 Mana once per player move + 35ms Hit-stop + bilingual floating banner
    if (res.cascadeBonus.triggered) {
      vitals.applySafeMatchManaTick(res.cascadeBonus.manaRestore);
      const reduced = saveData.settings.reducedMotion;
      audio.playMatchPop(res.cascadeBonus.chainLength);
      if (!reduced) {
        this.pulseMagicCircle(0x38bdf8);
        await this.delay(res.cascadeBonus.hitStopMs);
        if (this.sceneDisposed) return;
      }
      this.spawnFloatingText(
        BOARD_CENTER_X,
        BOARD_TOP + 36,
        this.services.i18n.t({
          ar: `سلسلة ×${res.cascadeBonus.chainLength}! +${res.cascadeBonus.manaRestore} مانا`,
          en: `Chain ×${res.cascadeBonus.chainLength}! +${res.cascadeBonus.manaRestore} Mana`
        }),
        '#7dd3fc'
      );
    }

    if (res.triggeredRules.length === 0 && !res.overheatTriggered) {
      this.syncHud();
      return;
    }

    // Apply aggregated score, moves, vitals, and narrative counters
    this.score = this.juice.computeSafeScore(this.score, res.totalScoreDelta);
    this.movesLeft = Math.max(0, this.movesLeft + res.totalExtraMoves);

    const vitalsRes = vitals.applySpellEffect(
      {
        hpDelta: res.totalHpDelta,
        manaDelta: res.totalManaDelta,
        fatigueSpike: res.totalFatigueSpike
      },
      true
    );

    const narrativeRes = story.applyNarrativeDelta({
      soul: res.totalSoulDelta,
      sanity: res.totalSanityDelta,
      knowledge: res.totalKnowledgeDelta,
      forbiddenMerges: res.totalForbiddenMergesDelta
    });

    // Record every triggered rule in SpellLog (even canceled/harmful!)
    let anyNewRule = false;
    for (const trig of res.triggeredRules) {
      const logRes = spellLog.recordAttempt(
        trig.ruleId,
        trig.pairKey,
        trig.effect.category,
        Date.now(),
        { mode: trig.mode }
      );
      if (logRes.isNewDiscovery) anyNewRule = true;
      if (logRes.insightBonus.triggered) {
        saveData.insightBonusClaimed = true;
        story.applyNarrativeDelta({
          knowledge: logRes.insightBonus.knowledge,
          sanity: logRes.insightBonus.sanity
        });
      }
    }

    if (anyNewRule) {
      this.hud.showToast(UI_LABELS.spellLogNewEntry, 2800);
    }

    // Execute visual/audio feedback & board effects
    const anchorWorld = this.cellToWorld(anchorPos.row, anchorPos.col);
    const categories = new Set(res.triggeredRules.map((r) => r.effect.category));

    if (res.crimsonOverloadCast || categories.has('crimson') || categories.has('crimson_overload')) {
      audio.playBloodCrack();
      this.triggerImpactJuice(40, 300, 0.012);
      this.pulseMagicCircle(0xfb7185);
      this.hud.showBark(LIVE_LINES.cruelSpell[0], true, 3500);
    } else if (categories.has('cancel')) {
      audio.playCancelFizzle();
      this.spawnFloatingText(
        anchorWorld.x,
        anchorWorld.y - 12,
        this.services.i18n.t({ ar: 'تهدئة!', en: 'DAMPEN!' }),
        '#a1a1aa'
      );
      this.hud.showBark(LIVE_LINES.canceledSpell[0], false, 3500);
    } else if (categories.has('freeze')) {
      audio.playFreezeChime();
      this.pulseMagicCircle(0x38bdf8);
      if (res.totalFreezeShapesCount > 0) {
        this.hud.showBark(LIVE_LINES.frozenShapes[0], false, 3500);
      }
    } else if (
      categories.has('amplify') ||
      categories.has('purify') ||
      categories.has('sequence_bonus') ||
      categories.has('safe')
    ) {
      audio.playAmplifyChord();
      this.triggerImpactJuice(40, 110, 0.005);
      this.pulseMagicCircle(0xf59e0b);
    } else if (categories.has('drain')) {
      audio.playCancelFizzle();
      this.pulseMagicCircle(0x8b5cf6);
    }

    if (res.totalScoreDelta !== 0) {
      const sign = res.totalScoreDelta > 0 ? '+' : '';
      const color = res.totalScoreDelta > 0 ? '#fef08a' : '#c4b5fd';
      this.spawnFloatingText(anchorWorld.x, anchorWorld.y - 24, `${sign}${res.totalScoreDelta}`, color);
    }

    if (res.overheatTriggered) {
      audio.playBloodCrack();
      this.pulseMagicCircle(0xf97316);
      this.spawnFloatingText(
        BOARD_CENTER_X,
        BOARD_TOP + 24,
        this.services.i18n.t({ ar: 'إفراط ناري! -5 HP', en: 'OVERHEAT! -5 HP' }),
        '#fb923c'
      );
    }

    // Apply physical boardEffects from SPELL_RULE_EFFECTS
    for (const be of res.boardEffects) {
      const effectRes = this.board.applySpellBoardEffect(be.effect, anchorPos, be.freezeCount);
      this.mergeGoalCounters(effectRes.collectedByElement, effectRes.clearedObstaclesByType);
      for (const cleared of effectRes.clearedCells) {
        const w = this.cellToWorld(cleared.row, cleared.col);
        this.spawnBurstParticles(w.x, w.y, '#fef08a', 4);
      }
      if (effectRes.questionBoxHit) {
        this.questionBoxHits = effectRes.questionBoxHit.hitNumber;
        await this.animateQuestionBoxHit(effectRes.questionBoxHit);
      }
      for (const step of effectRes.cascadeSteps) {
        this.score = this.juice.computeSafeScore(this.score, step.scoreFromMatches);
        this.services.audio.playMatchPop(step.comboStep);
      }
    }

    // Princess Live Barks for vitals warnings
    if (vitalsRes.lowMana) {
      this.hud.showBark(LIVE_LINES.lowMana[0], false, 3500);
    } else if (vitals.getState().hp <= 30 && vitals.getState().hp > 0) {
      this.hud.showBark(LIVE_LINES.lowHp[0], false, 3500);
    } else if (vitalsRes.highFatigue) {
      this.hud.showBark(LIVE_LINES.highFatigue[0], false, 3500);
    }

    // Check Mother's Echo unique rescue
    if (narrativeRes.motherEcho.triggered) {
      await this.triggerMotherEchoSequence(narrativeRes.motherEcho.restoreHp);
    }
  }

  private async triggerMotherEchoSequence(restoreHp: number): Promise<void> {
    this.board.purifyAllBloodTiles();
    this.services.vitals.restoreAfterMotherEcho(restoreHp);
    this.services.audio.playAmplifyChord();

    if (!this.services.saveData.settings.reducedMotion) {
      this.cameras.main.flash(260, 253, 224, 71, false);
    }
    this.rebuildBoardSprites();
    this.syncHud();
    this.services.saveSystem.save(this.services.saveData);

    await new Promise<void>((resolve) => {
      this.openStoryDialogue('mother_echo_rescue', resolve);
    });
  }

  private async animateSwapPair(
    viewA: Phaser.GameObjects.Container | undefined,
    viewB: Phaser.GameObjects.Container | undefined,
    ovA: Phaser.GameObjects.Image | undefined,
    ovB: Phaser.GameObjects.Image | undefined,
    targetA: { x: number; y: number },
    targetB: { x: number; y: number },
    durationMs: number
  ): Promise<void> {
    const dur = this.services.saveData.settings.reducedMotion ? 50 : durationMs;
    await Promise.all([
      viewA ? this.tweenTo(viewA, targetA.x, targetA.y, dur, 'Cubic.easeOut') : Promise.resolve(),
      viewB ? this.tweenTo(viewB, targetB.x, targetB.y, dur, 'Cubic.easeOut') : Promise.resolve(),
      ovA ? this.tweenTo(ovA, targetA.x, targetA.y, dur, 'Cubic.easeOut') : Promise.resolve(),
      ovB ? this.tweenTo(ovB, targetB.x, targetB.y, dur, 'Cubic.easeOut') : Promise.resolve()
    ]);
  }

  private async animateResolutionStep(step: ResolutionStep): Promise<void> {
    const reduced = this.services.saveData.settings.reducedMotion;
    const isSilentEternal = this.eternalMode === 'silent_empty';
    if (!isSilentEternal) {
      this.services.audio.playMatchPop(step.comboStep);
    }

    if (step.specialComboType && !isSilentEternal) {
      this.triggerImpactJuice(40, 110, 0.005);
    }

    // Pop cleared pieces & burst particles (<= 12 per match; suppressed in silent_empty)
    const perPieceParticles = Math.max(2, Math.floor(12 / Math.max(1, step.clearedCells.length)));
    for (const cleared of step.clearedCells) {
      const view = this.pieceViews.get(cleared.pieceId);
      const pos = this.cellToWorld(cleared.row, cleared.col);
      if (!isSilentEternal) {
        this.spawnBurstParticles(pos.x, pos.y, '#fef08a', perPieceParticles);
      }
      if (view) {
        this.pieceViews.delete(cleared.pieceId);
        if (reduced || isSilentEternal) {
          view.destroy();
        } else {
          this.tweens.add({
            targets: view,
            scaleX: 1.25,
            scaleY: 1.25,
            alpha: 0,
            duration: 120,
            onComplete: () => view.destroy()
          });
        }
      }
      const ov = this.crimsonOverlayViews.get(cleared.pieceId);
      if (ov) {
        this.crimsonOverlayViews.delete(cleared.pieceId);
        ov.destroy();
      }
    }

    if (!isSilentEternal && step.clearedCells.length > 0 && step.scoreFromMatches > 0) {
      const first = step.clearedCells[0];
      const w = this.cellToWorld(first.row, first.col);
      this.spawnFloatingText(w.x, w.y, `+${step.scoreFromMatches}`, '#fef08a');
    }

    // Update obstacle visuals
    for (const dmg of step.damagedObstacles) {
      const k = `${dmg.row},${dmg.col}`;
      const existing = this.obstacleViews.get(k);
      if (dmg.next === 'none') {
        existing?.destroy();
        this.obstacleViews.delete(k);
      } else if (existing) {
        existing.setTexture(`obs_${dmg.next}`);
      }
    }

    // Create newly spawned special pieces
    for (const sp of step.spawnedSpecials) {
      const pos = this.cellToWorld(sp.row, sp.col);
      const view = this.createPieceView(sp.piece, pos.x, pos.y);
      this.pieceViews.set(sp.piece.id, view);
    }

    await this.delay(reduced ? 30 : 120);
    if (this.sceneDisposed) return;

    // Gravity falls (90ms/row with Back.Out) + top spawns
    this.boardPhase = 'GRAVITY';
    const anims: Promise<void>[] = [];

    for (const f of step.falls) {
      const view = this.pieceViews.get(f.pieceId);
      const ov = this.crimsonOverlayViews.get(f.pieceId);
      const target = this.cellToWorld(f.toRow, f.col);
      const dur = reduced ? 30 : Math.min(340, (f.toRow - f.fromRow) * 90);
      if (view) {
        anims.push(this.tweenTo(view, target.x, target.y, dur, 'Back.easeOut'));
      }
      if (ov) {
        anims.push(this.tweenTo(ov, target.x, target.y, dur, 'Back.easeOut'));
      }
    }

    this.boardPhase = 'REFILL';
    for (const s of step.spawns) {
      const target = this.cellToWorld(s.row, s.col);
      const startY = BOARD_TOP - s.spawnOffsetRows * CELL_SIZE;
      const view = this.createPieceView(
        { id: s.pieceId, element: s.element, special: s.special, corrupted: s.corrupted },
        target.x,
        startY
      );
      this.pieceViews.set(s.pieceId, view);
      const rowsDist = Math.max(1, Math.ceil((target.y - startY) / CELL_SIZE));
      const dur = reduced ? 30 : Math.min(380, rowsDist * 90);
      anims.push(this.tweenTo(view, target.x, target.y, dur, 'Back.easeOut'));
      if (s.corrupted) {
        const ov = this.createCrimsonOverlayView(target.x, startY);
        this.crimsonOverlayViews.set(s.pieceId, ov);
        anims.push(this.tweenTo(ov, target.x, target.y, dur, 'Back.easeOut'));
      }
    }

    await Promise.all(anims);
  }

  private async animateQuestionBoxHit(hit: QuestionBoxHitRecord): Promise<void> {
    const reduced = this.services.saveData.settings.reducedMotion;
    const pos = this.cellToWorld(hit.pos.row, hit.pos.col);

    // Mandatory 300ms Telegraphing flash before crack/shatter
    if (this.questionBoxSprite && !reduced) {
      await new Promise<void>((resolve) => {
        this.tweens.add({
          targets: this.questionBoxSprite,
          scaleX: 1.18,
          scaleY: 1.18,
          yoyo: true,
          repeat: 1,
          duration: 150,
          onComplete: () => {
            this.questionBoxSprite?.setScale(1);
            resolve();
          }
        });
      });
    } else {
      await this.delay(reduced ? 80 : 300);
    }

    if (this.sceneDisposed) return;

    if (hit.hitNumber === 1) {
      this.questionBoxSprite?.setTexture('question_box_1');
      // Quiet escalating tension: dimmed off-key chime instead of sudden loud crack
      this.services.audio.playQuietCrackHit1();
      this.services.audio.setMusicMode('innocent_major', 0.72, 0.03);
      this.spawnBurstParticles(pos.x, pos.y, '#fbbf24', 8);

      // Butterfly shudders, flutters briefly upward, then returns trembling onto ? box
      if (this.butterflySprite && !reduced) {
        const originX = this.butterflyOrigin.x;
        const originY = this.butterflyOrigin.y;
        this.tweens.add({
          targets: this.butterflySprite,
          x: originX + 12,
          y: originY - 14,
          duration: 180,
          yoyo: true,
          ease: 'Sine.easeOut'
        });
      }
    } else if (hit.hitNumber === 2) {
      this.questionBoxSprite?.setTexture('question_box_2');
      // Quiet chill + muffled hush beneath the stone (no sudden jumpscare)
      this.services.audio.playFreezeChime();
      this.services.audio.playQuietHushHit2();
      this.petalsFrozen = true;
      this.spawnBurstParticles(pos.x, pos.y, '#27272a', 10);

      // Butterfly freezes with petals and turns pale ash-gray
      if (this.butterflySprite) {
        this.butterflyMode = 'frozen';
        this.butterflySprite.setTint(0x6b7280);
        this.butterflySprite.setTexture('butterfly_gold_0');
      }
    } else if (hit.broken) {
      // Hit 3: Quiet unsealing — butterfly crumbles into 8 drifting ash flakes + hushed scrape + curse
      this.questionBoxSprite?.destroy();
      this.questionBoxSprite = null;

      if (this.butterflySprite) {
        const bx = this.butterflySprite.x;
        const by = this.butterflySprite.y;
        this.butterflySprite.destroy();
        this.butterflySprite = null;
        this.butterflyMode = 'none';
        this.spawnAshDriftParticles(bx, by, 8);
      }

      this.services.audio.playCurseScrape();
      this.spawnBurstParticles(pos.x, pos.y, '#be123c', 10);

      if (!reduced) {
        this.cameras.main.flash(110, 210, 200, 210, false);
        await this.delay(85);
        if (this.sceneDisposed) return;
        this.cameras.main.shake(220, 0.005);
      }

      this.services.saveData.curseTriggered = true;
      WorldStateSystem.setFact(this.services.saveData.worldState, 'question_box_broken');
      this.petalsFrozen = false;
      this.applyAtmosphereTheme();
      this.createAmbientMotes();
      this.services.audio.setMusicMode('cursed_minor', 0.84, 0.18);
      this.services.audio.startMusic();
      this.syncHud();
      this.services.saveSystem.save(this.services.saveData);
    }
  }

  private async evaluatePostMoveState(questionBoxShatteredNow: boolean): Promise<void> {
    if (this.eternalMode !== 'none' || this.silentContinueMode) {
      return;
    }

    const { vitals, story, saveData, saveSystem } = this.services;

    // 1. Check permanent death first (immediate EndingScene in ANY world!)
    if (story.isPermanentDeath()) {
      saveSystem.save(saveData);
      this.scene.start('EndingScene', { endingId: 'ending_death_silent' });
      return;
    }

    // 2. Check Level Complete (all goals satisfied)
    if (this.areAllGoalsMet()) {
      // Remaining Moves Finale: convert unused moves into +150 score each (0 fatigue cost!)
      if (this.movesLeft > 0) {
        await this.playRemainingMovesFinale();
        if (this.sceneDisposed) return;
      }

      saveData.consecutiveFailsByLevel[this.currentLevel.id] = 0;
      // Anti-farm rule: award level.knowledgeReward strictly ONCE per levelId
      if (this.currentLevel.knowledgeReward && this.currentLevel.knowledgeReward > 0) {
        story.awardLevelKnowledgeOnce(
          this.currentLevel.id,
          this.currentLevel.knowledgeReward,
          saveData.rewardedLevelIds
        );
      }

      // WorldState progression facts & idempotent storyTick (+1 strictly once per unique completed stage)
      if (this.currentLevel.id === 'w1_l2') {
        WorldStateSystem.setFact(saveData.worldState, 'golden_butterfly_seen');
      } else if (this.currentLevel.id === 'w1_l3') {
        WorldStateSystem.setFact(saveData.worldState, 'question_box_broken');
      } else if (this.currentLevel.id === 'w1_l4') {
        WorldStateSystem.setFact(saveData.worldState, 'shadow_seen');
      }
      const schedFact = WORLD_SCHEDULE_BY_LEVEL_ID[this.currentLevel.id]?.setsFactOnComplete;
      if (schedFact) {
        WorldStateSystem.setFact(saveData.worldState, schedFact);
      }
      WorldStateSystem.advanceStoryTickAndProcess(saveData, this.currentLevel.id);

      const nextNode = getNextCampaignNode(this.currentLevel.id);
      if (nextNode && !saveData.unlockedLevelIds.includes(nextNode.level.id)) {
        saveData.unlockedLevelIds.push(nextNode.level.id);
      }
      saveSystem.save(saveData);
      this.syncHud();

      // Chapter 1 atmospheric bookends:
      // - w1_l1 ends with a silent 500ms flicker-out of a rune on the altar's edge
      // - w1_l5 (breather_reward) ends with a single soft heartbeat pulse (no loud explosion)
      if (this.currentLevel.id === 'w1_l1') {
        await this.flickerAltarEdgeRune();
        if (this.sceneDisposed) return;
      } else if (this.currentLevel.id === 'w1_l5') {
        this.services.audio.playQuietHeartbeatPulse();
      }

      const afterTrigger = this.currentLevel.storyTriggerAfter;
      if (afterTrigger && STORY_DIALOGUES[afterTrigger]) {
        await new Promise<void>((resolve) => {
          this.openStoryDialogue(afterTrigger, resolve);
        });
      }

      if (!this.sceneDisposed) {
        this.setOverlayMode('level_complete');
      }
      return;
    }

    // 3. Check Stage Collapse (HP <= 0 OR movesLeft === 0)
    if (vitals.isCollapsed() || this.movesLeft <= 0) {
      saveData.consecutiveFailsByLevel[this.currentLevel.id] =
        (saveData.consecutiveFailsByLevel[this.currentLevel.id] ?? 0) + 1;
      vitals.recordCollapseOrLoss();
      const collapseRes = story.recordCollapseOrLoss();
      saveSystem.save(saveData);

      if (collapseRes.motherEcho.triggered) {
        await this.triggerMotherEchoSequence(collapseRes.motherEcho.restoreHp);
        if (!this.sceneDisposed && this.movesLeft > 0) {
          this.syncHud();
          return;
        }
      }

      if (collapseRes.isPermanentDeath) {
        this.scene.start('EndingScene', { endingId: 'ending_death_silent' });
      } else {
        this.syncHud();
        this.setOverlayMode('stage_collapse');
      }
      return;
    }

    // If ? box broke on a level with other goals (defensive), trigger explosion dialogue
    if (questionBoxShatteredNow && STORY_DIALOGUES.w1_curse_explosion) {
      await new Promise<void>((resolve) => {
        this.openStoryDialogue('w1_curse_explosion', resolve);
      });
    }
  }

  private async playRemainingMovesFinale(): Promise<void> {
    const remaining = this.movesLeft;
    if (remaining <= 0) return;

    const reduced = this.services.saveData.settings.reducedMotion;
    if (reduced) {
      const totalBonus = computeRemainingMovesBonus(remaining);
      this.score = this.juice.computeSafeScore(this.score, totalBonus);
      this.movesLeft = 0;
      this.syncHud();
      this.spawnFloatingText(
        BOARD_CENTER_X,
        BOARD_CENTER_Y - 12,
        this.services.i18n.t({
          ar: `مكافأة الحركات +${totalBonus}`,
          en: `Moves Bonus +${totalBonus}`
        }),
        '#fde047'
      );
      return;
    }

    // Crisp rapid countdown converting each remaining move into +150 score with golden pulse
    const stepMs = Math.max(32, Math.min(70, Math.floor(900 / remaining)));
    for (let i = 1; i <= remaining; i++) {
      if (this.sceneDisposed) return;
      this.movesLeft = Math.max(0, this.movesLeft - 1);
      this.score = this.juice.computeSafeScore(this.score, REMAINING_MOVE_BONUS_SCORE);
      this.services.audio.playMatchPop(Math.min(i, 9));

      const rx = BOARD_LEFT + 28 + ((i * 53) % (BOARD_PX - 56));
      const ry = BOARD_TOP + 28 + ((i * 37) % (BOARD_PX - 56));
      this.spawnBurstParticles(rx, ry, '#fde047', 4);
      this.spawnFloatingText(rx, ry, `+${REMAINING_MOVE_BONUS_SCORE}`, '#fef08a');
      this.syncHud();
      await this.delay(stepMs);
    }

    if (!this.sceneDisposed) {
      this.services.audio.playAmplifyChord();
      this.pulseMagicCircle(0xf59e0b);
      await this.delay(140);
    }
  }

  private areAllGoalsMet(): boolean {
    const progress = this.computeGoalProgress();
    return progress.length > 0 && progress.every((p) => p.current >= p.target);
  }

  private computeGoalProgress(): GoalProgressItem[] {
    return (this.currentLevel.goals ?? []).map((goal) => {
      let current = 0;
      if (goal.kind === 'score') {
        current = this.score;
      } else if (goal.kind === 'collect_element' && goal.element) {
        const normEl = normalizeElementId(goal.element);
        current = this.collectedByElement[normEl] ?? 0;
      } else if (goal.kind === 'break_question_box') {
        current = this.questionBoxHits;
      } else if (goal.kind === 'clear_obstacle' && goal.obstacle) {
        current = this.clearedObstaclesByType[goal.obstacle] ?? 0;
      }
      return { goal, current: Math.min(current, goal.target), target: goal.target };
    });
  }

  private mergeGoalCounters(
    collected: Partial<Record<ElementType, number>>,
    obstacles: Partial<Record<ObstacleType, number>>
  ): void {
    for (const [el, n] of Object.entries(collected) as Array<[ElementType, number]>) {
      this.collectedByElement[el] = (this.collectedByElement[el] ?? 0) + n;
    }
    for (const [ob, n] of Object.entries(obstacles) as Array<[ObstacleType, number]>) {
      this.clearedObstaclesByType[ob] = (this.clearedObstaclesByType[ob] ?? 0) + n;
    }
  }

  private advanceToNextLevel(): void {
    this.services.audio.playUiClick();
    const nextNode = getNextCampaignNode(this.currentLevel.id);
    if (!nextNode) {
      this.scene.start('WorldMapScene');
      return;
    }
    if (nextNode.level.type === 'minigame') {
      this.launchMiniGame(
        nextNode.level.id as 'w1_mg1' | 'w2_mg1' | 'w3_mg1' | 'w4_mg1',
        'story_choice',
        `w${nextNode.world.worldId}_choice`
      );
      return;
    }
    if (nextNode.level.type === 'story_choice') {
      this.openChapterChoice(nextNode.level.id);
      return;
    }
    this.startLevelState(nextNode.world, nextNode.level, true);
  }

  private launchMiniGame(
    miniGameLevelId: 'w1_mg1' | 'w2_mg1' | 'w3_mg1' | 'w4_mg1',
    returnTo: 'match3' | 'story_choice' | 'world_map' = 'match3',
    choiceLevelId?: string
  ): void {
    const sceneKey = getMiniGameSceneKey(miniGameLevelId);
    this.services.audio.playUiClick();
    this.scene.start(sceneKey, {
      levelId: miniGameLevelId,
      returnTo,
      returnLevelId: this.currentLevel.id,
      choiceLevelId: choiceLevelId ?? miniGameLevelId.replace('_mg1', '_choice')
    });
  }

  private openChapterChoice(choiceLevelId: string): void {
    const resolvedLevelId = resolveLevelIdFromDecisionId(choiceLevelId);
    const node = findCampaignNode(resolvedLevelId);
    const targetWorld = node?.world ?? WORLDS[0];
    const choiceLevel = node?.level ?? WORLDS[0].levels.find((l) => l.id === 'w1_choice');
    const allOptions = choiceLevel?.choices ?? [];
    if (!choiceLevel) return;

    this.hud.clearStatusModal();
    this.spellLogModal.close();
    this.storyOverlay.close(false);
    this.clearHint();

    this.appState = 'STORY_CHOICE';
    this.overlayMode = 'story_choice';
    this.inMapHallOrChoiceGate = true;

    const previousOptionId = this.services.saveData.chapterChoicesMade[choiceLevel.id] ?? null;
    const ledger = new DecisionLedger(this.services.saveData.decisionLedger);
    const isLegacyLocked = !ledger.canReverseInDevLab(choiceLevel.id).allowed;

    const callbacks = {
      onSelectOption: (option: StoryChoiceOption) => {
        this.services.audio.unlock();
        this.services.audio.playUiClick();

        const v2DecisionDef = getV2DecisionById(choiceLevel.id);
        let choiceApplied = false;
        let motherEchoTriggered = false;
        let motherEchoRestoreHp = 0;
        let isPermanentDeath = this.services.story.isPermanentDeath();
        let soloFallbackExtraFatigue = 0;

        if (v2DecisionDef && v2DecisionDef.choices.some((c) => c.id === option.id)) {
          const curPrev = this.services.saveData.chapterChoicesMade[choiceLevel.id] ?? null;
          if (curPrev !== option.id && !isLegacyLocked) {
            // If re-testing an alternate non-legacy choice in Dev Lab, reverse previous choice delta/facts cleanly
            if (curPrev) {
              const prevV2 = v2DecisionDef.choices.find((c) => c.id === curPrev);
              if (prevV2?.narrativeDelta) {
                const rev: Record<string, number> = {};
                for (const [k, v] of Object.entries(prevV2.narrativeDelta)) {
                  if (typeof v === 'number') rev[k] = -v;
                }
                this.services.story.applyNarrativeDelta(rev);
              }
              for (const f of prevV2?.factsSet ?? []) {
                const idx = this.services.saveData.worldState.facts.indexOf(f);
                if (idx >= 0) this.services.saveData.worldState.facts.splice(idx, 1);
              }
            }

            const atomicRes = WorldStateSystem.applyDecisionAtomically({
              saveData: this.services.saveData,
              decisionOrLevelId: choiceLevel.id,
              choiceId: option.id,
              commitSave: (draft) => this.services.saveSystem.save(draft),
              isDevLabOverride: Boolean(curPrev)
            });
            choiceApplied = atomicRes.ok;
            soloFallbackExtraFatigue = atomicRes.extraFatigueApplied ?? 0;
            const echoCheck = this.services.story.tryTriggerMotherEcho();
            motherEchoTriggered = echoCheck.triggered;
            motherEchoRestoreHp = echoCheck.restoreHp;
            isPermanentDeath = this.services.story.isPermanentDeath();
          }
        } else {
          const choiceRes = this.services.story.applyChoiceOption(
            option,
            choiceLevel.id,
            this.services.saveData.chapterChoicesMade,
            allOptions,
            this.services.saveData.decisionLedger
          );
          choiceApplied = choiceRes.applied;
          motherEchoTriggered = choiceRes.motherEcho.triggered;
          motherEchoRestoreHp = choiceRes.motherEcho.restoreHp;
          isPermanentDeath = choiceRes.isPermanentDeath || this.services.story.isPermanentDeath();

          const addedFacts = WorldStateSystem.applyChapterChoiceOutcomeFacts(
            this.services.saveData,
            choiceLevel.id,
            option.id
          );

          if (choiceApplied) {
            ledger.recordDecision({
              decisionId: choiceLevel.id,
              choiceId: option.id,
              storyTick: this.services.saveData.worldState.storyTick,
              evidence: this.services.saveData.worldState.evidence,
              companionsPresent: this.services.saveData.worldState.companionsPresent,
              effectsApplied: {
                factsSet: addedFacts,
                consequencesScheduled: [],
                narrativeDelta: { ...option.effect }
              }
            });
          }
        }

        // Decision is now committed (no longer an unsubmitted Map Hall/choice gate)
        this.inMapHallOrChoiceGate = false;

        if (!this.services.saveData.unlockedLevelIds.includes(choiceLevel.id)) {
          this.services.saveData.unlockedLevelIds.push(choiceLevel.id);
        }

        if (motherEchoTriggered) {
          this.services.vitals.restoreAfterMotherEcho(motherEchoRestoreHp);
        }

        // Permanent death overrides immediately in ANY world
        if (isPermanentDeath) {
          this.services.saveSystem.save(this.services.saveData);
          this.storyChoiceOverlay.close();
          this.scene.start('EndingScene', { endingId: 'ending_death_silent' });
          return;
        }

        // Final World 4 decision triggers EndingScene via StorySystem.evaluateEnding()
        if (choiceLevel.id === 'w4_choice') {
          this.services.saveSystem.save(this.services.saveData);
          this.storyChoiceOverlay.close();
          const endingId = this.services.story.evaluateEnding(undefined, {
            atEndingGate: true,
            chapterChoicesMade: this.services.saveData.chapterChoicesMade,
            decisionLedger: this.services.saveData.decisionLedger
          });
          this.scene.start('EndingScene', { endingId });
          return;
        }

        // Worlds 1..3 unlock the next world's opening stage and present chapter transition card
        const nextNode = getNextCampaignNode(choiceLevel.id);
        const nextWorld = nextNode?.world ?? null;
        if (nextNode) {
          if (!this.services.saveData.unlockedLevelIds.includes(nextNode.level.id)) {
            this.services.saveData.unlockedLevelIds.push(nextNode.level.id);
          }
          this.services.saveData.currentWorldId = nextNode.world.worldId;
          this.services.saveData.currentLevelId = nextNode.level.id;
        }
        this.services.saveSystem.save(this.services.saveData);
        this.syncHud();

        this.overlayMode = 'chapter_complete';
        const portraitKey = this.services.story.getPortraitKey({
          curseTriggered: this.services.saveData.curseTriggered,
          fatigue: this.services.vitals.getState().fatigue,
          hp: this.services.vitals.getState().hp
        });

        this.storyChoiceOverlay.showChapterComplete(
          {
            worldId: targetWorld.worldId,
            completedWorldName: targetWorld.name,
            nextWorldName: nextWorld?.name ?? null,
            portraitKey,
            crackLevel: this.services.story.getPortraitCrackLevel(),
            discoveredSpells: this.services.spellLog.getDiscoveredCount(),
            totalSpells: this.services.spellLog.getTotalRulesCount(),
            chosenOptionId: option.id,
            chosenOptionLabel: option.label,
            extraNote:
              soloFallbackExtraFatigue > 0
                ? {
                    ar: `المسار الفردي دون سلمى وسِراج معاً أرهق ليلى بمقدار +${soloFallbackExtraFatigue} إرهاق إضافي.`,
                    en: `Going solo without both Salma & Siraj added +${soloFallbackExtraFatigue} extra fatigue to Layla.`
                  }
                : undefined
          },
          {
            ...callbacks,
            onNextWorld: nextNode
              ? () => {
                  this.services.audio.playUiClick();
                  this.startLevelState(nextNode.world, nextNode.level, true);
                }
              : undefined
          }
        );
      },
      onOpenWorldMap: () => {
        this.inMapHallOrChoiceGate = false;
        this.services.audio.playUiClick();
        this.scene.start('WorldMapScene');
      },
      onReturnTitle: () => {
        this.inMapHallOrChoiceGate = false;
        this.services.audio.playUiClick();
        this.scene.start('TitleScene');
      },
      onReplayWorld: () => {
        this.inMapHallOrChoiceGate = false;
        this.services.audio.playUiClick();
        this.startLevelState(targetWorld, targetWorld.levels[0], true);
      }
    };

    const presentChoiceCards = (): void => {
      if (this.sceneDisposed) return;
      this.storyChoiceOverlay.openChoice(targetWorld.worldId, choiceLevel.id, previousOptionId, callbacks, {
        legacyLocked: isLegacyLocked,
        evalContext: WorldStateSystem.buildEvalContext(this.services.saveData)
      });
    };

    // Chapter 3 opens the full Map Hall dialogue (King Taym, Basil, Nadim, Kinan, Hala, Layla) before w3_choice!
    if (choiceLevel.id === 'w3_choice' && STORY_DIALOGUES.w3_map_hall) {
      this.storyOverlay.show(STORY_DIALOGUES.w3_map_hall, presentChoiceCards, {
        sceneMode: 'map_hall'
      });
      return;
    }

    presentChoiceCards();
  }

  private async flickerAltarEdgeRune(): Promise<void> {
    if (this.services.saveData.settings.reducedMotion) return;
    const edgePiece = this.board.grid[0]?.[BOARD_COLS - 1]?.piece;
    const edgeView = edgePiece ? this.pieceViews.get(edgePiece.id) : undefined;
    const altarBar = document.querySelector<HTMLElement>('.kol-altar-bar');
    if (edgeView) edgeView.setAlpha(0.12);
    if (altarBar) altarBar.style.opacity = '0.28';
    await this.delay(500);
    if (this.sceneDisposed) return;
    if (edgeView && edgeView.active) edgeView.setAlpha(1);
    if (altarBar) altarBar.style.opacity = '';
  }

  private setupGoldenButterflyForLevel(level: LevelConfig): void {
    if (this.butterflySprite) {
      this.butterflySprite.destroy();
      this.butterflySprite = null;
    }
    this.butterflyMode = 'none';
    this.butterflyFrameTimerMs = 0;
    this.butterflyFrameIndex = 0;

    if (this.services.saveData.curseTriggered || this.services.story.isPermanentDeath()) {
      return;
    }

    if (level.id === 'w1_l1' || level.id === 'w1_l2') {
      this.butterflyOrigin = { x: BOARD_CENTER_X, y: BOARD_TOP - 10 };
      this.butterflySprite = this.add
        .image(this.butterflyOrigin.x, this.butterflyOrigin.y, 'butterfly_gold_0')
        .setScale(2)
        .setDepth(26);
      this.butterflyMode = 'flutter_top';
    } else if (level.id === 'w1_l3') {
      const qCell = this.board.getQuestionBoxCell();
      if (qCell) {
        const qPos = this.cellToWorld(qCell.row, qCell.col);
        this.butterflyOrigin = { x: qPos.x, y: qPos.y - 12 };
        this.butterflySprite = this.add
          .image(this.butterflyOrigin.x, this.butterflyOrigin.y, 'butterfly_gold_0')
          .setScale(2)
          .setDepth(26);
        this.butterflyMode = 'perched_qbox';
      }
    }
  }

  private spawnAshDriftParticles(x: number, y: number, count = 8): void {
    if (this.services.saveData.settings.reducedMotion) return;
    for (let i = 0; i < count; i++) {
      const flake = this.add
        .image(x + Phaser.Math.Between(-10, 10), y + Phaser.Math.Between(-6, 6), 'ash_flake')
        .setDepth(34)
        .setScale(i % 2 === 0 ? 1.5 : 1)
        .setAlpha(0.95);
      this.tweens.add({
        targets: flake,
        x: flake.x + Phaser.Math.Between(-24, 24),
        y: flake.y + Phaser.Math.Between(32, 68),
        alpha: 0,
        duration: 1100 + i * 90,
        ease: 'Sine.easeInOut',
        onComplete: () => flake.destroy()
      });
    }
  }

  private triggerFirstShadowGlimpse(level: LevelConfig): void {
    if (this.shadowHaloGfx) {
      this.shadowHaloGfx.destroy();
      this.shadowHaloGfx = null;
    }
    if (level.id !== 'w1_l4' || this.services.saveData.settings.reducedMotion) return;

    // Locate the first SHADOW on board and emit a silent 1.2s violet pulse (no tutorial text!)
    let targetPos: { x: number; y: number } | null = null;
    for (let r = 0; r < this.board.rows && !targetPos; r++) {
      for (let c = 0; c < this.board.cols && !targetPos; c++) {
        if (this.board.grid[r][c].piece?.element === 'SHADOW') {
          targetPos = this.cellToWorld(r, c);
        }
      }
    }
    if (!targetPos) return;

    const halo = this.add.graphics().setDepth(23);
    halo.lineStyle(3, 0x8b5cf6, 0.9);
    halo.strokeCircle(targetPos.x, targetPos.y, 17);
    this.shadowHaloGfx = halo;

    this.tweens.add({
      targets: halo,
      alpha: 0.15,
      yoyo: true,
      repeat: 1,
      duration: 600,
      onComplete: () => {
        halo.destroy();
        if (this.shadowHaloGfx === halo) this.shadowHaloGfx = null;
      }
    });
  }

  private showIdleHint(): void {
    const validMoves = this.board.findValidMoves();
    const selection = this.juice.selectHintMove(validMoves, this.services.story.getState().sanity);
    if (!selection) return;

    this.activeHint = selection;
    const { from, to } = selection.move;
    const pA = this.cellToWorld(from.row, from.col);
    const pB = this.cellToWorld(to.row, to.col);
    const hintColor = selection.isBetrayingCrimsonHint ? 0xf43f5e : 0xfef08a;

    if (this.hintGfx) {
      this.hintGfx.clear();
      if (selection.isBetrayingCrimsonHint) {
        // Distinct color-blind-safe Betraying Crimson Hint: diagonal dashed lines + pulsing eye icon
        const drawDiagonalDashedBox = (cx: number, cy: number) => {
          this.hintGfx!.lineStyle(2, 0xfb7185, 0.95);
          // Diagonal dashed hatch across corners (distinct from crimson_overlay corner brackets)
          for (let offset = -14; offset <= 14; offset += 8) {
            const x1 = cx + Math.max(-15, offset - 15);
            const y1 = cy + Math.max(-15, -offset - 15);
            const x2 = cx + Math.min(15, offset + 15);
            const y2 = cy + Math.min(15, -offset + 15);
            const steps = 4;
            for (let s = 0; s < steps; s += 2) {
              const t0 = s / steps;
              const t1 = Math.min(1, (s + 1) / steps);
              this.hintGfx!.beginPath();
              this.hintGfx!.moveTo(x1 + (x2 - x1) * t0, y1 + (y2 - y1) * t0);
              this.hintGfx!.lineTo(x1 + (x2 - x1) * t1, y1 + (y2 - y1) * t1);
              this.hintGfx!.strokePath();
            }
          }
        };
        drawDiagonalDashedBox(pA.x, pA.y);
        drawDiagonalDashedBox(pB.x, pB.y);

        // Pulsing crimson eye glyph at the midpoint between the two hinted tiles
        const mx = Math.round((pA.x + pB.x) / 2);
        const my = Math.round((pA.y + pB.y) / 2);
        this.hintGfx.fillStyle(0x09090b, 0.95);
        this.hintGfx.fillEllipse(mx, my, 16, 10);
        this.hintGfx.lineStyle(1.5, 0xfda4af, 1);
        this.hintGfx.strokeEllipse(mx, my, 16, 10);
        this.hintGfx.fillStyle(0xfb7185, 1);
        this.hintGfx.fillCircle(mx, my, 3);
        this.hintGfx.fillStyle(0xfff1f2, 1);
        this.hintGfx.fillRect(mx - 1, my - 1, 2, 2);
      } else {
        this.hintGfx.lineStyle(3, hintColor, 0.95);
        this.hintGfx.strokeRoundedRect(pA.x - 17, pA.y - 17, 34, 34, 6);
        this.hintGfx.strokeRoundedRect(pB.x - 17, pB.y - 17, 34, 34, 6);
      }
    }

    if (!this.services.saveData.settings.reducedMotion) {
      const idA = this.board.grid[from.row][from.col].piece?.id;
      const idB = this.board.grid[to.row][to.col].piece?.id;
      const targets = [
        idA ? this.pieceViews.get(idA) : undefined,
        idB ? this.pieceViews.get(idB) : undefined
      ].filter((v): v is Phaser.GameObjects.Container => Boolean(v));

      if (targets.length > 0) {
        this.hintTween = this.tweens.add({
          targets,
          scaleX: 1.12,
          scaleY: 1.12,
          yoyo: true,
          repeat: -1,
          duration: 420
        });
      }
    }
  }

  private clearHint(): void {
    if (this.hintTween) {
      this.hintTween.stop();
      this.hintTween = null;
    }
    if (this.activeHint) {
      const { from, to } = this.activeHint.move;
      for (const p of [from, to]) {
        const id = this.board?.grid[p.row]?.[p.col]?.piece?.id;
        if (id) this.pieceViews.get(id)?.setScale(1);
      }
      this.activeHint = null;
    }
    this.hintGfx?.clear();
  }

  private pulseMagicCircle(tint: number): void {
    if (!this.magicCircle || this.services.saveData.settings.reducedMotion) return;
    this.magicCircle.setTint(tint);
    this.tweens.add({
      targets: this.magicCircle,
      alpha: 0.78,
      scale: 1.05,
      yoyo: true,
      duration: 220,
      onComplete: () => {
        if (!this.sceneDisposed) {
          this.magicCircle?.setScale(1);
          this.applyAtmosphereTheme();
        }
      }
    });
  }

  private triggerImpactJuice(hitStopMs: number, shakeMs: number, shakeIntensity: number): void {
    if (this.services.saveData.settings.reducedMotion) return;
    this.cameras.main.shake(shakeMs, shakeIntensity);
    if (hitStopMs > 0) {
      this.tweens.pauseAll();
      const timer = this.time.delayedCall(hitStopMs, () => {
        if (!this.sceneDisposed) this.tweens.resumeAll();
      });
      this.activeTimers.push(timer);
    }
  }

  private openStoryDialogue(dialogueKey: string, onDone?: () => void): void {
    const dialogue = STORY_DIALOGUES[dialogueKey];
    if (!dialogue) {
      onDone?.();
      return;
    }
    if (dialogueKey === 'w4_mother_final_whisper') {
      WorldStateSystem.evaluateMotherTruthAtW4L4(this.services.saveData);
      this.services.saveSystem.save(this.services.saveData);
    }
    this.appState = 'STORY_DIALOGUE';
    this.overlayMode = 'story';
    this.storyOverlay.show(dialogue, () => {
      this.appState = 'PLAYING_MATCH3';
      this.overlayMode = 'none';
      onDone?.();
    });
  }

  private setOverlayMode(mode: Match3OverlayMode): void {
    this.overlayMode = mode;
    if (mode === 'none') {
      this.hud.clearStatusModal();
      this.appState = 'PLAYING_MATCH3';
      this.juice.resetIdle();
      return;
    }
    if (mode === 'paused' || mode === 'level_complete' || mode === 'stage_collapse' || mode === 'game_over_silent') {
      const hasNextStage = getNextCampaignNode(this.currentLevel.id) !== null;
      this.hud.showStatusModal(mode, hasNextStage);
    }
  }

  private syncHud(): void {
    if (!this.hud) return;
    const { saveData, vitals, story, spellLog, audio } = this.services;
    const isSilent = this.eternalMode === 'silent_empty' || story.isPermanentDeath();
    const portraitKey = story.getPortraitKey({
      curseTriggered: saveData.curseTriggered,
      endingId:
        this.eternalMode === 'rosy_dream'
          ? 'ending_rosy_delusion'
          : isSilent
            ? 'ending_death_silent'
            : null,
      fatigue: vitals.getState().fatigue,
      hp: vitals.getState().hp
    });

    const activeCompanions = CompanionSystem.getActiveCompanionsForWorld(
      saveData.worldState,
      this.currentWorld.worldId
    );
    const repairingCurrentActive =
      this.currentWorld.worldId >= 3 &&
      activeCompanions.length >= 2 &&
      CompanionSystem.isRepairingCurrentAvailable(WorldStateSystem.buildEvalContext(saveData));

    this.hud.update({
      worldId: this.currentWorld.worldId,
      levelId: this.currentLevel.id,
      eternalMode: this.eternalMode,
      movesLeft: this.movesLeft,
      score: this.score,
      goals: this.computeGoalProgress(),
      vitals: vitals.getState(),
      lowMana: vitals.isLowMana(),
      portraitKey,
      portraitCrackLevel: story.getPortraitCrackLevel(),
      unlockedLevelIds: saveData.unlockedLevelIds,
      altarSlots: this.magicEngine.getAltarSlots(),
      discoveredSpellsCount: spellLog.getDiscoveredCount(),
      totalSpellsCount: spellLog.getTotalRulesCount(),
      curseTriggered: saveData.curseTriggered,
      isSilentRuin: isSilent,
      muted: audio.isAllMuted(),
      activeCompanions,
      repairingCurrentActive
    });
  }

  private readonly handleUseElixir = (): void => {
    this.services.audio.unlock();
    const res = this.services.vitals.useElixir();
    if (!res.used) return;

    this.services.audio.playAmplifyChord();
    this.services.saveSystem.save(this.services.saveData);
    this.hud.showBark(LIVE_LINES.elixirUsed[0], false, 3500);
    if (this.overlayMode === 'stage_collapse') {
      this.instantRestartLevel();
    } else {
      this.syncHud();
    }
  };

  private readonly handleOpenSpellLog = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    if (this.storyOverlay.isOpen()) return;
    this.hud.clearStatusModal();
    this.overlayMode = 'spell_log';
    this.spellLogModal.openSpellLog(() => {
      this.setOverlayMode('none');
    }, this.services.saveData);
  };

  private readonly handleToggleLanguage = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    const nextLang = this.services.i18n.toggleLanguage();
    this.services.saveData.language = nextLang;
    this.services.saveSystem.save(this.services.saveData);
  };

  private readonly handleToggleMute = (): void => {
    this.services.audio.unlock();
    const nextMuted = !this.services.audio.isAllMuted();
    this.services.audio.setAllMuted(nextMuted);
    this.services.saveData.settings.mutedSfx = nextMuted;
    this.services.saveData.settings.mutedMusic = nextMuted;
    this.services.saveSystem.save(this.services.saveData);
    if (!nextMuted) this.services.audio.playUiClick();
    this.syncHud();
  };

  private readonly handleOpenSettings = (): void => {
    this.services.audio.unlock();
    this.services.audio.playUiClick();
    if (this.storyOverlay.isOpen()) return;
    this.hud.clearStatusModal();
    this.overlayMode = 'settings';
    this.spellLogModal.openSettings(this.services.saveData, {
      onClose: () => this.setOverlayMode('none'),
      onToggleLanguage: this.handleToggleLanguage,
      onToggleMuteSfx: () => {
        const next = !this.services.saveData.settings.mutedSfx;
        this.services.saveData.settings.mutedSfx = next;
        this.services.audio.setMuteSfx(next);
        this.services.saveSystem.save(this.services.saveData);
        this.syncHud();
      },
      onToggleMuteMusic: () => {
        const next = !this.services.saveData.settings.mutedMusic;
        this.services.saveData.settings.mutedMusic = next;
        this.services.audio.setMuteMusic(next);
        this.services.saveSystem.save(this.services.saveData);
        this.syncHud();
      },
      onToggleReducedMotion: () => {
        this.services.saveData.settings.reducedMotion = !this.services.saveData.settings.reducedMotion;
        this.services.saveSystem.save(this.services.saveData);
      },
      onJumpLevel: (levelId: string) => {
        this.eternalMode = 'none';
        this.silentContinueMode = false;
        const resolved = this.resolveCampaignMatch3Level(levelId);
        if (!this.services.saveData.unlockedLevelIds.includes(resolved.level.id)) {
          this.services.saveData.unlockedLevelIds.push(resolved.level.id);
        }
        this.startLevelState(resolved.world, resolved.level, true);
      },
      onSimulate24h: () => {
        const v = this.services.vitals.getState();
        // Ensure meaningful visible exhaustion if player hasn't played yet in lab test
        if (v.fatigue < 85) {
          v.fatigue = 90;
          v.hp = Math.min(v.hp, 45);
        }
        const now = Date.now();
        v.lastSessionAt = now - 24 * 3_600_000;
        const recovery = this.services.vitals.applyOfflineRecovery(now, { bypassClockGuard: true });
        this.services.saveSystem.save(this.services.saveData);
        this.setOverlayMode('none');
        this.syncHud();
        this.hud.showBark(
          recovery.isStillExhaustedNextDay
            ? LIVE_LINES.nextDayStillTired[0]
            : LIVE_LINES.nextDayStillTired[1],
          false,
          4200
        );
      },
      onToggleBloodDebug: () => {
        const next = !this.services.saveData.bloodDebugEnabled;
        this.services.saveData.bloodDebugEnabled = next;
        this.spawner.setBloodDebugEnabled(next);
        if (next) {
          this.board.injectBloodSigils(6);
          this.rebuildBoardSprites();
        }
        this.services.saveSystem.save(this.services.saveData);
        this.syncHud();
      },
      onOpenWorldMap: () => {
        this.scene.start('WorldMapScene');
      },
      onOpenChoice: (choiceLevelId: string) => {
        this.openChapterChoice(choiceLevelId);
      },
      onLaunchMiniGame: (mgId) => {
        this.launchMiniGame(mgId, 'story_choice', mgId.replace('_mg1', '_choice'));
      },
      onPreviewEnding: (endingId: EndingId) => {
        this.scene.start('EndingScene', { endingId, isPreview: true });
      },
      onResetSave: () => this.handleResetSave()
    });
  };

  private handleResetSave(): void {
    const fresh = this.services.saveSystem.reset(Date.now());
    this.services.saveData = fresh;
    this.services.i18n.setLanguage(fresh.language);
    this.services.audio.stopAll();
    this.scene.start('BootScene');
  }

  public isMapHallOrUnsubmittedChoiceActive(): boolean {
    return (
      this.inMapHallOrChoiceGate &&
      (Boolean(this.storyOverlay?.isOpen()) || this.storyChoiceOverlay?.getMode() === 'choice')
    );
  }

  /**
   * Unwinds from Map Hall / unsubmitted choice gate cleanly back to WorldMapScene
   * WITHOUT firing story finish callbacks or leaving any half-recorded decision.
   */
  public abortMapHallAndReturnToWorldMap(): void {
    this.inMapHallOrChoiceGate = false;
    this.storyOverlay?.close(false);
    this.storyChoiceOverlay?.close();
    this.setOverlayMode('none');
    this.scene.start('WorldMapScene');
  }

  public hasOpenPopupModal(): boolean {
    return (
      Boolean(this.spellLogModal?.isOpen()) ||
      Boolean(this.storyChoiceOverlay?.isOpen()) ||
      Boolean(this.storyOverlay?.isOpen())
    );
  }

  public closeTopPopupForBack(): boolean {
    if (this.spellLogModal?.isOpen()) {
      this.spellLogModal.close();
      this.setOverlayMode('none');
      return true;
    }
    if (this.storyChoiceOverlay?.isOpen()) {
      this.storyChoiceOverlay.close();
      this.setOverlayMode('none');
      return true;
    }
    if (this.storyOverlay?.isOpen()) {
      this.storyOverlay.close(true);
      return true;
    }
    return false;
  }

  public isPausedOrStatusModal(): boolean {
    return this.overlayMode !== 'none';
  }

  public pauseForBackButton(): void {
    if (this.overlayMode === 'none') {
      this.setOverlayMode('paused');
    }
  }

  private tweenTo(
    target: Phaser.GameObjects.Container | Phaser.GameObjects.Image,
    x: number,
    y: number,
    duration: number,
    ease: string
  ): Promise<void> {
    if (this.sceneDisposed) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      this.tweens.add({
        targets: target,
        x,
        y,
        duration,
        ease,
        onComplete: done,
        onStop: done
      });
    });
  }

  private delay(ms: number): Promise<void> {
    if (this.sceneDisposed) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = this.time.delayedCall(ms, () => {
        this.activeTimers = this.activeTimers.filter((t) => t !== timer);
        resolve();
      });
      this.activeTimers.push(timer);
    });
  }

  private clearTimersAndTweens(): void {
    for (const t of this.activeTimers) {
      t.remove(false);
    }
    this.activeTimers = [];
    this.tweens.killAll();
  }

  private cleanup(): void {
    this.sceneDisposed = true;
    this.inMapHallOrChoiceGate = false;
    this.clearTimersAndTweens();
    this.clearHint();

    this.input.off('pointerdown', this.onPointerDown, this);
    this.input.off('pointermove', this.onPointerMove, this);
    this.input.off('pointerup', this.onPointerUp, this);
    this.input.keyboard?.off('keydown', this.onKeyDown, this);

    if (this.unsubscribeI18n) {
      this.unsubscribeI18n();
      this.unsubscribeI18n = null;
    }

    if (this.butterflySprite) {
      this.butterflySprite.destroy();
      this.butterflySprite = null;
    }
    if (this.shadowHaloGfx) {
      this.shadowHaloGfx.destroy();
      this.shadowHaloGfx = null;
    }

    for (const c of this.pieceViews.values()) c.destroy();
    this.pieceViews.clear();
    for (const ov of this.crimsonOverlayViews.values()) ov.destroy();
    this.crimsonOverlayViews.clear();
    for (const img of this.obstacleViews.values()) img.destroy();
    this.obstacleViews.clear();

    this.storyOverlay?.close(false);
    this.storyChoiceOverlay?.close();
    this.spellLogModal?.close();
    this.hud?.destroy();
  }
}
