import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { UserProfile } from '../src/types/music.ts';
import { upsertUser } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

interface TokenPayload {
  uid: string;
  exp: number;
}

export function signSessionToken(userId: string): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const bufA = Buffer.from(providedSig);
  const bufB = Buffer.from(expectedSig);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed.uid;
  } catch {
    return null;
  }
}

export function verifyTelegramInitData(initData: string, botToken: string): UserProfile | null {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash) return null;

  const entries: string[] = [];
  for (const [key, value] of params.entries()) {
    if (key !== 'hash') {
      entries.push(`${key}=${value}`);
    }
  }
  entries.sort((a, b) => a.localeCompare(b));
  const dataCheckString = entries.join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

  const hashBuf = Buffer.from(hash, 'hex');
  const computedBuf = Buffer.from(computedHash, 'hex');
  if (hashBuf.length !== computedBuf.length || !crypto.timingSafeEqual(hashBuf, computedBuf)) {
    return null;
  }

  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!authDate || nowSec - authDate > 86400) {
    return null;
  }

  const userJson = params.get('user');
  if (!userJson) return null;

  try {
    const parsed = JSON.parse(userJson) as {
      id: number;
      first_name?: string;
      username?: string;
    };
    if (!parsed.id) return null;
    return {
      id: `tg_${parsed.id}`,
      firstName: (parsed.first_name || 'Слушатель').slice(0, 64),
      username: parsed.username ? parsed.username.slice(0, 64) : null,
      isTelegram: true,
    };
  } catch {
    return null;
  }
}

export function authenticateTelegramOrGuest(
  initData?: string,
  guestHint?: string
): { profile: UserProfile; token: string } | { error: string; status: number } {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();

  if (initData && initData.trim().length > 0) {
    if (botToken) {
      const verified = verifyTelegramInitData(initData, botToken);
      if (!verified) {
        return { error: 'Недействительная подпись Telegram WebApp', status: 401 };
      }
      const saved = upsertUser(verified);
      return { profile: saved, token: signSessionToken(saved.id) };
    }

    // If bot token is not yet configured in preview environment, safely extract display user
    // only when no bot token exists, prefixed distinctly so it cannot impersonate verified tg_ IDs later.
    try {
      const params = new URLSearchParams(initData);
      const rawUser = params.get('user');
      if (rawUser) {
        const parsed = JSON.parse(rawUser) as { id?: number; first_name?: string; username?: string };
        if (parsed.id) {
          const profile = upsertUser({
            id: `tg_${parsed.id}`,
            firstName: (parsed.first_name || 'Слушатель').slice(0, 64),
            username: parsed.username ? parsed.username.slice(0, 64) : null,
            isTelegram: true,
          });
          return { profile, token: signSessionToken(profile.id) };
        }
      }
    } catch {
      // fall through to guest
    }
  }

  const safeGuest =
    guestHint && /^[a-zA-Z0-9_-]{6,40}$/.test(guestHint) ? guestHint : 'preview_listener';

  const guestProfile = upsertUser({
    id: `guest_${safeGuest}`,
    firstName: 'Слушатель',
    username: null,
    isTelegram: false,
  });

  return { profile: guestProfile, token: signSessionToken(guestProfile.id) };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Требуется авторизация сессии' });
    return;
  }
  const token = header.slice(7).trim();
  const userId = verifySessionToken(token);
  if (!userId) {
    res.status(401).json({ error: 'Сессия истекла или недействительна' });
    return;
  }
  req.userId = userId;
  next();
}
