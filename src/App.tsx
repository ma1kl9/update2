import { Disc3, Library, ListMusic, Plus, Radio, Search, Settings, User } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, type TouchEvent } from 'react';
import { AlbumView } from './components/AlbumView.tsx';
import { ArtistView } from './components/ArtistView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import { FullPlayerSheet, MiniPlayer } from './components/PlayerBars.tsx';
import { PlaylistDetailView } from './components/PlaylistDetailView.tsx';
import { PlaylistPickerSheet } from './components/PlaylistPickerSheet.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { SearchView } from './components/SearchView.tsx';
import { SettingsView } from './components/SettingsView.tsx';
import { UserProfileView } from './components/UserProfileView.tsx';
import { WaveView } from './components/WaveView.tsx';
import { AppProvider, useApp, type MainTab } from './context/AppContext.tsx';

function MainShell() {
  const {
    user,
    preferences,
    activeTab,
    setActiveTab,
    currentRoute,
    openPlaylist,
    playlists,
    currentTrack,
    toastMessage,
  } = useApp();

  const isLiquid = preferences.uiStyle === 'liquid';
  const navContainerRef = useRef<HTMLDivElement | null>(null);
  const swipeMovedRef = useRef(false);

  const navItems: Array<{ id: MainTab; label: string; icon: typeof Radio }> = [
    { id: 'wave', label: 'Волна', icon: Radio },
    { id: 'search', label: 'Поиск', icon: Search },
    { id: 'library', label: 'Медиатека', icon: Library },
    { id: 'profile', label: 'Профиль', icon: User },
    { id: 'settings', label: 'Настройки', icon: Settings },
  ];

  // Telegram-style thumb-slide across bottom tabs
  const selectTabFromTouch = (e: TouchEvent<HTMLDivElement>) => {
    const container = navContainerRef.current;
    const touch = e.touches[0];
    if (!container || !touch) return;
    const rect = container.getBoundingClientRect();
    const relX = Math.max(0, Math.min(rect.width - 1, touch.clientX - rect.left));
    const idx = Math.floor((relX / rect.width) * navItems.length);
    const target = navItems[idx];
    if (target && (target.id !== activeTab || currentRoute)) {
      swipeMovedRef.current = true;
      setActiveTab(target.id);
    }
  };

  const renderContent = () => {
    if (currentRoute) {
      if (currentRoute.type === 'artist') {
        return (
          <ArtistView
            key={`artist-${currentRoute.id}-${currentRoute.name}`}
            id={currentRoute.id}
            source={currentRoute.source}
            name={currentRoute.name}
          />
        );
      }
      if (currentRoute.type === 'album') {
        return (
          <AlbumView
            key={`album-${currentRoute.id}`}
            id={currentRoute.id}
            source={currentRoute.source}
          />
        );
      }
      if (currentRoute.type === 'playlist') {
        return (
          <PlaylistDetailView
            key={`playlist-${currentRoute.ownerUserId || 'me'}-${currentRoute.id}`}
            id={currentRoute.id}
            ownerUserId={currentRoute.ownerUserId}
          />
        );
      }
      if (currentRoute.type === 'userProfile') {
        return <UserProfileView key={`user-${currentRoute.userId}`} userId={currentRoute.userId} />;
      }
    }

    if (activeTab === 'search') return <SearchView key="tab-search" />;
    if (activeTab === 'library') return <LibraryView key="tab-library" />;
    if (activeTab === 'profile') return <ProfileView key="tab-profile" />;
    if (activeTab === 'settings') return <SettingsView key="tab-settings" />;
    return <WaveView key="tab-wave" />;
  };

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col relative overflow-x-clip">
      {/* Subtle Ambient Refractive Backdrop in Liquid Glass Mode */}
      {isLiquid && (
        <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
          <div
            className="absolute -top-32 -left-24 w-[420px] h-[420px] rounded-full blur-[130px] opacity-15"
            style={{ backgroundColor: 'var(--accent)' }}
          />
          <div className="absolute top-1/3 -right-28 w-96 h-96 rounded-full blur-[140px] opacity-12 bg-sky-500" />
          <div className="absolute -bottom-28 left-1/3 w-96 h-80 rounded-full blur-[140px] opacity-10 bg-indigo-500" />
        </div>
      )}

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 md:w-64 lg:w-72 shrink-0 flex-col rw-sidebar px-5 pb-5 pt-safe-tg justify-between z-30">
        <div className="space-y-8 overflow-y-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveTab('wave')}
            className="flex items-center gap-2.5 text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
              <Disc3 className="w-5 h-5" />
            </div>
            <span className="font-display text-lg font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
              MiDi
            </span>
          </button>

          <nav className="space-y-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = !currentRoute && activeTab === item.id;
              return (
                <motion.button
                  key={item.id}
                  type="button"
                  whileHover={{ x: 4 }}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                  onClick={() => setActiveTab(item.id)}
                  className={`relative w-full min-h-[44px] px-3.5 py-2.5 rounded-2xl flex items-center gap-3 text-sm font-medium transition-colors duration-200 cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/40'
                  }`}
                >
                  {isActive && (
                    <motion.div
                      layoutId="desktop-sidebar-pill"
                      transition={{ type: 'spring', stiffness: 250, damping: 26, mass: 0.85 }}
                      className="absolute inset-0 rounded-2xl bg-[var(--bg-elevated)]"
                    />
                  )}
                  <Icon className="w-4.5 h-4.5 shrink-0 relative z-10" />
                  <span className="relative z-10">
                    {item.id === 'wave' ? 'Моя волна' : item.label}
                  </span>
                </motion.button>
              );
            })}
          </nav>

          {/* Плейлисты в сайдбаре */}
          <div className="space-y-2.5 pt-4 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-[var(--text-muted)]">Плейлисты</span>
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                aria-label="Управление плейлистами"
                className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--accent)] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            {playlists.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]/70 px-1">
                Создай первый плейлист в медиатеке
              </p>
            ) : (
              <div className="space-y-1">
                {playlists.slice(0, 8).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => openPlaylist(pl.id)}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl flex items-center gap-2.5 text-left text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-elevated)]/50 transition-colors cursor-pointer"
                  >
                    <ListMusic className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate flex-1">{pl.title}</span>
                    <span className="font-mono-tabular text-[11px] opacity-70">{pl.trackCount}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('profile')}
          className="pt-4 border-t border-[var(--border-hairline)] text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] flex items-center gap-2.5 text-left cursor-pointer transition-colors"
        >
          <div className="w-7 h-7 rounded-full overflow-hidden bg-[var(--bg-elevated)] shrink-0 flex items-center justify-center">
            {user?.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.displayName || user.firstName}
                className="w-full h-full object-cover"
              />
            ) : (
              <User className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-[var(--text-primary)]">
              {user?.displayName || user?.firstName || 'Слушатель'}
            </div>
            <div className="truncate text-[11px] font-mono-tabular">
              {user?.nickname
                ? `@${user.nickname}`
                : user?.isTelegram && user?.username
                ? `@${user.username}`
                : 'Открыть профиль'}
            </div>
          </div>
        </button>
      </aside>

      {/* Main Content Stage */}
      <div className="flex-1 min-w-0 flex flex-col relative z-10 md:pl-64 lg:pl-72">
        <main
          className={`flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-safe-tg ${
            currentTrack ? 'pb-40 md:pb-28' : 'pb-28 md:pb-10'
          }`}
        >
          <AnimatePresence mode="wait">{renderContent()}</AnimatePresence>
        </main>
      </div>

      {/* Persistent Bottom Dock (Mini-Player + Telegram-Style Sliding Tab Bar) */}
      <div
        className={`fixed bottom-0 left-0 right-0 z-40 md:left-64 lg:left-72 ${
          isLiquid ? 'px-3 pb-2.5 md:px-4 md:pb-3 pointer-events-none' : ''
        }`}
      >
        <div
          className={`rw-dock overflow-hidden pointer-events-auto transition-all duration-200 ${
            isLiquid ? 'rounded-[30px]' : ''
          }`}
        >
          <MiniPlayer />

          {/* Mobile Bottom Tab Bar with Telegram-style sliding capsule */}
          <nav className="md:hidden border-t border-[var(--border-hairline)] px-1.5 py-1 pb-safe">
            <div
              ref={navContainerRef}
              onTouchStart={() => {
                swipeMovedRef.current = false;
              }}
              onTouchMove={selectTabFromTouch}
              className="grid grid-cols-5 h-[52px] relative items-center touch-pan-y"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = !currentRoute && activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!swipeMovedRef.current) setActiveTab(item.id);
                    }}
                    className={`relative h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-full transition-colors cursor-pointer select-none ${
                      isActive ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                    }`}
                  >
                    {isActive && (
                      <motion.div
                        layoutId="tg-bottom-tab-slider"
                        transition={{ type: 'spring', stiffness: 270, damping: 26, mass: 0.85 }}
                        className="absolute inset-x-1.5 inset-y-0.5 rounded-full"
                        style={{
                          backgroundColor: isLiquid
                            ? 'color-mix(in srgb, var(--accent) 18%, rgba(255,255,255,0.14))'
                            : 'var(--accent-soft)',
                        }}
                      />
                    )}
                    <Icon className="w-[19px] h-[19px] relative z-10" />
                    <span className="text-[10px] font-semibold whitespace-nowrap relative z-10">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </nav>
        </div>
      </div>

      {/* Toast feedback */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -18, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -14, scale: 0.95 }}
            transition={{ type: 'spring', stiffness: 280, damping: 24 }}
            role="status"
            className="fixed top-safe-tg left-1/2 -translate-x-1/2 z-[60] px-4 py-2.5 rounded-2xl rw-surface text-xs sm:text-sm font-medium text-[var(--text-primary)] shadow-xl pointer-events-none whitespace-nowrap"
          >
            {toastMessage}
          </motion.div>
        )}
      </AnimatePresence>

      <FullPlayerSheet />
      <PlaylistPickerSheet />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <MainShell />
    </AppProvider>
  );
}
