import {
  Camera,
  Check,
  Clock,
  Globe,
  Headphones,
  Heart,
  ImagePlus,
  ListMusic,
  Lock,
  Pencil,
  Search,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { checkProfileAvailability, searchUsers } from '../lib/api.ts';
import { formatListeningDuration, prepareProfileImageDataUrl } from '../lib/imageUpload.ts';
import type { FieldAvailability, PublicUserSummary } from '../types/music.ts';
import { CoverArt } from './CoverArt.tsx';

export function ProfileView() {
  const {
    user,
    profileStats,
    favorites,
    playlists,
    refreshProfile,
    updateProfileInfo,
    uploadProfileMediaFile,
    setPlaylistVisibility,
    openPlaylist,
    openUserProfile,
    setActiveTab,
    showToast,
  } = useApp();

  const [editing, setEditing] = useState(false);
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [nicknameInput, setNicknameInput] = useState('');
  const [bioInput, setBioInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);

  // Live name & nickname uniqueness checks
  const [checkingAvailability, setCheckingAvailability] = useState(false);
  const [displayNameAvail, setDisplayNameAvail] = useState<FieldAvailability | null>(null);
  const [nicknameAvail, setNicknameAvail] = useState<FieldAvailability | null>(null);

  // User search by nickname
  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<PublicUserSummary[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void refreshProfile();
  }, [refreshProfile]);

  useEffect(() => {
    if (!user) return;
    setDisplayNameInput(user.displayName || user.firstName || 'Слушатель');
    setNicknameInput(user.nickname || '');
    setBioInput(user.bio || '');
  }, [user]);

  useEffect(() => {
    if (!editing) {
      setDisplayNameAvail(null);
      setNicknameAvail(null);
      setCheckingAvailability(false);
      return;
    }

    const trimmedName = displayNameInput.trim();
    const cleanNick = nicknameInput.trim().replace(/^@+/, '');
    let active = true;
    setCheckingAvailability(true);

    const timer = window.setTimeout(async () => {
      try {
        const res = await checkProfileAvailability({
          displayName: trimmedName,
          nickname: cleanNick,
        });
        if (!active) return;
        setDisplayNameAvail(res.displayName ?? null);
        setNicknameAvail(cleanNick ? (res.nickname ?? null) : null);
      } catch {
        if (!active) return;
        setDisplayNameAvail(null);
        setNicknameAvail(null);
      } finally {
        if (active) setCheckingAvailability(false);
      }
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [displayNameInput, editing, nicknameInput]);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearchingUsers(true);
      try {
        const res = await searchUsers(userQuery.trim());
        if (active) setUserResults(res.users || []);
      } catch {
        if (active) setUserResults([]);
      } finally {
        if (active) setSearchingUsers(false);
      }
    }, 240);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [userQuery]);

  const handleMediaChange = async (
    e: ChangeEvent<HTMLInputElement>,
    kind: 'avatar' | 'banner'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (kind === 'avatar') setUploadingAvatar(true);
    else setUploadingBanner(true);

    try {
      const prepared = await prepareProfileImageDataUrl(file, kind);
      await uploadProfileMediaFile(kind, prepared);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось обработать изображение');
    } finally {
      if (kind === 'avatar') setUploadingAvatar(false);
      else setUploadingBanner(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;

    const trimmedName = displayNameInput.trim();
    const cleanNick = nicknameInput.trim().replace(/^@+/, '');

    if (displayNameAvail && (!displayNameAvail.valid || !displayNameAvail.available)) {
      showToast(displayNameAvail.message || 'Имя уже занято');
      return;
    }
    if (cleanNick && nicknameAvail && (!nicknameAvail.valid || !nicknameAvail.available)) {
      showToast(nicknameAvail.message || 'Ник уже занят');
      return;
    }

    setSavingProfile(true);
    const ok = await updateProfileInfo({
      displayName: trimmedName || user?.firstName || 'Слушатель',
      nickname: cleanNick ? cleanNick : null,
      bio: bioInput.trim(),
    });
    setSavingProfile(false);
    if (ok) {
      setEditing(false);
    }
  };

  const totalHoursText = formatListeningDuration(profileStats?.listeningSeconds ?? 0);
  const favCount = profileStats?.favoritesCount ?? favorites.length;
  const totalPlaylists = profileStats?.playlistsCount ?? playlists.length;
  const publicPlaylists =
    profileStats?.publicPlaylistsCount ?? playlists.filter((p) => p.isPublic !== false).length;
  const privatePlaylists =
    profileStats?.privatePlaylistsCount ?? playlists.filter((p) => p.isPublic === false).length;
  const tracksPlayed = profileStats?.tracksPlayedCount ?? 0;
  const topArtists = profileStats?.topArtists || [];

  const displayName = user?.displayName || user?.firstName || 'Слушатель';
  const memberDate = profileStats?.memberSince
    ? new Date(profileStats.memberSince).toLocaleDateString('ru-RU', {
        month: 'long',
        year: 'numeric',
      })
    : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 18, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -10, scale: 0.99 }}
      transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-7 pb-10"
    >
      {/* Hidden File Pickers */}
      <input
        ref={avatarInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => void handleMediaChange(e, 'avatar')}
        className="hidden"
      />
      <input
        ref={bannerInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif"
        onChange={(e) => void handleMediaChange(e, 'banner')}
        className="hidden"
      />

      {/* Profile Hero Card (Banner + Avatar + Identity) */}
      <section className="rounded-[28px] rw-surface overflow-hidden">
        {/* Banner */}
        <div className="relative h-40 sm:h-52 w-full bg-[var(--bg-elevated)] overflow-hidden">
          {user?.bannerUrl ? (
            <img
              src={user.bannerUrl}
              alt="Баннер профиля"
              className="w-full h-full object-cover"
            />
          ) : (
            <div
              className="w-full h-full"
              style={{
                background:
                  'radial-gradient(circle at 20% 25%, var(--accent-soft), transparent 58%), radial-gradient(circle at 82% 70%, rgba(56, 189, 248, 0.16), transparent 54%)',
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />

          {/* Banner Upload Control */}
          <div className="absolute top-3 right-3 flex items-center gap-2">
            {user?.bannerUrl && (
              <button
                type="button"
                onClick={() => void updateProfileInfo({ clearBanner: true })}
                aria-label="Удалить баннер"
                title="Удалить баннер"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-black/55 backdrop-blur-md text-white/90 hover:text-rose-400 flex items-center justify-center transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => bannerInputRef.current?.click()}
              disabled={uploadingBanner}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-black/55 backdrop-blur-md text-white text-xs font-medium inline-flex items-center gap-1.5 hover:bg-black/75 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ImagePlus className="w-3.5 h-3.5" />
              <span>{uploadingBanner ? 'Загрузка...' : 'Баннер'}</span>
            </button>
          </div>
        </div>

        {/* Avatar + Name + Edit trigger */}
        <div className="px-5 sm:px-7 pb-6 relative">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-12 sm:-mt-14">
            <div className="flex items-end gap-4 min-w-0">
              <div className="relative shrink-0">
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full overflow-hidden bg-[var(--bg-elevated)] ring-4 ring-[var(--bg-surface)] shadow-xl flex items-center justify-center">
                  {user?.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserIcon className="w-10 h-10 text-[var(--text-muted)]" />
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  aria-label="Загрузить аватарку"
                  title="Загрузить аватарку"
                  className="absolute bottom-0 right-0 min-h-[36px] min-w-[36px] rounded-full bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shadow-lg ring-2 ring-[var(--bg-surface)] hover:brightness-105 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                </button>
              </div>

              <div className="min-w-0 pb-1">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] truncate">
                  {displayName}
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-sm text-[var(--text-muted)] mt-0.5">
                  <span className="font-mono-tabular text-[var(--text-primary)]">
                    {user?.nickname ? `@${user.nickname}` : 'Ник не задан'}
                  </span>
                  {memberDate && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>в MiDi с {memberDate}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {user?.avatarUrl && editing && (
                <button
                  type="button"
                  onClick={() => void updateProfileInfo({ clearAvatar: true })}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] text-xs font-medium text-rose-500 hover:brightness-105 cursor-pointer whitespace-nowrap"
                >
                  Убрать фото
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                  editing
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)]'
                    : 'bg-[var(--accent)] text-[var(--accent-fg)]'
                }`}
              >
                {editing ? <X className="w-4 h-4" /> : <Pencil className="w-3.5 h-3.5" />}
                <span>{editing ? 'Закрыть' : 'Редактировать'}</span>
              </button>
            </div>
          </div>

          {user?.bio && !editing && (
            <p className="text-sm text-[var(--text-muted)] mt-4 max-w-2xl leading-relaxed">
              {user.bio}
            </p>
          )}

          {!user?.nickname && !editing && (
            <p className="text-xs text-[var(--text-muted)] mt-3">
              Укажи уникальный ник в редактировании, чтобы другие слушатели могли находить тебя и смотреть твои публичные плейлисты.
            </p>
          )}

          {/* Profile Editor Form */}
          {editing && (
            <form
              onSubmit={handleSaveProfile}
              className="mt-5 pt-5 border-t border-[var(--border-hairline)] space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-[var(--text-muted)]">Имя в профиле</span>
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    maxLength={50}
                    required
                    placeholder="Как тебя подписывать"
                    className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 ${
                      displayNameAvail && (!displayNameAvail.valid || !displayNameAvail.available)
                        ? 'border-rose-500/80 focus:ring-rose-500'
                        : displayNameAvail?.valid && displayNameAvail?.available
                        ? 'border-emerald-500/60 focus:ring-emerald-500'
                        : 'border-[var(--border-hairline)] focus:ring-[var(--accent)]'
                    }`}
                  />
                  <div className="min-h-[16px] px-0.5 text-[11px] font-medium">
                    {checkingAvailability && displayNameInput.trim() ? (
                      <span className="text-[var(--text-muted)]">Проверяем имя...</span>
                    ) : displayNameAvail ? (
                      <span
                        className={
                          displayNameAvail.valid && displayNameAvail.available
                            ? 'text-emerald-500'
                            : 'text-rose-500'
                        }
                      >
                        {displayNameAvail.valid && displayNameAvail.available
                          ? 'Имя подходит'
                          : displayNameAvail.message || 'Имя уже занято'}
                      </span>
                    ) : null}
                  </div>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-[var(--text-muted)]">
                    Уникальный ник для поиска (3–32, латиница/цифры/_)
                  </span>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm text-[var(--text-muted)] font-mono-tabular">
                      @
                    </span>
                    <input
                      type="text"
                      value={nicknameInput}
                      onChange={(e) => setNicknameInput(e.target.value.replace(/^@+/, ''))}
                      maxLength={32}
                      placeholder="username"
                      className={`w-full min-h-[44px] pl-8 pr-3.5 py-2 rounded-xl bg-[var(--bg-input)] border text-sm font-mono-tabular text-[var(--text-primary)] focus:outline-none focus:ring-2 ${
                        nicknameInput.trim() && nicknameAvail && (!nicknameAvail.valid || !nicknameAvail.available)
                          ? 'border-rose-500/80 focus:ring-rose-500'
                          : nicknameInput.trim() && nicknameAvail?.valid && nicknameAvail?.available
                          ? 'border-emerald-500/60 focus:ring-emerald-500'
                          : 'border-[var(--border-hairline)] focus:ring-[var(--accent)]'
                      }`}
                    />
                  </div>
                  <div className="min-h-[16px] px-0.5 text-[11px] font-medium">
                    {nicknameInput.trim() ? (
                      checkingAvailability ? (
                        <span className="text-[var(--text-muted)]">Проверяем ник...</span>
                      ) : nicknameAvail ? (
                        <span
                          className={
                            nicknameAvail.valid && nicknameAvail.available
                              ? 'text-emerald-500'
                              : 'text-rose-500'
                          }
                        >
                          {nicknameAvail.message}
                        </span>
                      ) : null
                    ) : (
                      <span className="text-[var(--text-muted)]">Необязательно, для поиска</span>
                    )}
                  </div>
                </label>
              </div>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-[var(--text-muted)]">О себе / статус</span>
                <textarea
                  value={bioInput}
                  onChange={(e) => setBioInput(e.target.value)}
                  maxLength={220}
                  rows={2}
                  placeholder="Любимые жанры, настроение или пара слов о вкусе..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] resize-none"
                />
              </label>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Выбрать аватар</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => bannerInputRef.current?.click()}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[var(--bg-elevated)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Выбрать баннер</span>
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={
                    savingProfile ||
                    checkingAvailability ||
                    (displayNameAvail !== null && (!displayNameAvail.valid || !displayNameAvail.available)) ||
                    (Boolean(nicknameInput.trim()) &&
                      nicknameAvail !== null &&
                      (!nicknameAvail.valid || !nicknameAvail.available))
                  }
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Check className="w-4 h-4" />
                  <span>{savingProfile ? 'Сохраняем...' : 'Сохранить'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Truthful Listening Statistics */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            Твоя статистика
          </h2>
          <span className="text-xs text-[var(--text-muted)]">Обновляется в реальном времени</span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl rw-surface p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="text-xs font-medium">Время в музыке</span>
              <Clock className="w-4 h-4 text-[var(--accent)] shrink-0" />
            </div>
            <div className="font-display text-xl sm:text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {totalHoursText}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Фактическое время звучания
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="rounded-2xl rw-surface p-4 space-y-1.5 text-left hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="text-xs font-medium">В избранном</span>
              <Heart className="w-4 h-4 text-[var(--accent)] shrink-0" />
            </div>
            <div className="font-display text-xl sm:text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {favCount}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Сохранённых треков
            </div>
          </button>

          <div className="rounded-2xl rw-surface p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="text-xs font-medium">Плейлисты</span>
              <ListMusic className="w-4 h-4 text-[var(--accent)] shrink-0" />
            </div>
            <div className="font-display text-xl sm:text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {totalPlaylists}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular">
              Публ: {publicPlaylists} · Приват: {privatePlaylists}
            </div>
          </div>

          <div className="rounded-2xl rw-surface p-4 space-y-1.5">
            <div className="flex items-center justify-between text-[var(--text-muted)]">
              <span className="text-xs font-medium">Прослушано</span>
              <Headphones className="w-4 h-4 text-[var(--accent)] shrink-0" />
            </div>
            <div className="font-display text-xl sm:text-2xl font-bold font-mono-tabular text-[var(--text-primary)]">
              {tracksPlayed}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Засчитанных прослушиваний
            </div>
          </div>
        </div>

        {/* Real Top Listened Artists */}
        {(topArtists.length > 0 || user?.showTopArtists === false) && (
          <div className="rounded-2xl rw-surface p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[var(--text-muted)]">
                  Чаще всего в твоих наушниках
                </div>
                {user?.showTopArtists === false && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Видно только тебе — скрыто из публичного профиля
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() =>
                  void updateProfileInfo({
                    showTopArtists: user?.showTopArtists === false,
                  })
                }
                aria-pressed={user?.showTopArtists === false}
                title={
                  user?.showTopArtists === false
                    ? 'Сделать блок видимым всем'
                    : 'Скрыть блок от других слушателей'
                }
                className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                  user?.showTopArtists === false
                    ? 'bg-[var(--bg-elevated)] border-[var(--border-strong)] text-[var(--text-primary)]'
                    : 'bg-[var(--bg-input)] border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {user?.showTopArtists === false ? (
                  <>
                    <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Приватно</span>
                  </>
                ) : (
                  <>
                    <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Видно всем</span>
                  </>
                )}
              </button>
            </div>

            {topArtists.length > 0 ? (
              <div className="space-y-2">
                {topArtists.map((artist, idx) => (
                  <div
                    key={artist.name}
                    className="flex items-center justify-between gap-3 py-1.5 border-b last:border-b-0 border-[var(--border-hairline)]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-mono-tabular text-[var(--text-muted)] w-5 shrink-0">
                        0{idx + 1}
                      </span>
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {artist.name}
                      </span>
                    </div>
                    <div className="text-xs font-mono-tabular text-[var(--text-muted)] shrink-0">
                      {formatListeningDuration(artist.seconds)}
                      {artist.plays > 0 ? ` · ${artist.plays} просл.` : ''}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-[var(--text-muted)] py-1">
                Послушай немного музыки, чтобы здесь появились любимые артисты.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Search Users by Nickname */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4.5 h-4.5 text-[var(--accent)]" />
            <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
              Поиск людей по нику
            </h2>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
            placeholder="Введи @ник или имя слушателя..."
            className="w-full min-h-[46px] pl-11 pr-4 py-2.5 rounded-2xl rw-surface text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
        </div>

        {searchingUsers ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="h-20 rounded-2xl rw-surface animate-pulse opacity-60" />
            <div className="h-20 rounded-2xl rw-surface animate-pulse opacity-60" />
          </div>
        ) : userResults.length === 0 ? (
          <div className="rounded-2xl rw-surface p-5 text-sm text-[var(--text-muted)]">
            {userQuery.trim()
              ? `По запросу «${userQuery.trim()}» пользователи не найдены.`
              : 'Пока нет других пользователей с публичным ником. Задай свой ник выше и поделись им с друзьями.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {userResults.map((person) => (
              <motion.button
                key={person.id}
                type="button"
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.985 }}
                onClick={() => openUserProfile(person.nickname || person.id)}
                className="rounded-2xl rw-surface hover:border-[var(--border-strong)] p-3.5 text-left flex items-center gap-3.5 cursor-pointer transition-colors"
              >
                <div className="w-12 h-12 rounded-full overflow-hidden bg-[var(--bg-elevated)] shrink-0 flex items-center justify-center ring-1 ring-[var(--border-hairline)]">
                  {person.avatarUrl ? (
                    <img
                      src={person.avatarUrl}
                      alt={person.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserIcon className="w-5 h-5 text-[var(--text-muted)]" />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    {person.displayName}
                  </div>
                  <div className="text-xs font-mono-tabular text-[var(--accent)] truncate">
                    {person.nickname ? `@${person.nickname}` : 'Профиль'}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] font-mono-tabular mt-0.5 truncate">
                    {person.publicPlaylistsCount} публ. плейл. · {person.favoritesCount} избр. ·{' '}
                    {formatListeningDuration(person.listeningSeconds)}
                  </div>
                </div>
              </motion.button>
            ))}
          </div>
        )}
      </section>

      {/* Own Playlists with quick Public / Private switch */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            Твои плейлисты и доступ
          </h2>
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer"
          >
            Все в медиатеке
          </button>
        </div>

        {playlists.length === 0 ? (
          <div className="rounded-2xl rw-surface p-5 text-sm text-[var(--text-muted)]">
            У тебя пока нет плейлистов. Создай плейлист во вкладке «Медиатека» и выбери, будет ли он публичным или приватным.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {playlists.map((pl) => {
              const isPub = pl.isPublic !== false;
              return (
                <div
                  key={pl.id}
                  className="rounded-2xl rw-surface p-3 flex items-center gap-3.5"
                >
                  <button
                    type="button"
                    onClick={() => openPlaylist(pl.id)}
                    className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <div className="w-14 h-14 rounded-xl overflow-hidden bg-[var(--bg-elevated)] shrink-0 flex items-center justify-center">
                      {pl.coverUrl ? (
                        <CoverArt src={pl.coverUrl} alt={pl.title} className="w-full h-full rounded-xl" />
                      ) : (
                        <ListMusic className="w-6 h-6 text-[var(--accent)]/80" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent)] truncate">
                        {pl.title}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono-tabular mt-0.5 truncate">
                        {pl.trackCount} тр. · {isPub ? 'Публичный' : 'Приватный'}
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void setPlaylistVisibility(pl.id, !isPub)}
                    title={isPub ? 'Сделать приватным' : 'Сделать публичным'}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors whitespace-nowrap ${
                      isPub
                        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] hover:text-[var(--accent)]'
                        : 'bg-[var(--bg-input)] border border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {isPub ? <Globe className="w-3.5 h-3.5 text-[var(--accent)]" /> : <Lock className="w-3.5 h-3.5" />}
                    <span>{isPub ? 'Публичный' : 'Приватный'}</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </motion.div>
  );
}
