import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Minimize2,
  Moon,
  RotateCcw,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CheckersBoard } from './components/CheckersBoard';
import { LobbyView } from './components/LobbyView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PlayerBar } from './components/PlayerBar';
import { PWAInstallButton } from './components/PWAInstallButton';
import { RoomSidebar } from './components/RoomSidebar';
import { RulesModal } from './components/RulesModal';
import {
  getSavedPlayerName,
  savePlayerName,
  useCheckersSocket,
} from './hooks/useCheckersSocket';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { useTheme } from './hooks/useTheme';
import { chooseBotStep, type BotDifficulty } from './shared/bot';
import {
  applyLegalStep,
  countPieces,
  createInitialBoard,
  oppositeColor,
  toAlgebraic,
  type Coord,
  type PlayerColor,
} from './shared/checkers';
import type { RoomState, SidePreference } from './shared/protocol';
import { soundFX } from './utils/sound';

interface BotSessionConfig {
  difficulty: BotDifficulty;
  botColor: PlayerColor;
  humanName: string;
}

function getInitialUrlRoom(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') ?? '').trim().toUpperCase();
  } catch {
    return '';
  }
}

function getBotDisplayName(difficulty: BotDifficulty): string {
  if (difficulty === 'easy') return 'Бот · Лёгкий';
  if (difficulty === 'medium') return 'Бот · Средний';
  return 'Бот · Сложный';
}

function createLocalOfflineRoom(bot: BotSessionConfig | null = null): RoomState {
  const whiteName = bot
    ? bot.botColor === 'white'
      ? getBotDisplayName(bot.difficulty)
      : bot.humanName
    : 'Белые';
  const blackName = bot
    ? bot.botColor === 'black'
      ? getBotDisplayName(bot.difficulty)
      : bot.humanName
    : 'Чёрные';

  return {
    id: bot ? 'BOT' : 'LOCAL',
    status: 'PLAYING',
    board: createInitialBoard(),
    turn: 'white',
    chainPos: null,
    struckInChain: [],
    pendingSteps: [],
    moveHistory: [],
    lastMoveCoords: null,
    players: {
      white: { clientId: 'local-white', name: whiteName, connected: true },
      black: { clientId: 'local-black', name: blackName, connected: true },
    },
    spectatorCount: 0,
    winner: null,
    winReason: null,
    drawOfferBy: null,
    rematchVotes: [],
    timeControlSec: 0,
    clocks: { whiteMs: 0, blackMs: 0, lastTickAt: null },
    chat: [],
    createdAt: Date.now(),
  };
}

export default function App() {
  const {
    connectionStatus,
    room: onlineRoom,
    yourRole: onlineRole,
    errorMessage,
    unreadChatCount,
    setActiveSidebarTab,
    clearError,
    createRoom,
    joinRoom,
    leaveRoom,
    sendMove,
    resign,
    offerDraw,
    respondDraw,
    requestRematch,
    sendChat,
  } = useCheckersSocket();

  const { theme, toggleTheme } = useTheme();
  const isOnline = useOnlineStatus();
  const [initialUrlRoom] = useState<string>(() => getInitialUrlRoom());
  const [savedName] = useState<string>(() => getSavedPlayerName());
  const [autoJoined, setAutoJoined] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [manualFlip, setManualFlip] = useState(false);
  const [muted, setMuted] = useState<boolean>(() => soundFX.isMuted());
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [localRoom, setLocalRoom] = useState<RoomState | null>(null);
  const [localPendingPromoted, setLocalPendingPromoted] = useState(false);
  const [botConfig, setBotConfig] = useState<BotSessionConfig | null>(null);

  const isBotGame = !onlineRoom && localRoom !== null && botConfig !== null;
  const isLocalOffline = !onlineRoom && localRoom !== null && botConfig === null;
  const activeRoom = onlineRoom ?? localRoom;
  const activeRole: PlayerColor | 'spectator' | null = onlineRoom
    ? onlineRole
    : localRoom
      ? botConfig
        ? oppositeColor(botConfig.botColor)
        : localRoom.turn
      : null;

  // Automatically rejoin on refresh if player already has a saved name & ?room= in URL
  useEffect(() => {
    if (
      !autoJoined &&
      initialUrlRoom &&
      savedName.trim() &&
      connectionStatus === 'connected' &&
      !onlineRoom
    ) {
      setAutoJoined(true);
      joinRoom(initialUrlRoom, savedName);
    }
  }, [autoJoined, initialUrlRoom, savedName, connectionStatus, onlineRoom, joinRoom]);

  // Reset manual flip when entering a new room or changing role
  useEffect(() => {
    setManualFlip(false);
  }, [onlineRoom?.id, onlineRole, botConfig?.botColor]);

  // Sync browser native fullscreen exit (e.g. Esc or swipe)
  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element };
      if (!doc.fullscreenElement && !doc.webkitFullscreenElement) {
        setIsFullscreen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };
    const rootEl = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void>;
    };

    if (!isFullscreen) {
      setIsFullscreen(true);
      try {
        if (rootEl.requestFullscreen) {
          await rootEl.requestFullscreen();
        } else if (rootEl.webkitRequestFullscreen) {
          await rootEl.webkitRequestFullscreen();
        }
      } catch {
        // Fallback layout fullscreen still works on iOS Safari / embedded iframes
      }
    } else {
      setIsFullscreen(false);
      try {
        if (doc.fullscreenElement && doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        // ignore
      }
    }
  }, [isFullscreen]);

  const exitFullscreenIfActive = useCallback(() => {
    if (!isFullscreen) return;
    setIsFullscreen(false);
    const doc = document as Document & {
      webkitFullscreenElement?: Element;
      webkitExitFullscreen?: () => Promise<void>;
    };
    try {
      if (doc.fullscreenElement && doc.exitFullscreen) {
        void doc.exitFullscreen();
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        void doc.webkitExitFullscreen();
      }
    } catch {
      // ignore
    }
  }, [isFullscreen]);

  const defaultFlipped = onlineRoom
    ? onlineRole === 'black'
    : botConfig
      ? botConfig.botColor === 'white'
      : false;
  const flipped = manualFlip ? !defaultFlipped : defaultFlipped;

  const topColor: PlayerColor = flipped ? 'white' : 'black';
  const bottomColor: PlayerColor = flipped ? 'black' : 'white';

  const pieceCounts = useMemo(() => {
    if (!activeRoom) return { white: 12, black: 12, whiteKings: 0, blackKings: 0 };
    return countPieces(activeRoom.board);
  }, [activeRoom]);

  const capturedByWhite = 12 - pieceCounts.black;
  const capturedByBlack = 12 - pieceCounts.white;

  const handleToggleMute = () => {
    const next = !muted;
    soundFX.setMuted(next);
    setMuted(next);
  };

  const handleStartLocalGame = useCallback(() => {
    setBotConfig(null);
    setLocalPendingPromoted(false);
    setManualFlip(false);
    setLocalRoom(createLocalOfflineRoom(null));
  }, []);

  const handleStartBotGame = useCallback(
    (playerName: string, difficulty: BotDifficulty, preferredSide: SidePreference) => {
      const cleanedName = playerName.trim() || 'Вы';
      savePlayerName(cleanedName);

      const humanColor: PlayerColor =
        preferredSide === 'white' || preferredSide === 'black'
          ? preferredSide
          : Math.random() < 0.5
            ? 'white'
            : 'black';
      const nextBot: BotSessionConfig = {
        difficulty,
        botColor: oppositeColor(humanColor),
        humanName: cleanedName,
      };
      setBotConfig(nextBot);
      setLocalPendingPromoted(false);
      setManualFlip(false);
      setLocalRoom(createLocalOfflineRoom(nextBot));
    },
    [],
  );

  const handleBotRematch = useCallback(() => {
    if (!botConfig) return;
    const swappedBot: BotSessionConfig = {
      ...botConfig,
      botColor: oppositeColor(botConfig.botColor),
    };
    setBotConfig(swappedBot);
    setLocalPendingPromoted(false);
    setManualFlip(false);
    setLocalRoom(createLocalOfflineRoom(swappedBot));
  }, [botConfig]);

  const handleBotResign = useCallback(() => {
    if (!localRoom || !botConfig || localRoom.status !== 'PLAYING') return;
    const humanColor = oppositeColor(botConfig.botColor);
    soundFX.playGameEnd();
    setLocalRoom({
      ...localRoom,
      status: 'FINISHED',
      winner: botConfig.botColor,
      winReason: humanColor === 'white' ? 'Белые сдались' : 'Чёрные сдались',
    });
  }, [localRoom, botConfig]);

  const handleLeaveActive = useCallback(() => {
    exitFullscreenIfActive();
    if (onlineRoom) {
      leaveRoom();
    }
    setLocalRoom(null);
    setBotConfig(null);
    setLocalPendingPromoted(false);
  }, [onlineRoom, leaveRoom, exitFullscreenIfActive]);

  const handleLocalMove = useCallback(
    (from: Coord, to: Coord) => {
      if (!localRoom || localRoom.status !== 'PLAYING') return;
      const mover = localRoom.turn;
      const outcome = applyLegalStep(
        localRoom.board,
        localRoom.turn,
        localRoom.chainPos,
        localRoom.struckInChain,
        from,
        to,
      );
      if (!outcome) return;

      const nextSteps = [...localRoom.pendingSteps, { from, to }];
      const nextPromoted = localPendingPromoted || outcome.promoted;

      if (outcome.winner) {
        soundFX.playGameEnd();
      } else if (outcome.promoted) {
        soundFX.playPromote();
      } else if (outcome.wasCapture) {
        soundFX.playCapture();
      } else {
        soundFX.playMove();
      }

      if (outcome.turnCompleted) {
        const sep = outcome.wasCapture ? ':' : '-';
        const notation = [
          toAlgebraic(nextSteps[0].from),
          ...nextSteps.map((s) => toAlgebraic(s.to)),
        ].join(sep);

        setLocalPendingPromoted(false);
        setLocalRoom({
          ...localRoom,
          board: outcome.board,
          turn: outcome.turn,
          chainPos: null,
          struckInChain: [],
          pendingSteps: [],
          lastMoveCoords: { from, to },
          moveHistory: [
            ...localRoom.moveHistory,
            {
              ply: localRoom.moveHistory.length + 1,
              color: mover,
              notation,
              wasCapture: outcome.wasCapture,
              promoted: nextPromoted,
              steps: nextSteps,
            },
          ],
          status: outcome.winner ? 'FINISHED' : 'PLAYING',
          winner: outcome.winner,
          winReason: outcome.winReason,
        });
      } else {
        setLocalPendingPromoted(nextPromoted);
        setLocalRoom({
          ...localRoom,
          board: outcome.board,
          turn: outcome.turn,
          chainPos: outcome.chainPos,
          struckInChain: outcome.struckInChain,
          pendingSteps: nextSteps,
          lastMoveCoords: { from, to },
        });
      }
    },
    [localRoom, localPendingPromoted],
  );

  // Automated Bot turn loop (handles single moves and step-by-step multi-captures)
  useEffect(() => {
    if (
      onlineRoom ||
      !localRoom ||
      !botConfig ||
      localRoom.status !== 'PLAYING' ||
      localRoom.turn !== botConfig.botColor
    ) {
      return;
    }

    const delay = localRoom.chainPos ? 300 : 420;
    const timer = window.setTimeout(() => {
      const choice = chooseBotStep(
        localRoom.board,
        localRoom.turn,
        localRoom.chainPos,
        localRoom.struckInChain,
        botConfig.difficulty,
      );
      if (choice) {
        handleLocalMove(choice.from, choice.to);
      }
    }, delay);

    return () => window.clearTimeout(timer);
  }, [onlineRoom, localRoom, botConfig, handleLocalMove]);

  const handleHeaderAction = () => {
    if (activeRoom) {
      handleLeaveActive();
    } else if (isOnline && connectionStatus === 'connected') {
      createRoom(savedName || 'Игрок 1', 'random', 0);
    } else {
      handleStartLocalGame();
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F2EB] text-[#1E1814] dark:bg-[#171311] dark:text-[#F5EFE6] transition-colors duration-150 overflow-x-clip">
      {/* Top Bar Contract: Brand — Nav Links — 1 Primary Action */}
      {!isFullscreen && (
        <>
          <header className="border-b border-[#2A201A]/12 dark:border-[#F5EFE6]/10 bg-[#EFE9DF] dark:bg-[#1B1613]">
            <div className="max-w-[1160px] mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-6">
              <button
                type="button"
                onClick={() => {
                  if (activeRoom) handleLeaveActive();
                }}
                className="font-display text-lg sm:text-2xl font-bold tracking-tight text-[#1E1814] dark:text-[#F5EFE6] whitespace-nowrap shrink-0 hover:text-[#9A5F1A] dark:hover:text-[#E3AF5B] transition-colors"
              >
                Шашечный клуб
              </button>

              <nav className="flex items-center gap-2.5 sm:gap-5 text-xs sm:text-sm font-medium text-[#5C5044] dark:text-[#C9BAA8] min-w-0">
                <button
                  type="button"
                  onClick={() => setRulesOpen(true)}
                  className="hover:text-[#1E1814] dark:hover:text-[#F5EFE6] transition-colors whitespace-nowrap shrink-0"
                >
                  Правила
                </button>
                {activeRoom && (
                  <button
                    type="button"
                    onClick={handleLeaveActive}
                    className="hidden sm:inline-block hover:text-[#1E1814] dark:hover:text-[#F5EFE6] transition-colors whitespace-nowrap shrink-0"
                  >
                    В лобби
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={
                    theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'
                  }
                  title={
                    theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'
                  }
                  className="inline-flex items-center gap-1.5 p-1 sm:p-0 hover:text-[#1E1814] dark:hover:text-[#F5EFE6] transition-colors whitespace-nowrap shrink-0"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-4 h-4 text-[#E3AF5B]" />
                  ) : (
                    <Moon className="w-4 h-4 text-[#9A5F1A]" />
                  )}
                  <span className="hidden md:inline">
                    {theme === 'dark' ? 'Светлая' : 'Тёмная'}
                  </span>
                </button>
                <PWAInstallButton />
              </nav>

              <div className="shrink-0">
                <button
                  type="button"
                  onClick={handleHeaderAction}
                  className="px-2.5 sm:px-4 py-1.5 sm:py-2 rounded-lg text-[11px] sm:text-xs font-semibold bg-[#C88A3B] text-[#171311] hover:bg-[#D79949] transition-colors whitespace-nowrap shrink-0"
                >
                  {activeRoom
                    ? 'Новая игра'
                    : isOnline && connectionStatus === 'connected'
                      ? 'Быстрая игра'
                      : 'Офлайн'}
                </button>
              </div>
            </div>
          </header>

          <OfflineIndicator />

          {/* Reconnecting banner when online device temporarily loses WebSocket */}
          {isOnline && connectionStatus === 'reconnecting' && (
            <div className="bg-[#F6E6CF] dark:bg-[#382716] border-b border-[#B87625]/35 dark:border-[#C88A3B]/40 px-4 py-2 text-center text-xs text-[#6B4212] dark:text-[#F3D19B]">
              Связь с сервером прервана. Переподключение...
            </div>
          )}
        </>
      )}

      {/* Main Content */}
      {!activeRoom ? (
        <div className="flex-1">
          {initialUrlRoom && !savedName && (
            <div className="max-w-[1160px] mx-auto px-4 sm:px-6 pt-6">
              <div className="px-4 py-3 rounded-lg bg-white dark:bg-[#231D1A] border border-[#B87625]/45 dark:border-[#C88A3B]/40 text-sm text-[#1E1814] dark:text-[#F5EFE6]">
                Вас пригласили в партию — комната{' '}
                <span className="font-mono font-semibold text-[#9A5F1A] dark:text-[#E3AF5B]">
                  {initialUrlRoom}
                </span>
                . Введите имя и нажмите «Войти в комнату».
              </div>
            </div>
          )}

          <LobbyView
            initialName={savedName}
            initialRoomCode={initialUrlRoom}
            isConnected={isOnline && connectionStatus === 'connected'}
            errorMessage={errorMessage}
            onCreateRoom={(name, side, time) => {
              setBotConfig(null);
              setLocalRoom(null);
              createRoom(name, side, time);
            }}
            onJoinRoom={(code, name) => {
              setBotConfig(null);
              setLocalRoom(null);
              joinRoom(code, name);
            }}
            onStartBotGame={handleStartBotGame}
            onStartLocalGame={handleStartLocalGame}
            onOpenRules={() => setRulesOpen(true)}
          />
        </div>
      ) : isFullscreen ? (
        <main className="flex-1 min-h-dvh w-full flex flex-col justify-center px-3 sm:px-6 py-3 overflow-x-clip">
          <div className="w-full max-w-[min(100%,calc(100dvh-205px))] mx-auto space-y-2 min-w-0">
            {/* Compact Fullscreen Toolbar */}
            <div className="flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setManualFlip((f) => !f)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#211B18] border border-[#2A201A]/15 dark:border-[#F5EFE6]/10 text-[#5C5044] dark:text-[#C9BAA8] hover:text-[#1E1814] dark:hover:text-[#F5EFE6] transition-colors whitespace-nowrap"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Перевернуть</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#211B18] border border-[#2A201A]/15 dark:border-[#F5EFE6]/10 text-[#5C5044] dark:text-[#C9BAA8] hover:text-[#1E1814] dark:hover:text-[#F5EFE6] transition-colors whitespace-nowrap"
                >
                  {muted ? (
                    <VolumeX className="w-3.5 h-3.5" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {muted ? 'Без звука' : 'Звук'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={
                    theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#211B18] border border-[#2A201A]/15 dark:border-[#F5EFE6]/10 text-[#5C5044] dark:text-[#C9BAA8] hover:text-[#1E1814] dark:hover:text-[#F5EFE6] transition-colors whitespace-nowrap"
                >
                  {theme === 'dark' ? (
                    <Sun className="w-3.5 h-3.5 text-[#E3AF5B]" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-[#9A5F1A]" />
                  )}
                  <span className="hidden sm:inline">
                    {theme === 'dark' ? 'Светлая' : 'Тёмная'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {activeRoom.status === 'FINISHED' && (
                  <button
                    type="button"
                    onClick={
                      isBotGame
                        ? handleBotRematch
                        : isLocalOffline
                          ? handleStartLocalGame
                          : requestRematch
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C88A3B] text-[#171311] font-semibold hover:bg-[#D79949] transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Ещё раз</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white dark:bg-[#211B18] border border-[#B87625]/50 dark:border-[#C88A3B]/45 text-[#9A5F1A] dark:text-[#E3AF5B] hover:bg-[#C88A3B]/10 transition-colors whitespace-nowrap"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Выйти</span>
                </button>
              </div>
            </div>

            <PlayerBar
              color={topColor}
              slot={activeRoom.players[topColor]}
              isYou={!isLocalOffline && activeRole === topColor}
              isActiveTurn={activeRoom.turn === topColor}
              status={activeRoom.status}
              capturedCount={topColor === 'white' ? capturedByWhite : capturedByBlack}
              timeControlSec={activeRoom.timeControlSec}
              clockMs={
                topColor === 'white'
                  ? activeRoom.clocks.whiteMs
                  : activeRoom.clocks.blackMs
              }
              lastTickAt={activeRoom.clocks.lastTickAt}
            />

            <CheckersBoard
              board={activeRoom.board}
              turn={activeRoom.turn}
              yourRole={activeRole}
              status={activeRoom.status}
              chainPos={activeRoom.chainPos}
              struckInChain={activeRoom.struckInChain}
              lastMoveCoords={activeRoom.lastMoveCoords}
              flipped={flipped}
              isFullscreen
              onMove={isLocalOffline || isBotGame ? handleLocalMove : sendMove}
            />

            <PlayerBar
              color={bottomColor}
              slot={activeRoom.players[bottomColor]}
              isYou={!isLocalOffline && activeRole === bottomColor}
              isActiveTurn={activeRoom.turn === bottomColor}
              status={activeRoom.status}
              capturedCount={
                bottomColor === 'white' ? capturedByWhite : capturedByBlack
              }
              timeControlSec={activeRoom.timeControlSec}
              clockMs={
                bottomColor === 'white'
                  ? activeRoom.clocks.whiteMs
                  : activeRoom.clocks.blackMs
              }
              lastTickAt={activeRoom.clocks.lastTickAt}
            />
          </div>
        </main>
      ) : (
        <main className="flex-1 max-w-[1160px] w-full mx-auto px-3 sm:px-6 py-4 lg:py-8 overflow-x-clip">
          {errorMessage && (
            <div
              role="alert"
              className="mb-4 px-4 py-2.5 rounded-lg bg-[#FDECE9] dark:bg-[#42201C] border border-[#C94A38]/35 dark:border-[#D96B52]/40 flex items-center justify-between gap-4 text-xs text-[#8F281B] dark:text-[#FFB4A2]"
            >
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={clearError}
                className="text-[#1E1814] dark:text-[#F5EFE6] hover:underline shrink-0"
              >
                Скрыть
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-6 lg:gap-8 items-start">
            {/* Board Column */}
            <div className="space-y-3 max-w-[580px] w-full min-w-0 mx-auto">
              <PlayerBar
                color={topColor}
                slot={activeRoom.players[topColor]}
                isYou={!isLocalOffline && activeRole === topColor}
                isActiveTurn={activeRoom.turn === topColor}
                status={activeRoom.status}
                capturedCount={topColor === 'white' ? capturedByWhite : capturedByBlack}
                timeControlSec={activeRoom.timeControlSec}
                clockMs={
                  topColor === 'white'
                    ? activeRoom.clocks.whiteMs
                    : activeRoom.clocks.blackMs
                }
                lastTickAt={activeRoom.clocks.lastTickAt}
              />

              <CheckersBoard
                board={activeRoom.board}
                turn={activeRoom.turn}
                yourRole={activeRole}
                status={activeRoom.status}
                chainPos={activeRoom.chainPos}
                struckInChain={activeRoom.struckInChain}
                lastMoveCoords={activeRoom.lastMoveCoords}
                flipped={flipped}
                onToggleFullscreen={() => void toggleFullscreen()}
                onMove={isLocalOffline || isBotGame ? handleLocalMove : sendMove}
              />

              <PlayerBar
                color={bottomColor}
                slot={activeRoom.players[bottomColor]}
                isYou={!isLocalOffline && activeRole === bottomColor}
                isActiveTurn={activeRoom.turn === bottomColor}
                status={activeRoom.status}
                capturedCount={
                  bottomColor === 'white' ? capturedByWhite : capturedByBlack
                }
                timeControlSec={activeRoom.timeControlSec}
                clockMs={
                  bottomColor === 'white'
                    ? activeRoom.clocks.whiteMs
                    : activeRoom.clocks.blackMs
                }
                lastTickAt={activeRoom.clocks.lastTickAt}
              />
            </div>

            {/* Sidebar Column */}
            <div className="w-full min-w-0 lg:sticky lg:top-6">
              <RoomSidebar
                room={activeRoom}
                yourRole={activeRole}
                isLocalOffline={isLocalOffline}
                botDifficulty={botConfig?.difficulty ?? null}
                isFullscreen={isFullscreen}
                unreadChatCount={unreadChatCount}
                muted={muted}
                onToggleMute={handleToggleMute}
                onFlipBoard={() => setManualFlip((f) => !f)}
                onToggleFullscreen={() => void toggleFullscreen()}
                onResign={isBotGame ? handleBotResign : resign}
                onOfferDraw={offerDraw}
                onRespondDraw={respondDraw}
                onRequestRematch={
                  isBotGame
                    ? handleBotRematch
                    : isLocalOffline
                      ? handleStartLocalGame
                      : requestRematch
                }
                onSendChat={sendChat}
                onLeaveRoom={handleLeaveActive}
                onTabChange={setActiveSidebarTab}
              />
            </div>
          </div>
        </main>
      )}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />
    </div>
  );
}
