import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type Phaser from 'phaser';
import { REGISTRY_SERVICES_KEY } from '../config/balance';
import type { BaseMiniGameScene } from '../minigames/BaseMiniGameScene';
import type { GameRuntimeServices } from '../scenes/BootScene';
import type { Match3Scene } from '../scenes/Match3Scene';
import type { TitleScene } from '../scenes/TitleScene';
import type { WorldMapScene } from '../scenes/WorldMapScene';

export type ActiveBackSceneKind =
  | 'TitleScene'
  | 'WorldMapScene'
  | 'EndingScene'
  | 'Match3Scene'
  | 'MiniGame'
  | 'Other';

export interface BackNavigationContext {
  activeScene: ActiveBackSceneKind;
  hasOpenModal: boolean;
  isPaused: boolean;
  /**
   * True when Match3Scene is showing the Map Hall dialogue or an unsubmitted Chapter Choice
   * gate: Android Back unwinds cleanly to WorldMapScene WITHOUT leaving a half-recorded decision.
   */
  isMapHallOrChoiceActive?: boolean;
}

export type BackNavigationAction =
  | 'close_modal'
  | 'pause_game'
  | 'go_world_map'
  | 'go_title'
  | 'show_exit_toast'
  | 'exit_app'
  | 'noop';

export interface BackPressState {
  lastTitleBackPressMs: number;
}

export const DOUBLE_BACK_EXIT_WINDOW_MS = 2000;

/**
 * Pure deterministic Android back-button decision function:
 * 1. Open popup/modal/OTA banner -> close modal first
 * 2. Match3Scene or MiniGame -> pause if playing; return to WorldMapScene if already paused
 * 3. WorldMapScene or EndingScene -> return to TitleScene
 * 4. TitleScene -> 2 presses within 2000ms exits app; 1st press shows bilingual exit toast
 */
export function decideBackAction(
  ctx: BackNavigationContext,
  state: BackPressState,
  nowMs: number
): { action: BackNavigationAction; nextState: BackPressState } {
  if (ctx.activeScene === 'Match3Scene' && ctx.isMapHallOrChoiceActive) {
    return {
      action: 'go_world_map',
      nextState: { lastTitleBackPressMs: 0 }
    };
  }

  if (ctx.hasOpenModal) {
    return {
      action: 'close_modal',
      nextState: { lastTitleBackPressMs: 0 }
    };
  }

  if (ctx.activeScene === 'Match3Scene' || ctx.activeScene === 'MiniGame') {
    return {
      action: ctx.isPaused ? 'go_world_map' : 'pause_game',
      nextState: { lastTitleBackPressMs: 0 }
    };
  }

  if (ctx.activeScene === 'WorldMapScene' || ctx.activeScene === 'EndingScene') {
    return {
      action: 'go_title',
      nextState: { lastTitleBackPressMs: 0 }
    };
  }

  if (ctx.activeScene === 'TitleScene') {
    const withinWindow =
      state.lastTitleBackPressMs > 0 &&
      nowMs >= state.lastTitleBackPressMs &&
      nowMs - state.lastTitleBackPressMs <= DOUBLE_BACK_EXIT_WINDOW_MS;

    if (withinWindow) {
      return {
        action: 'exit_app',
        nextState: { lastTitleBackPressMs: 0 }
      };
    }

    return {
      action: 'show_exit_toast',
      nextState: { lastTitleBackPressMs: nowMs }
    };
  }

  return {
    action: 'noop',
    nextState: { lastTitleBackPressMs: 0 }
  };
}

const MINIGAME_KEYS = [
  'ProtectDrawScene',
  'DigPathScene',
  'TangledChainsScene',
  'MirrorTrapScene'
] as const;

export function installNativeBackButtonHandler(game: Phaser.Game): void {
  if (!Capacitor.isNativePlatform()) {
    return;
  }

  let pressState: BackPressState = { lastTitleBackPressMs: 0 };

  void App.addListener('backButton', () => {
    const services = game.registry.get(REGISTRY_SERVICES_KEY) as GameRuntimeServices | undefined;
    const hasOtaBanner = Boolean(services?.otaUpdater.hasOpenBanner());

    let activeScene: ActiveBackSceneKind = 'Other';
    let hasSceneModal = false;
    let isPaused = false;
    let isMapHallOrChoiceActive = false;
    let activeMiniGame: BaseMiniGameScene | null = null;

    if (game.scene.isActive('Match3Scene')) {
      activeScene = 'Match3Scene';
      const m3 = game.scene.getScene('Match3Scene') as Match3Scene;
      isMapHallOrChoiceActive = m3.isMapHallOrUnsubmittedChoiceActive();
      hasSceneModal = !isMapHallOrChoiceActive && m3.hasOpenPopupModal();
      isPaused = m3.isPausedOrStatusModal();
    } else if (game.scene.isActive('WorldMapScene')) {
      activeScene = 'WorldMapScene';
      const wm = game.scene.getScene('WorldMapScene') as WorldMapScene;
      hasSceneModal = wm.hasOpenModal();
    } else if (game.scene.isActive('EndingScene')) {
      activeScene = 'EndingScene';
    } else if (game.scene.isActive('TitleScene')) {
      activeScene = 'TitleScene';
    } else {
      for (const key of MINIGAME_KEYS) {
        if (game.scene.isActive(key)) {
          activeScene = 'MiniGame';
          activeMiniGame = game.scene.getScene(key) as BaseMiniGameScene;
          isPaused = activeMiniGame.isGameplayPausedOrModal();
          break;
        }
      }
    }

    const decision = decideBackAction(
      {
        activeScene,
        hasOpenModal: hasOtaBanner || hasSceneModal,
        isPaused,
        isMapHallOrChoiceActive
      },
      pressState,
      Date.now()
    );
    pressState = decision.nextState;

    switch (decision.action) {
      case 'close_modal': {
        if (hasOtaBanner) {
          services?.otaUpdater.dismissBanner();
          return;
        }
        if (activeScene === 'Match3Scene') {
          const m3 = game.scene.getScene('Match3Scene') as Match3Scene;
          if (!m3.closeTopPopupForBack()) {
            m3.scene.start('WorldMapScene');
          }
          return;
        }
        if (activeScene === 'WorldMapScene') {
          const wm = game.scene.getScene('WorldMapScene') as WorldMapScene;
          wm.closeOpenModal();
        }
        return;
      }
      case 'pause_game': {
        if (activeScene === 'Match3Scene') {
          const m3 = game.scene.getScene('Match3Scene') as Match3Scene;
          m3.pauseForBackButton();
        } else if (activeMiniGame) {
          activeMiniGame.pauseForBackButton();
        }
        return;
      }
      case 'go_world_map': {
        if (activeScene === 'Match3Scene') {
          const m3 = game.scene.getScene('Match3Scene') as Match3Scene;
          m3.abortMapHallAndReturnToWorldMap();
        } else if (activeMiniGame) {
          activeMiniGame.scene.start('WorldMapScene');
        }
        return;
      }
      case 'go_title': {
        if (activeScene === 'WorldMapScene') {
          game.scene.getScene('WorldMapScene').scene.start('TitleScene');
        } else if (activeScene === 'EndingScene') {
          game.scene.getScene('EndingScene').scene.start('TitleScene');
        }
        return;
      }
      case 'show_exit_toast': {
        if (game.scene.isActive('TitleScene')) {
          const ts = game.scene.getScene('TitleScene') as TitleScene;
          ts.showExitBackToast();
        }
        return;
      }
      case 'exit_app': {
        void App.exitApp();
        return;
      }
      case 'noop':
        return;
    }
  });
}
