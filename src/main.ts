import Phaser from 'phaser';
import { GAME_HEIGHT, GAME_WIDTH } from './config/balance';
import { BootScene, REGISTRY_SERVICES_KEY, type GameRuntimeServices } from './scenes/BootScene';
import { TitleScene } from './scenes/TitleScene';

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
  scene: [BootScene, TitleScene]
};

const game = new Phaser.Game(config);

function persistAndPause(): void {
  const services = game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices | undefined;
  if (!services) return;
  services.saveSystem.touchSessionTimestamp(services.saveData, Date.now());
  services.audio.pauseForVisibility();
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
