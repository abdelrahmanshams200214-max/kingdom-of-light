import type { I18nSystem } from '../core/I18nSystem';
import type { PortraitKey, StoryDialogue } from '../types/gameTypes';

export class StoryOverlay {
  private readonly host: HTMLElement;
  private readonly i18n: I18nSystem;
  private readonly portraitIcons: Record<PortraitKey, string>;
  private readonly isReducedMotion: () => boolean;

  private backdropEl: HTMLDivElement | null = null;
  private speakerEl: HTMLDivElement | null = null;
  private textEl: HTMLParagraphElement | null = null;
  private nextBtn: HTMLButtonElement | null = null;
  private skipBtn: HTMLButtonElement | null = null;

  private currentDialogue: StoryDialogue | null = null;
  private lineIndex = 0;
  private charIndex = 0;
  private typingComplete = false;
  private typeTimer: ReturnType<typeof setInterval> | null = null;
  private onFinishCallback: (() => void) | null = null;

  constructor(
    host: HTMLElement,
    i18n: I18nSystem,
    portraitIcons: Record<PortraitKey, string>,
    isReducedMotion: () => boolean
  ) {
    this.host = host;
    this.i18n = i18n;
    this.portraitIcons = portraitIcons;
    this.isReducedMotion = isReducedMotion;
  }

  public isOpen(): boolean {
    return this.backdropEl !== null;
  }

  public show(
    dialogue: StoryDialogue,
    onFinish: () => void,
    options?: { sceneMode?: string }
  ): void {
    this.close(false);
    this.currentDialogue = dialogue;
    this.lineIndex = 0;
    this.onFinishCallback = onFinish;

    const isWhisper = Boolean(dialogue.isWhisper || dialogue.whisper);

    const backdrop = document.createElement('div');
    backdrop.id = 'story-overlay';
    backdrop.dataset.whisper = String(isWhisper);
    if (options?.sceneMode) {
      backdrop.dataset.sceneMode = options.sceneMode;
    }
    const initialSpeaker = dialogue.lines[0]?.speaker ?? dialogue.speaker;
    backdrop.dataset.speaker = this.i18n.t(initialSpeaker);
    backdrop.className = 'kol-story-backdrop';
    this.backdropEl = backdrop;

    const box = document.createElement('div');
    box.className = `kol-story-box${isWhisper ? ' is-whisper' : ''}`;

    const top = document.createElement('div');
    top.className = 'kol-story-top';

    const portraitBox = document.createElement('div');
    portraitBox.className = 'kol-portrait-box';
    const img = document.createElement('img');
    img.className = 'kol-portrait-img';
    img.src = this.portraitIcons[dialogue.portrait];
    img.alt = dialogue.portrait;
    portraitBox.append(img);

    const speaker = document.createElement('div');
    speaker.className = 'kol-story-speaker';
    this.speakerEl = speaker;

    top.append(portraitBox, speaker);

    const text = document.createElement('p');
    text.className = `kol-story-text${isWhisper ? ' whisper-tremor' : ''}`;
    text.addEventListener('click', this.handleAdvanceOrComplete);
    this.textEl = text;

    const actions = document.createElement('div');
    actions.className = 'kol-story-actions';

    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.id = 'btn-story-skip';
    skipBtn.className = 'kol-action-btn';
    skipBtn.addEventListener('click', this.handleSkip);
    this.skipBtn = skipBtn;

    const nextBtn = document.createElement('button');
    nextBtn.type = 'button';
    nextBtn.id = 'btn-story-next';
    nextBtn.className = 'kol-action-btn is-active';
    nextBtn.addEventListener('click', this.handleAdvanceOrComplete);
    this.nextBtn = nextBtn;

    actions.append(skipBtn, nextBtn);
    box.append(top, text, actions);
    backdrop.append(box);
    this.host.append(backdrop);

    this.refreshHeaders();
    this.startCurrentLine();
  }

  public refreshLocalization(): void {
    if (!this.currentDialogue || !this.backdropEl) return;
    this.refreshHeaders();
    this.finishTypingImmediately();
  }

  public close(invokeCallback = false): void {
    if (this.typeTimer !== null) {
      clearInterval(this.typeTimer);
      this.typeTimer = null;
    }

    this.textEl?.removeEventListener('click', this.handleAdvanceOrComplete);
    this.nextBtn?.removeEventListener('click', this.handleAdvanceOrComplete);
    this.skipBtn?.removeEventListener('click', this.handleSkip);

    this.backdropEl?.remove();
    this.backdropEl = null;
    this.speakerEl = null;
    this.textEl = null;
    this.nextBtn = null;
    this.skipBtn = null;
    this.currentDialogue = null;

    const cb = this.onFinishCallback;
    this.onFinishCallback = null;
    if (invokeCallback && cb) {
      cb();
    }
  }

  private refreshHeaders(): void {
    if (!this.currentDialogue) return;
    const activeLine = this.currentDialogue.lines[this.lineIndex];
    const activeSpeaker = activeLine?.speaker ?? this.currentDialogue.speaker;
    const speakerText = this.i18n.t(activeSpeaker);

    if (this.backdropEl) {
      this.backdropEl.dataset.speaker = speakerText;
      this.backdropEl.dataset.lineIndex = String(this.lineIndex);
    }
    if (this.speakerEl) {
      this.speakerEl.textContent = speakerText;
    }
    if (this.skipBtn) {
      this.skipBtn.textContent = `${this.i18n.label('skip')} ${this.i18n.isRtl() ? '◄' : '▶'}`;
    }
    if (this.nextBtn) {
      const isLast = this.lineIndex >= this.currentDialogue.lines.length - 1;
      this.nextBtn.textContent = this.i18n.label(isLast ? 'continue' : 'next');
    }
  }

  private startCurrentLine(): void {
    if (!this.currentDialogue || !this.textEl) return;
    if (this.typeTimer !== null) {
      clearInterval(this.typeTimer);
      this.typeTimer = null;
    }

    const fullText = this.i18n.t(this.currentDialogue.lines[this.lineIndex]);
    if (this.isReducedMotion()) {
      this.textEl.textContent = fullText;
      this.typingComplete = true;
      this.refreshHeaders();
      return;
    }

    this.charIndex = 0;
    this.typingComplete = false;
    this.textEl.textContent = '';
    this.refreshHeaders();

    this.typeTimer = setInterval(() => {
      if (!this.textEl || !this.currentDialogue) {
        if (this.typeTimer !== null) clearInterval(this.typeTimer);
        return;
      }
      this.charIndex += 1;
      this.textEl.textContent = fullText.slice(0, this.charIndex);
      if (this.charIndex >= fullText.length) {
        this.finishTypingImmediately();
      }
    }, 22);
  }

  private finishTypingImmediately(): void {
    if (this.typeTimer !== null) {
      clearInterval(this.typeTimer);
      this.typeTimer = null;
    }
    if (!this.currentDialogue || !this.textEl) return;
    this.textEl.textContent = this.i18n.t(this.currentDialogue.lines[this.lineIndex]);
    this.typingComplete = true;
  }

  private readonly handleAdvanceOrComplete = (): void => {
    if (!this.currentDialogue) return;
    if (!this.typingComplete) {
      this.finishTypingImmediately();
      return;
    }
    if (this.lineIndex < this.currentDialogue.lines.length - 1) {
      this.lineIndex += 1;
      this.startCurrentLine();
    } else {
      this.close(true);
    }
  };

  private readonly handleSkip = (): void => {
    this.close(true);
  };
}
