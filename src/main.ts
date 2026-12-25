import '@fontsource/cairo/700.css';
import '@fontsource/cairo/800.css';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/600.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from './config/balance';
import { installNativeBackButtonHandler } from './core/BackButtonHandler';
import type { BaseMiniGameScene } from './minigames/BaseMiniGameScene';
import { DigPathScene } from './minigames/DigPathScene';
import { MirrorTrapScene } from './minigames/MirrorTrapScene';
import { ProtectDrawScene } from './minigames/ProtectDrawScene';
import { TangledChainsScene } from './minigames/TangledChainsScene';
import { BootScene, REGISTRY_SERVICES_KEY, type GameRuntimeServices } from './scenes/BootScene';
import { EndingScene } from './scenes/EndingScene';
import { Match3Scene } from './scenes/Match3Scene';
import { TitleScene } from './scenes/TitleScene';
import { WorldMapScene } from './scenes/WorldMapScene';

const MINIGAME_SCENE_KEYS = [
  'ProtectDrawScene',
  'DigPathScene',
  'TangledChainsScene',
  'MirrorTrapScene'
] as const;

const DPR_CAP = Math.min(window.devicePixelRatio || 1, 2);
document.documentElement.dataset.dprCap = String(DPR_CAP);

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  width: GAME_WIDTH,
  height: GAME_HEIGHT,
  backgroundColor: '#09090B',
  pixelArt: true,
  roundPixels: true,
  antialias: false,
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },
  render: {
    pixelArt: true,
    roundPixels: true,
    antialias: false
  },
  scene: [
    BootScene,
    TitleScene,
    WorldMapScene,
    Match3Scene,
    EndingScene,
    ProtectDrawScene,
    DigPathScene,
    TangledChainsScene,
    MirrorTrapScene
  ]
};

const game = new Phaser.Game(config);
installNativeBackButtonHandler(game);

function persistAndPause(): void {
  const services = game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices | undefined;
  if (!services) return;
  services.saveSystem.touchSessionTimestamp(services.saveData, Date.now());
  services.audio.pauseForVisibility();
  if (game.scene.isActive('WorldMapScene')) {
    const wm = game.scene.getScene('WorldMapScene') as WorldMapScene | undefined;
    wm?.pauseFromVisibility();
  }
  if (game.scene.isActive('EndingScene')) {
    const end = game.scene.getScene('EndingScene') as EndingScene | undefined;
    end?.pauseFromVisibility();
  }
  if (game.scene.isActive('Match3Scene')) {
    const m3 = game.scene.getScene('Match3Scene') as Match3Scene | undefined;
    m3?.pauseFromVisibility();
  }
  for (const key of MINIGAME_SCENE_KEYS) {
    if (game.scene.isActive(key)) {
      const mg = game.scene.getScene(key) as BaseMiniGameScene | undefined;
      mg?.pauseFromVisibility();
    }
  }
}

function resumeAudioIfVisible(): void {
  if (document.visibilityState !== 'visible') return;
  const services = game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices | undefined;
  if (!services) return;
  services.audio.resumeFromVisibility();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    persistAndPause();
  } else {
    resumeAudioIfVisible();
  }
});

window.addEventListener('blur', persistAndPause);
window.addEventListener('focus', resumeAudioIfVisible);
window.addEventListener('pagehide', persistAndPause);

export { game };
