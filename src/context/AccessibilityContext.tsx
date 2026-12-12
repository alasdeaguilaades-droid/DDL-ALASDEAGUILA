import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

export const FONT_SCALE_STEPS = [100, 115, 130, 145, 160] as const;
const FONT_SCALE_STORAGE_KEY = 'ddl_font_scale_pct';
const TOUCH_READ_STORAGE_KEY = 'ddl_touch_to_read';

interface AccessibilityContextValue {
  fontScalePct: number;
  minFontScale: number;
  maxFontScale: number;
  canDecreaseFont: boolean;
  canIncreaseFont: boolean;
  increaseFontScale: () => void;
  decreaseFontScale: () => void;
  resetFontScale: () => void;
  speechSupported: boolean;
  isSpeaking: boolean;
  touchToRead: boolean;
  toggleTouchToRead: () => void;
  speakText: (text: string) => void;
  stopSpeaking: () => void;
  readScreenOptions: (contextLabel?: string) => void;
}

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null);

function loadStoredFontScale(): number {
  if (typeof window === 'undefined') return 100;
  try {
    const raw = Number(window.localStorage.getItem(FONT_SCALE_STORAGE_KEY));
    if (FONT_SCALE_STEPS.includes(raw as (typeof FONT_SCALE_STEPS)[number])) {
      return raw;
    }
  } catch {
    // Ignore storage failures
  }
  return 100;
}

function loadStoredTouchToRead(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(TOUCH_READ_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function pickBestSpanishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  const preferredLangs = ['es-gt', 'es-mx', 'es-419', 'es-us', 'es-es'];
  for (const lang of preferredLangs) {
    const match = voices.find((v) => v.lang.toLowerCase() === lang);
    if (match) return match;
  }
  return voices.find((v) => v.lang.toLowerCase().startsWith('es')) || null;
}

function extractReadableLabel(el: Element): string {
  const aria = el.getAttribute('aria-label')?.trim();
  if (aria) return aria;
  if (el instanceof HTMLSelectElement) {
    const selected = el.options[el.selectedIndex]?.text?.trim();
    return selected ? `Selector: ${selected}` : '';
  }
  if (el instanceof HTMLInputElement) {
    const placeholder = el.placeholder?.trim();
    const val = el.value?.trim();
    if (val) return val;
    if (placeholder) return placeholder;
  }
  const text = (el instanceof HTMLElement ? el.innerText : el.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length >= 2) return text.slice(0, 120);
  const title = el.getAttribute('title')?.trim();
  return title || '';
}

function isElementVisible(el: Element): boolean {
  if (!(el instanceof HTMLElement)) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

export const AccessibilityProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [fontScalePct, setFontScalePct] = useState<number>(() => loadStoredFontScale());
  const [touchToRead, setTouchToRead] = useState<boolean>(() => loadStoredTouchToRead());
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const lastTouchSpokenRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const speechSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  // Apply font scale globally via root html element (scales all Tailwind rem units uniformly)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.fontSize = `${fontScalePct}%`;
    try {
      window.localStorage.setItem(FONT_SCALE_STORAGE_KEY, String(fontScalePct));
    } catch {
      // Ignore storage failures
    }
  }, [fontScalePct]);

  useEffect(() => {
    try {
      window.localStorage.setItem(TOUCH_READ_STORAGE_KEY, String(touchToRead));
    } catch {
      // Ignore storage failures
    }
  }, [touchToRead]);

  // Load available SpeechSynthesis voices
  useEffect(() => {
    if (!speechSupported) return;
    const updateVoices = () => {
      try {
        setVoices(window.speechSynthesis.getVoices());
      } catch {
        setVoices([]);
      }
    };
    updateVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', updateVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', updateVoices);
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [speechSupported]);

  const stopSpeaking = useCallback(() => {
    if (!speechSupported) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel errors
    }
    setIsSpeaking(false);
  }, [speechSupported]);

  const speakText = useCallback(
    (rawText: string) => {
      if (!speechSupported) return;
      const clean = rawText.replace(/\s+/g, ' ').trim();
      if (!clean) return;

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean);
        const spanishVoice = pickBestSpanishVoice(voices);
        if (spanishVoice) {
          utterance.voice = spanishVoice;
          utterance.lang = spanishVoice.lang;
        } else {
          utterance.lang = 'es-ES';
        }
        utterance.rate = 0.94;
        utterance.pitch = 1;
        utterance.onstart = () => setIsSpeaking(true);
        utterance.onend = () => setIsSpeaking(false);
        utterance.onerror = () => setIsSpeaking(false);
        setIsSpeaking(true);
        window.speechSynthesis.speak(utterance);
      } catch {
        setIsSpeaking(false);
      }
    },
    [speechSupported, voices]
  );

  // Touch-to-read listener: speaks any interactive button, tab, link, or field focused/tapped
  useEffect(() => {
    if (!touchToRead || !speechSupported || typeof document === 'undefined') return;

    const handleInteractiveRead = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest('[data-a11y-silent="true"]')) return;

      const interactive = target.closest(
        'button, [role="tab"], a, select, input, textarea, label, h1, h2'
      );
      if (!interactive) return;

      const label = extractReadableLabel(interactive);
      if (!label) return;

      const now = Date.now();
      if (
        lastTouchSpokenRef.current.text === label &&
        now - lastTouchSpokenRef.current.at < 900
      ) {
        return;
      }
      lastTouchSpokenRef.current = { text: label, at: now };
      speakText(label);
    };

    document.addEventListener('click', handleInteractiveRead, true);
    document.addEventListener('focusin', handleInteractiveRead, true);
    return () => {
      document.removeEventListener('click', handleInteractiveRead, true);
      document.removeEventListener('focusin', handleInteractiveRead, true);
    };
  }, [touchToRead, speechSupported, speakText]);

  const readScreenOptions = useCallback(
    (contextLabel?: string) => {
      if (!speechSupported || typeof document === 'undefined') return;
      if (isSpeaking) {
        stopSpeaking();
        return;
      }

      const headingEl = Array.from(document.querySelectorAll('h1, h2')).find(isElementVisible);
      const screenTitle =
        contextLabel?.trim() ||
        (headingEl ? extractReadableLabel(headingEl) : '') ||
        'Plataforma DDL Alas de Águila';

      const navLabels: string[] = [];
      const seenNav = new Set<string>();
      document.querySelectorAll('nav button, [role="tablist"] [role="tab"]').forEach((el) => {
        if (!isElementVisible(el) || el.closest('[data-a11y-control="true"]')) return;
        const label = extractReadableLabel(el);
        if (label.length >= 2 && !seenNav.has(label.toLowerCase())) {
          seenNav.add(label.toLowerCase());
          navLabels.push(label);
        }
      });

      const actionLabels: string[] = [];
      const seenActions = new Set<string>(seenNav);
      document
        .querySelectorAll('main button, main a, main select, form button, header button')
        .forEach((el) => {
          if (!isElementVisible(el) || el.closest('[data-a11y-control="true"]')) return;
          if (el instanceof HTMLButtonElement && el.disabled) return;
          const label = extractReadableLabel(el);
          if (
            label.length >= 2 &&
            !['+', '-', '✕', 'OK'].includes(label) &&
            !seenActions.has(label.toLowerCase())
          ) {
            seenActions.add(label.toLowerCase());
            actionLabels.push(label);
          }
        });

      const parts: string[] = [`Estás en ${screenTitle}.`];
      if (navLabels.length > 0) {
        parts.push(`Menú principal: ${navLabels.slice(0, 12).join(', ')}.`);
      }
      if (actionLabels.length > 0) {
        parts.push(`Opciones disponibles en pantalla: ${actionLabels.slice(0, 14).join(', ')}.`);
      }
      if (!touchToRead) {
        parts.push('Si activas el botón Al tocar, escucharás cada opción al seleccionarla.');
      }

      speakText(parts.join(' '));
    },
    [speechSupported, isSpeaking, stopSpeaking, touchToRead, speakText]
  );

  const toggleTouchToRead = useCallback(() => {
    setTouchToRead((prev) => {
      const next = !prev;
      if (next) {
        speakText(
          'Modo escuchar al tocar activado. Toca cualquier botón u opción para escucharlo.'
        );
      } else {
        stopSpeaking();
      }
      return next;
    });
  }, [speakText, stopSpeaking]);

  const currentIdx = FONT_SCALE_STEPS.indexOf(
    fontScalePct as (typeof FONT_SCALE_STEPS)[number]
  );
  const canDecreaseFont = currentIdx > 0;
  const canIncreaseFont = currentIdx >= 0 && currentIdx < FONT_SCALE_STEPS.length - 1;

  const increaseFontScale = useCallback(() => {
    setFontScalePct((prev) => {
      const idx = FONT_SCALE_STEPS.indexOf(prev as (typeof FONT_SCALE_STEPS)[number]);
      if (idx === -1) return FONT_SCALE_STEPS[1];
      return FONT_SCALE_STEPS[Math.min(FONT_SCALE_STEPS.length - 1, idx + 1)];
    });
  }, []);

  const decreaseFontScale = useCallback(() => {
    setFontScalePct((prev) => {
      const idx = FONT_SCALE_STEPS.indexOf(prev as (typeof FONT_SCALE_STEPS)[number]);
      if (idx === -1) return FONT_SCALE_STEPS[0];
      return FONT_SCALE_STEPS[Math.max(0, idx - 1)];
    });
  }, []);

  const resetFontScale = useCallback(() => {
    setFontScalePct(100);
  }, []);

  const value = useMemo<AccessibilityContextValue>(
    () => ({
      fontScalePct,
      minFontScale: FONT_SCALE_STEPS[0],
      maxFontScale: FONT_SCALE_STEPS[FONT_SCALE_STEPS.length - 1],
      canDecreaseFont,
      canIncreaseFont,
      increaseFontScale,
      decreaseFontScale,
      resetFontScale,
      speechSupported,
      isSpeaking,
      touchToRead,
      toggleTouchToRead,
      speakText,
      stopSpeaking,
      readScreenOptions,
    }),
    [
      fontScalePct,
      canDecreaseFont,
      canIncreaseFont,
      increaseFontScale,
      decreaseFontScale,
      resetFontScale,
      speechSupported,
      isSpeaking,
      touchToRead,
      toggleTouchToRead,
      speakText,
      stopSpeaking,
      readScreenOptions,
    ]
  );

  return <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>;
};

export function useAccessibility(): AccessibilityContextValue {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) {
    throw new Error('useAccessibility debe usarse dentro de AccessibilityProvider.');
  }
  return ctx;
}
