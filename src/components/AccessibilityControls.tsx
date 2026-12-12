import React from 'react';
import { Ear, Volume2, VolumeX } from 'lucide-react';
import { useAccessibility } from '../context/AccessibilityContext';

interface AccessibilityControlsProps {
  variant?: 'header' | 'dark' | 'card';
  contextLabel?: string;
}

export const AccessibilityControls: React.FC<AccessibilityControlsProps> = ({
  variant = 'header',
  contextLabel,
}) => {
  const {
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
    stopSpeaking,
    readScreenOptions,
  } = useAccessibility();

  const isDark = variant === 'dark';

  const groupClass = isDark
    ? 'inline-flex items-center rounded-lg border border-white/20 bg-white/10 overflow-hidden shrink-0'
    : 'inline-flex items-center rounded-lg border border-slate-300 bg-white overflow-hidden shrink-0';

  const fontBtnClass = isDark
    ? 'px-2 py-1.5 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-40 cursor-pointer'
    : 'px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer';

  const scaleBadgeClass = isDark
    ? 'px-1.5 py-1 text-[11px] font-mono font-semibold tabular-nums text-blue-100 border-x border-white/15 hover:bg-white/10 cursor-pointer'
    : 'px-1.5 py-1 text-[11px] font-mono font-semibold tabular-nums text-slate-800 border-x border-slate-200 hover:bg-slate-50 cursor-pointer';

  return (
    <div
      data-a11y-control="true"
      className={`flex flex-wrap items-center gap-1.5 ${
        variant === 'card' ? 'p-2.5 rounded-lg border border-slate-200 bg-slate-50 justify-between' : ''
      }`}
    >
      {/* Font size scaling controls */}
      <div
        className={groupClass}
        role="group"
        aria-label="Tamaño de letra de la plataforma"
      >
        <button
          type="button"
          disabled={!canDecreaseFont}
          onClick={decreaseFontScale}
          aria-label="Disminuir tamaño de letra"
          title="Disminuir tamaño de letra"
          className={fontBtnClass}
        >
          A-
        </button>
        <button
          type="button"
          onClick={resetFontScale}
          aria-label={`Tamaño de letra actual ${fontScalePct} por ciento. Tocar para restablecer`}
          title="Restablecer tamaño de letra normal (100%)"
          className={scaleBadgeClass}
        >
          {fontScalePct}%
        </button>
        <button
          type="button"
          disabled={!canIncreaseFont}
          onClick={increaseFontScale}
          aria-label="Aumentar tamaño de letra"
          title="Aumentar tamaño de letra"
          className={fontBtnClass}
        >
          A+
        </button>
      </div>

      {/* Audio / Read-aloud options button */}
      {speechSupported && (
        <div className="flex items-center gap-1.5 shrink-0">
          {isSpeaking ? (
            <button
              type="button"
              data-a11y-silent="true"
              onClick={stopSpeaking}
              aria-label="Detener lectura de voz"
              title="Detener voz"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 text-white border border-amber-700 hover:bg-amber-700 whitespace-nowrap cursor-pointer"
            >
              <VolumeX className="w-3.5 h-3.5 shrink-0" />
              <span>Detener voz</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => readScreenOptions(contextLabel)}
              aria-label="Escuchar opciones en pantalla"
              title="Leer en voz alta las opciones de esta pantalla"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                isDark
                  ? 'bg-emerald-600 text-white border-emerald-500 hover:bg-emerald-700'
                  : 'bg-blue-50 text-[#0B1136] border-blue-200 hover:bg-blue-100'
              }`}
            >
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
              <span>Escuchar opciones</span>
            </button>
          )}

          <button
            type="button"
            onClick={toggleTouchToRead}
            aria-pressed={touchToRead}
            aria-label={
              touchToRead
                ? 'Modo escuchar al tocar activado. Tocar para desactivar'
                : 'Activar lectura en voz alta al tocar cada botón'
            }
            title="Activa este modo para escuchar cada botón que toques"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              touchToRead
                ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                : isDark
                  ? 'bg-white/10 text-blue-100 border-white/20 hover:bg-white/20'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Ear className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden sm:inline">Al tocar</span>
          </button>
        </div>
      )}
    </div>
  );
};
