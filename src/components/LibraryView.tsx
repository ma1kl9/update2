import {
  Bot,
  Check,
  Copy,
  Globe,
  Heart,
  ListMusic,
  Lock,
  Play,
  Plus,
  Search,
  Shuffle,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchBotStatus, setupBotWebhook } from '../lib/api.ts';
import { CoverArt } from './CoverArt.tsx';
import { TrackRow } from './TrackRow.tsx';

type LibrarySection = 'favorites' | 'playlists' | 'bot';

export function LibraryView() {
  const {
    favorites,
    playlists,
    playQueue,
    createPlaylist,
    openPlaylist,
    setActiveTab,
    showToast,
  } = useApp();

  const [section, setSection] = useState<LibrarySection>('favorites');
  const [favFilter, setFavFilter] = useState('');
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newIsPublic, setNewIsPublic] = useState(true);
  const [creating, setCreating] = useState(false);

  const [botStatus, setBotStatus] = useState<{
    configured: boolean;
    botUsername: string | null;
    webhookUrl: string;
  } | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);

  useEffect(() => {
    if (section !== 'bot') return;
    fetchBotStatus()
      .then(setBotStatus)
      .catch(() => {});
  }, [section]);

  const filteredFavorites = useMemo(() => {
    const q = favFilter.trim().toLowerCase();
    if (!q) return favorites;
    return favorites.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artists.some((a) => a.name.toLowerCase().includes(q))
    );
  }, [favorites, favFilter]);

  const handleCreatePlaylist = async (e: FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    const created = await createPlaylist(newTitle.trim(), newDesc.trim(), 'lime', newIsPublic);
    setCreating(false);
    if (created) {
      setNewTitle('');
      setNewDesc('');
      setNewIsPublic(true);
      setShowCreateForm(false);
    }
  };

  const handleCopyWebhook = async () => {
    if (!botStatus?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(botStatus.webhookUrl);
      setCopiedWebhook(true);
      window.setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      showToast('Скопируй адрес вручную');
    }
  };

  const handleRegisterWebhook = async () => {
    setSettingWebhook(true);
    try {
      const res = await setupBotWebhook();
      showToast(res.description || 'Webhook успешно подключён');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось подключить webhook');
    } finally {
      setSettingWebhook(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-8"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)]">
          Медиатека
        </h1>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'favorites', label: `Избранное (${favorites.length})` },
              { id: 'playlists', label: `Плейлисты (${playlists.length})` },
              { id: 'bot', label: 'Telegram-бот' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                section === tab.id
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'rw-surface text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Избранное */}
      {section === 'favorites' && (
        <section className="space-y-4">
          {favorites.length === 0 ? (
            <div className="rounded-3xl rw-surface p-8 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[var(--bg-elevated)] flex items-center justify-center mx-auto text-[var(--accent)]">
                <Heart className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Пока нет любимых треков
                </h2>
                <p className="text-sm text-[var(--text-muted)] max-w-sm mx-auto">
                  Ставь лайк понравившимся трекам в «Моей волне» или в поиске — они появятся здесь и будут улучшать рекомендации.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('search')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-sm cursor-pointer"
              >
                Найти музыку
              </button>
            </div>
          ) : (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
                <div className="flex items-center gap-2.5">
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => playQueue(filteredFavorites, 0)}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Слушать всё</span>
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.96 }}
                    onClick={() => {
                      const shuffled = [...filteredFavorites].sort(() => Math.random() - 0.5);
                      playQueue(shuffled, 0);
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl rw-surface text-[var(--text-primary)] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer hover:border-[var(--border-strong)]"
                  >
                    <Shuffle className="w-4 h-4" />
                    <span>Вперемешку</span>
                  </motion.button>
                </div>

                <div className="relative sm:w-64">
                  <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={favFilter}
                    onChange={(e) => setFavFilter(e.target.value)}
                    placeholder="Фильтр в избранном..."
                    className="w-full min-h-[42px] pl-10 pr-3 py-2 rounded-xl rw-surface text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="space-y-0.5">
                {filteredFavorites.map((track, idx) => (
                  <TrackRow
                    key={track.id}
                    track={track}
                    trackList={filteredFavorites}
                    index={idx}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Плейлисты */}
      {section === 'playlists' && (
        <section className="space-y-5">
          <div className="flex items-center justify-between gap-4">
            <p className="text-sm text-[var(--text-muted)]">Твои персональные подборки треков</p>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Создать плейлист</span>
            </motion.button>
          </div>

          {showCreateForm && (
            <form
              onSubmit={handleCreatePlaylist}
              className="rounded-2xl rw-surface p-4 sm:p-5 space-y-3"
            >
              <div className="text-sm font-semibold text-[var(--text-primary)]">Новый плейлист</div>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Название плейлиста (например, Ночной драйв)"
                maxLength={80}
                required
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <input
                type="text"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="Описание (необязательно)"
                maxLength={200}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-xs text-[var(--text-muted)]">Видимость плейлиста</span>
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)]">
                  <button
                    type="button"
                    onClick={() => setNewIsPublic(true)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      newIsPublic
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Публичный</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewIsPublic(false)}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      !newIsPublic
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Lock className="w-3.5 h-3.5" />
                    <span>Приватный</span>
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-sm text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {creating ? 'Создаём...' : 'Создать'}
                </button>
              </div>
            </form>
          )}

          {playlists.length === 0 ? (
            <div className="rounded-3xl rw-surface p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[var(--bg-elevated)] flex items-center justify-center mx-auto text-[var(--accent)]">
                <ListMusic className="w-6 h-6" />
              </div>
              <p className="text-sm text-[var(--text-muted)]">
                Создай первый плейлист, чтобы собирать любимые релизы без цензуры в одном месте.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {playlists.map((pl) => (
                <motion.button
                  key={pl.id}
                  type="button"
                  whileHover={{ y: -4, scale: 1.02 }}
                  whileTap={{ scale: 0.96 }}
                  transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                  onClick={() => openPlaylist(pl.id)}
                  className="group rounded-2xl rw-surface hover:border-[var(--border-strong)] p-3 text-left transition-colors duration-300 cursor-pointer flex flex-col gap-3"
                >
                  <div className="aspect-square w-full rounded-xl overflow-hidden bg-[var(--bg-elevated)] flex items-center justify-center">
                    {pl.coverUrl ? (
                      <CoverArt src={pl.coverUrl} alt={pl.title} className="w-full h-full rounded-xl" />
                    ) : (
                      <ListMusic className="w-10 h-10 text-[var(--accent)]/80" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] truncate">
                      {pl.title}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono-tabular mt-0.5 truncate">
                      {pl.trackCount} треков · {pl.isPublic !== false ? 'Публичный' : 'Приватный'}
                    </div>
                  </div>
                </motion.button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Telegram Bot Integration */}
      {section === 'bot' && (
        <section className="rounded-3xl rw-surface p-5 sm:p-7 space-y-5">
          <div className="flex items-start gap-4">
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 text-[var(--accent)]"
              style={{ backgroundColor: 'var(--accent-soft)' }}
            >
              <Bot className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                Интеграция с Telegram-ботом
              </h2>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                Серверный обработчик команд <span className="text-[var(--text-primary)]">/start</span>,{' '}
                <span className="text-[var(--text-primary)]">/wave</span>,{' '}
                <span className="text-[var(--text-primary)]">/favs</span>,{' '}
                <span className="text-[var(--text-primary)]">/search</span> и inline-поиска треков уже активен на сервере.
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-[var(--bg-input)] border border-[var(--border-hairline)] p-4 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--text-muted)]">Токен бота (TELEGRAM_BOT_TOKEN)</span>
              <span className="font-medium text-[var(--text-primary)]">
                {botStatus?.configured
                  ? botStatus.botUsername
                    ? `Подключён (@${botStatus.botUsername})`
                    : 'Токен задан'
                  : 'Не задан в Secrets'}
              </span>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-[var(--text-muted)] block">Webhook URL для Telegram:</span>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono-tabular bg-[var(--bg-surface)] px-3 py-2.5 rounded-xl border border-[var(--border-hairline)] text-[var(--text-primary)] truncate">
                  {botStatus?.webhookUrl || '/api/telegram/webhook'}
                </code>
                <button
                  type="button"
                  onClick={() => void handleCopyWebhook()}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)] inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer shrink-0"
                >
                  {copiedWebhook ? (
                    <Check className="w-4 h-4 text-[var(--accent)]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>{copiedWebhook ? 'Скопировано' : 'Копия'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void handleRegisterWebhook()}
              disabled={settingWebhook || !botStatus?.configured}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-sm cursor-pointer disabled:opacity-40"
            >
              {settingWebhook ? 'Подключаем...' : 'Активировать Webhook и кнопку Mini App'}
            </button>
            {!botStatus?.configured && (
              <span className="text-xs text-[var(--text-muted)]">
                Добавь <code className="text-[var(--text-primary)]">TELEGRAM_BOT_TOKEN</code> в настройки секретов окружения.
              </span>
            )}
          </div>
        </section>
      )}
    </motion.div>
  );
}
