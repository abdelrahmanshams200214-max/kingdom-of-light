import { DEFAULT_LANGUAGE, UI_LABELS } from '../config/balance';
import type { Language, LocalizedText, TextDirection, UiLabels } from '../types/gameTypes';

export type LanguageChangeListener = (language: Language, dir: TextDirection) => void;

export class I18nSystem {
  private language: Language;
  private readonly listeners = new Set<LanguageChangeListener>();
  private readonly syncDom: boolean;

  constructor(initialLanguage: Language = DEFAULT_LANGUAGE, syncDom = true) {
    this.language = initialLanguage === 'en' ? 'en' : 'ar';
    this.syncDom = syncDom;
    if (this.syncDom) {
      this.applyDocumentDirection();
    }
  }

  public getLanguage(): Language {
    return this.language;
  }

  public getDirection(): TextDirection {
    return this.language === 'ar' ? 'rtl' : 'ltr';
  }

  public isRtl(): boolean {
    return this.language === 'ar';
  }

  public setLanguage(language: Language): void {
    const normalized: Language = language === 'en' ? 'en' : 'ar';
    if (normalized === this.language) {
      if (this.syncDom) {
        this.applyDocumentDirection();
      }
      return;
    }

    this.language = normalized;
    if (this.syncDom) {
      this.applyDocumentDirection();
    }

    const dir = this.getDirection();
    for (const listener of this.listeners) {
      listener(this.language, dir);
    }
  }

  public toggleLanguage(): Language {
    const next: Language = this.language === 'ar' ? 'en' : 'ar';
    this.setLanguage(next);
    return next;
  }

  public t(localized: LocalizedText): string {
    return localized[this.language];
  }

  public label<K extends keyof UiLabels>(key: K): string {
    return UI_LABELS[key][this.language];
  }

  public subscribe(listener: LanguageChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public clearListeners(): void {
    this.listeners.clear();
  }

  private applyDocumentDirection(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = this.language;
      document.documentElement.dir = this.getDirection();
    }
  }
}
