import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Установить приложение"
        title="Установить приложение"
        className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg border border-[#B87625]/50 dark:border-[#C88A3B]/45 text-xs font-medium text-[#9A5F1A] dark:text-[#E3AF5B] hover:bg-[#C88A3B]/10 transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">Установить</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Установить на экран Домой"
          title="Установить на экран Домой"
          className="inline-flex items-center gap-1.5 px-2 sm:px-3 py-1.5 rounded-lg border border-[#B87625]/50 dark:border-[#C88A3B]/45 text-xs font-medium text-[#9A5F1A] dark:text-[#E3AF5B] hover:bg-[#C88A3B]/10 transition-colors whitespace-nowrap shrink-0"
        >
          <Share className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">На экран</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            onClick={() => setShowIOSGuide(false)}
          >
            <div
              className="w-full max-w-sm rounded-xl bg-white dark:bg-[#211B18] border border-[#2A201A]/15 dark:border-[#F5EFE6]/15 p-6 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#2A201A]/12 dark:border-[#F5EFE6]/10">
                <h3
                  id="ios-install-title"
                  className="font-display text-xl font-bold text-[#1E1814] dark:text-[#F5EFE6]"
                >
                  Установка на iPhone и iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Закрыть инструкцию"
                  className="p-1.5 rounded-lg text-[#6B5D50] dark:text-[#B7A99A] hover:text-[#1E1814] dark:hover:text-[#F5EFE6]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="mt-4 space-y-2.5 text-sm text-[#473D33] dark:text-[#D4C6B6] list-decimal list-inside">
                <li>
                  Нажмите кнопку{' '}
                  <strong className="text-[#1E1814] dark:text-[#F5EFE6]">«Поделиться»</strong> на
                  панели Safari.
                </li>
                <li>
                  Прокрутите вниз и выберите{' '}
                  <strong className="text-[#1E1814] dark:text-[#F5EFE6]">
                    «На экран „Домой“»
                  </strong>
                  .
                </li>
                <li>
                  Нажмите{' '}
                  <strong className="text-[#1E1814] dark:text-[#F5EFE6]">«Добавить»</strong> в
                  правом верхнем углу.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full py-2.5 px-4 rounded-lg bg-[#C88A3B] text-[#171311] text-sm font-semibold hover:bg-[#D79949] transition-colors"
              >
                Понятно
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
