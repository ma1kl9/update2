import { ArrowLeft, Globe, ListMusic, Lock, Pencil, Play, Shuffle, Trash2 } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchPlaylistDetail, fetchPublicPlaylistDetail } from '../lib/api.ts';
import type { Playlist } from '../types/music.ts';
import { CoverArt } from './CoverArt.tsx';
import { TrackRow } from './TrackRow.tsx';

export function PlaylistDetailView({
  id,
  ownerUserId,
}: {
  id: string;
  ownerUserId?: string;
}) {
  const {
    user,
    goBack,
    playQueue,
    renamePlaylist,
    setPlaylistVisibility,
    deletePlaylist,
    removeTrackFromPlaylist,
    openUserProfile,
  } = useApp();
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [titleInput, setTitleInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [publicInput, setPublicInput] = useState(true);

  const isOwner = !ownerUserId || ownerUserId === user?.id;

  const load = async () => {
    setLoading(true);
    try {
      const res = isOwner
        ? await fetchPlaylistDetail(id)
        : await fetchPublicPlaylistDetail(ownerUserId!, id);
      setPlaylist(res.playlist);
      setTitleInput(res.playlist.title);
      setDescInput(res.playlist.description);
      setPublicInput(res.playlist.isPublic !== false);
    } catch {
      setPlaylist(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, ownerUserId]);

  const handleSaveMeta = async (e: FormEvent) => {
    e.preventDefault();
    if (!titleInput.trim() || !playlist || !isOwner) return;
    await renamePlaylist(playlist.id, titleInput.trim(), descInput.trim(), publicInput);
    setPlaylist({
      ...playlist,
      title: titleInput.trim(),
      description: descInput.trim(),
      isPublic: publicInput,
    });
    setEditing(false);
  };

  const handleToggleVisibility = async () => {
    if (!playlist || !isOwner) return;
    const nextPublic = playlist.isPublic === false;
    await setPlaylistVisibility(playlist.id, nextPublic);
    setPlaylist({ ...playlist, isPublic: nextPublic });
    setPublicInput(nextPublic);
  };

  const handleRemoveTrack = async (trackId: string) => {
    if (!playlist || !isOwner) return;
    await removeTrackFromPlaylist(playlist.id, trackId);
    setPlaylist((prev) =>
      prev
        ? {
            ...prev,
            tracks: (prev.tracks || []).filter((t) => t.id !== trackId),
            trackCount: Math.max(0, prev.trackCount - 1),
          }
        : null
    );
  };

  const tracks = playlist?.tracks || [];
  const isPublic = playlist?.isPublic !== false;

  return (
    <motion.div
      initial={{ opacity: 0, x: 24, scale: 0.985 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -16, scale: 0.99 }}
      transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-6 pb-8"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={goBack}
            aria-label="Назад"
            className="min-h-[44px] min-w-[44px] rounded-xl rw-surface hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <span className="text-sm font-medium text-[var(--text-muted)] truncate">
            {isOwner ? 'Плейлист' : 'Публичный плейлист'}
          </span>
        </div>

        {playlist && isOwner && (
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleVisibility()}
              aria-label={isPublic ? 'Сделать приватным' : 'Сделать публичным'}
              title={isPublic ? 'Плейлист публичный (нажми, чтобы скрыть)' : 'Плейлист приватный (нажми, чтобы открыть)'}
              className="min-h-[44px] px-3.5 rounded-xl rw-surface hover:border-[var(--border-strong)] inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer whitespace-nowrap"
            >
              {isPublic ? (
                <Globe className="w-4 h-4 text-[var(--accent)]" />
              ) : (
                <Lock className="w-4 h-4 text-[var(--text-muted)]" />
              )}
              <span>{isPublic ? 'Публичный' : 'Приватный'}</span>
            </button>

            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              aria-label="Редактировать плейлист"
              className="min-h-[44px] min-w-[44px] rounded-xl rw-surface hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => void deletePlaylist(playlist.id)}
              aria-label="Удалить плейлист"
              className="min-h-[44px] min-w-[44px] rounded-xl rw-surface hover:border-rose-500/40 flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="h-44 rounded-3xl rw-surface animate-pulse opacity-60" />
      ) : !playlist ? (
        <div className="rounded-2xl rw-surface p-6 text-center text-sm text-[var(--text-muted)]">
          Плейлист не найден или скрыт автором.
        </div>
      ) : (
        <>
          <section className="rounded-3xl rw-surface p-5 sm:p-7 flex flex-col sm:flex-row sm:items-end gap-5">
            <div className="w-32 h-32 sm:w-40 sm:h-40 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-center overflow-hidden shrink-0">
              {playlist.coverUrl ? (
                <CoverArt src={playlist.coverUrl} alt={playlist.title} className="w-full h-full rounded-2xl" />
              ) : (
                <ListMusic className="w-12 h-12 text-[var(--accent)]/80" />
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-3">
              {editing && isOwner ? (
                <form onSubmit={handleSaveMeta} className="space-y-2.5">
                  <input
                    type="text"
                    value={titleInput}
                    onChange={(e) => setTitleInput(e.target.value)}
                    required
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)]"
                  />
                  <input
                    type="text"
                    value={descInput}
                    onChange={(e) => setDescInput(e.target.value)}
                    placeholder="Описание"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-strong)] text-sm text-[var(--text-primary)]"
                  />
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)]">
                    <button
                      type="button"
                      onClick={() => setPublicInput(true)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                        publicInput
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      <span>Публичный</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPublicInput(false)}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                        !publicInput
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>Приватный</span>
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] text-xs font-semibold cursor-pointer"
                    >
                      Сохранить
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="min-h-[40px] px-4 py-1.5 rounded-xl bg-[var(--bg-elevated)] text-xs text-[var(--text-primary)] cursor-pointer"
                    >
                      Отмена
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <div>
                    <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] [text-wrap:balance]">
                      {playlist.title}
                    </h1>
                    {playlist.description && (
                      <p className="text-sm text-[var(--text-muted)] mt-1">{playlist.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] font-mono-tabular mt-1.5">
                      <span>{tracks.length} треков</span>
                      <span aria-hidden="true">·</span>
                      <span>{isPublic ? 'Публичный' : 'Приватный'}</span>
                      {!isOwner && playlist.ownerName && ownerUserId && (
                        <>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => openUserProfile(playlist.ownerNickname || ownerUserId)}
                            className="text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            {playlist.ownerName}
                            {playlist.ownerNickname ? ` (@${playlist.ownerNickname})` : ''}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {tracks.length > 0 && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => playQueue(tracks, 0)}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current" />
                        <span>Слушать</span>
                      </motion.button>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          const shuffled = [...tracks].sort(() => Math.random() - 0.5);
                          playQueue(shuffled, 0);
                        }}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[var(--bg-elevated)] text-[var(--text-primary)] text-sm font-medium inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Shuffle className="w-4 h-4" />
                        <span>Вперемешку</span>
                      </motion.button>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>

          {tracks.length === 0 ? (
            <div className="rounded-2xl rw-surface p-8 text-center text-sm text-[var(--text-muted)]">
              {isOwner
                ? 'В этом плейлисте пока нет треков. Нажми «+» рядом с любым треком в поиске или волне, чтобы добавить его сюда.'
                : 'В этом плейлисте пока нет треков.'}
            </div>
          ) : (
            <div className="space-y-0.5">
              {tracks.map((track, idx) => (
                <TrackRow
                  key={track.id}
                  track={track}
                  trackList={tracks}
                  index={idx}
                  onRemoveFromPlaylist={isOwner ? handleRemoveTrack : undefined}
                />
              ))}
            </div>
          )}
        </>
      )}
    </motion.div>
  );
}
