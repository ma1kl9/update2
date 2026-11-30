import { Check, ListMusic, Plus, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../context/AppContext.tsx';
import { fetchTrackPlaylistIds } from '../lib/api.ts';
import { CoverArt } from './CoverArt.tsx';

export function PlaylistPickerSheet() {
  const {
    playlistPickerTrack,
    closePlaylistPicker,
    playlists,
    createPlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
  } = useApp();

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [newTitle, setNewTitle] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!playlistPickerTrack) return;
    let active = true;
    fetchTrackPlaylistIds(playlistPickerTrack.id)
      .then((res) => {
        if (active) setSelectedIds(new Set(res.playlistIds));
      })
      .catch(() => {
        if (active) setSelectedIds(new Set());
      });
    return () => {
      active = false;
    };
  }, [playlistPickerTrack]);

  const handleTogglePlaylist = async (playlistId: string) => {
    if (!playlistPickerTrack) return;
    const exists = selectedIds.has(playlistId);
    if (exists) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(playlistId);
        return next;
      });
      await removeTrackFromPlaylist(playlistId, playlistPickerTrack.id);
    } else {
      setSelectedIds((prev) => new Set(prev).add(playlistId));
      await addTrackToPlaylist(playlistId, playlistPickerTrack);
    }
  };

  const handleCreateAndAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!playlistPickerTrack || !newTitle.trim() || creating) return;
    setCreating(true);
    const created = await createPlaylist(newTitle.trim());
    if (created) {
      await addTrackToPlaylist(created.id, playlistPickerTrack);
      setSelectedIds((prev) => new Set(prev).add(created.id));
      setNewTitle('');
    }
    setCreating(false);
  };

  return (
    <AnimatePresence>
      {playlistPickerTrack && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm"
          onClick={closePlaylistPicker}
        >
          <motion.div
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 400, damping: 32 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl rw-surface p-5 pb-safe max-h-[82vh] flex flex-col gap-4 shadow-2xl"
          >
            <div className="w-10 h-1.5 bg-[var(--text-muted)]/30 rounded-full mx-auto sm:hidden" />

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CoverArt
                  src={playlistPickerTrack.coverUrl}
                  alt={playlistPickerTrack.title}
                  className="w-11 h-11 rounded-xl"
                />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                    Добавить в плейлист
                  </div>
                  <div className="text-xs text-[var(--text-muted)] truncate">
                    {playlistPickerTrack.title}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={closePlaylistPicker}
                aria-label="Закрыть"
                className="min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateAndAdd} className="flex items-center gap-2">
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Новый плейлист..."
                maxLength={80}
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="submit"
                disabled={!newTitle.trim() || creating}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--accent)] text-[var(--accent-fg)] font-semibold text-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Создать</span>
              </button>
            </form>

            <div className="overflow-y-auto space-y-1.5 pr-1">
              {playlists.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] text-center py-6">
                  У тебя пока нет плейлистов — создай первый прямо выше.
                </p>
              ) : (
                playlists.map((pl) => {
                  const checked = selectedIds.has(pl.id);
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => void handleTogglePlaylist(pl.id)}
                      className="w-full min-h-[56px] px-3 py-2 rounded-xl hover:bg-[var(--bg-elevated)]/60 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-lg bg-[var(--bg-elevated)] border border-[var(--border-hairline)] flex items-center justify-center shrink-0 overflow-hidden">
                          {pl.coverUrl ? (
                            <CoverArt src={pl.coverUrl} alt={pl.title} className="w-full h-full rounded-lg" />
                          ) : (
                            <ListMusic className="w-4 h-4 text-[var(--accent)]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                            {pl.title}
                          </div>
                          <div className="text-xs text-[var(--text-muted)] font-mono-tabular">
                            {pl.trackCount} треков
                          </div>
                        </div>
                      </div>

                      <div
                        className={`w-6 h-6 rounded-md flex items-center justify-center border shrink-0 transition-colors ${
                          checked
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]'
                            : 'border-[var(--border-strong)] text-transparent'
                        }`}
                      >
                        <Check className="w-4 h-4" />
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
