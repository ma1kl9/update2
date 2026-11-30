import crypto from 'crypto';
import type { Request, Response } from 'express';
import {
  getFavorites,
  getPlaylists,
  getProfileStats,
  getUserProfileRecord,
  upsertUser,
} from './db.ts';
import { searchCatalog } from './musicService.ts';

interface TelegramUpdate {
  update_id: number;
  message?: {
    message_id: number;
    from?: { id: number; first_name?: string; username?: string };
    chat: { id: number };
    text?: string;
  };
  inline_query?: {
    id: string;
    from: { id: number; first_name?: string; username?: string };
    query: string;
  };
}

function getBotToken(): string | null {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  return token && token.length > 10 ? token : null;
}

function getWebhookSecret(): string | null {
  const raw = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!raw) return null;
  if (/^[A-Za-z0-9_-]{1,256}$/.test(raw)) return raw;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function formatListeningTimeRu(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds < 60) {
    return `${Math.max(0, Math.floor(totalSeconds))} сек`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours <= 0) return `${mins} мин`;
  if (mins === 0) return `${hours} ч`;
  return `${hours} ч ${mins} мин`;
}

export function resolveAppUrl(req?: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL' && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  if (req) {
    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || req.protocol || 'https';
    if (host) {
      return `${proto}://${host}`;
    }
  }
  return 'http://localhost:3000';
}

async function callTelegramApi(method: string, body: Record<string, unknown>): Promise<unknown> {
  const token = getBotToken();
  if (!token) return null;

  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    return await response.json().catch(() => null);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network error';
    return { ok: false, description: `Нет связи с api.telegram.org (${message})` };
  }
}

export async function getBotStatus(appUrl: string): Promise<{
  configured: boolean;
  botUsername: string | null;
  webhookUrl: string;
}> {
  const token = getBotToken();
  const webhookUrl = `${appUrl}/api/telegram/webhook`;
  if (!token) {
    return { configured: false, botUsername: null, webhookUrl };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, {
      signal: AbortSignal.timeout(4000),
    });
    const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
    return {
      configured: true,
      botUsername: data?.ok ? (data.result?.username ?? null) : null,
      webhookUrl,
    };
  } catch {
    return { configured: true, botUsername: null, webhookUrl };
  }
}

export async function registerBotWebhook(appUrl: string): Promise<{ ok: boolean; description?: string }> {
  const token = getBotToken();
  if (!token) {
    return { ok: false, description: 'Переменная TELEGRAM_BOT_TOKEN не задана в настройках окружения' };
  }

  const webhookUrl = `${appUrl}/api/telegram/webhook`;
  const secret = getWebhookSecret();
  const payload: Record<string, unknown> = {
    url: webhookUrl,
    allowed_updates: ['message', 'inline_query'],
  };
  if (secret) {
    payload.secret_token = secret;
  }

  const webhookRes = (await callTelegramApi('setWebhook', payload)) as {
    ok?: boolean;
    description?: string;
  } | null;

  await callTelegramApi('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'MiDi',
      web_app: { url: appUrl },
    },
  });

  await callTelegramApi('setMyCommands', {
    commands: [
      { command: 'start', description: 'Открыть MiDi и сводку профиля' },
      { command: 'profile', description: 'Твоя точная статистика и профиль' },
      { command: 'favs', description: 'Твои избранные треки' },
      { command: 'playlists', description: 'Твои плейлисты и приватность' },
      { command: 'search', description: 'Быстрый поиск треков' },
      { command: 'wave', description: 'Запустить Мою волну' },
    ],
  });

  return {
    ok: Boolean(webhookRes?.ok),
    description: webhookRes?.description || (webhookRes?.ok ? 'Webhook установлен' : 'Ошибка Telegram API'),
  };
}

function buildProfileSummaryMessage(userId: string): string {
  const profile = getUserProfileRecord(userId);
  const stats = getProfileStats(userId, true);
  const name = profile?.displayName || profile?.firstName || 'Слушатель';
  const nickLine = profile?.nickname ? `Ник для поиска: @${profile.nickname}` : 'Ник для поиска: не указан (можно задать во вкладке Профиль)';
  const topArtistText =
    stats.topArtists.length > 0
      ? `\nТоп артисты:\n${stats.topArtists
          .slice(0, 3)
          .map((a, idx) => `${idx + 1}. ${a.name} — ${formatListeningTimeRu(a.seconds)}`)
          .join('\n')}`
      : '';

  return (
    `Профиль MiDi — ${name}\n` +
    `${nickLine}\n\n` +
    `Время в музыке: ${formatListeningTimeRu(stats.listeningSeconds)}\n` +
    `Прослушано треков: ${stats.tracksPlayedCount}\n` +
    `В избранном: ${stats.favoritesCount}\n` +
    `Плейлисты: ${stats.playlistsCount} (публичных: ${stats.publicPlaylistsCount}, приватных: ${stats.privatePlaylistsCount})` +
    topArtistText
  );
}

export async function handleTelegramWebhook(req: Request, res: Response): Promise<void> {
  const expectedSecret = getWebhookSecret();
  if (expectedSecret) {
    const received = String(req.headers['x-telegram-bot-api-secret-token'] || '');
    const bufA = Buffer.from(received);
    const bufB = Buffer.from(expectedSecret);
    if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
      res.status(403).json({ ok: false });
      return;
    }
  }

  const update = req.body as TelegramUpdate | undefined;
  if (!update) {
    res.json({ ok: true });
    return;
  }

  const appUrl = resolveAppUrl(req);

  try {
    if (update.message?.text) {
      const chatId = update.message.chat.id;
      const text = update.message.text.trim();
      const from = update.message.from;
      const userId = from?.id ? `tg_${from.id}` : null;

      if (userId && from) {
        upsertUser({
          id: userId,
          firstName: (from.first_name || 'Слушатель').slice(0, 64),
          username: from.username ? from.username.slice(0, 64) : null,
          isTelegram: true,
        });
      }

      if (text.startsWith('/start') || text.startsWith('/wave')) {
        const stats = userId ? getProfileStats(userId, true) : null;
        const statsLine = stats
          ? `\n\nТвоя статистика сейчас:\n• В музыке: ${formatListeningTimeRu(stats.listeningSeconds)}\n• В избранном: ${stats.favoritesCount} тр.\n• Плейлистов: ${stats.playlistsCount} (публ. ${stats.publicPlaylistsCount})`
          : '';

        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text:
            'MiDi — музыка без цензуры прямо в Telegram.\n\n' +
            '• Персональная «Моя волна»\n' +
            '• Профиль с обложкой, баннером, статистикой и поиском по нику\n' +
            '• Публичные и приватные плейлисты' +
            statsLine +
            '\n\nКоманды бота: /profile, /favs, /playlists, /search',
          reply_markup: {
            inline_keyboard: [[{ text: 'Открыть MiDi', web_app: { url: appUrl } }]],
          },
        });
      } else if ((text.startsWith('/profile') || text.startsWith('/stats')) && userId) {
        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: buildProfileSummaryMessage(userId),
          reply_markup: {
            inline_keyboard: [[{ text: 'Открыть профиль в MiDi', web_app: { url: appUrl } }]],
          },
        });
      } else if (text.startsWith('/playlists') && userId) {
        const playlists = getPlaylists(userId, false);
        const listText =
          playlists.length > 0
            ? playlists
                .slice(0, 12)
                .map(
                  (pl, idx) =>
                    `${idx + 1}. ${pl.title} (${pl.trackCount} тр.) — ${
                      pl.isPublic ? 'Публичный' : 'Приватный'
                    }`
                )
                .join('\n')
            : 'У тебя пока нет плейлистов. Создай первый во вкладке «Медиатека» или «Профиль».';

        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: `Твои плейлисты (${playlists.length}):\n\n${listText}`,
          reply_markup: {
            inline_keyboard: [[{ text: 'Управлять плейлистами', web_app: { url: appUrl } }]],
          },
        });
      } else if (text.startsWith('/favs') && userId) {
        const allFavs = getFavorites(userId);
        const favs = allFavs.slice(0, 10);
        const listText =
          favs.length > 0
            ? favs
                .map((t, i) => `${i + 1}. ${t.artists.map((a) => a.name).join(', ')} — ${t.title}`)
                .join('\n')
            : 'Твой список избранного пока пуст. Открой Mini App и поставь лайк первому треку.';

        await callTelegramApi('sendMessage', {
          chat_id: chatId,
          text: `Избранные треки (всего ${allFavs.length}):\n\n${listText}`,
          reply_markup: {
            inline_keyboard: [[{ text: 'Открыть медиатеку', web_app: { url: appUrl } }]],
          },
        });
      } else if (text.startsWith('/search')) {
        const q = text.replace(/^\/search\s*/i, '').trim();
        if (!q) {
          await callTelegramApi('sendMessage', {
            chat_id: chatId,
            text: 'Напиши запрос после команды, например: /search Miyagi',
          });
        } else {
          const found = await searchCatalog(q);
          const top = found.tracks.slice(0, 5);
          const body =
            top.length > 0
              ? top
                  .map((t, i) => `${i + 1}. ${t.artists.map((a) => a.name).join(', ')} — ${t.title}`)
                  .join('\n')
              : 'По этому запросу ничего не найдено.';
          await callTelegramApi('sendMessage', {
            chat_id: chatId,
            text: `Результаты по «${q}»:\n\n${body}`,
            reply_markup: {
              inline_keyboard: [[{ text: 'Слушать в MiDi', web_app: { url: appUrl } }]],
            },
          });
        }
      }
    } else if (update.inline_query) {
      if (update.inline_query.from?.id) {
        upsertUser({
          id: `tg_${update.inline_query.from.id}`,
          firstName: (update.inline_query.from.first_name || 'Слушатель').slice(0, 64),
          username: update.inline_query.from.username
            ? update.inline_query.from.username.slice(0, 64)
            : null,
          isTelegram: true,
        });
      }
      const q = update.inline_query.query.trim();
      if (q.length >= 2) {
        const found = await searchCatalog(q);
        const results = found.tracks
          .filter((t) => t.audioUrl)
          .slice(0, 10)
          .map((t) => ({
            type: 'audio',
            id: t.id.slice(0, 64),
            audio_url: t.audioUrl,
            title: t.title,
            performer: t.artists.map((a) => a.name).join(', '),
            audio_duration: t.durationSec || 30,
          }));

        await callTelegramApi('answerInlineQuery', {
          inline_query_id: update.inline_query.id,
          results,
          cache_time: 60,
        });
      }
    }
  } catch (err) {
    console.error('Telegram webhook handler error:', err);
  }

  res.json({ ok: true });
}
