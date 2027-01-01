import dotenv from 'dotenv';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import express, { NextFunction, Request, Response } from 'express';

const execFileAsync = promisify(execFile);

dotenv.config({ path: '.env.local' });
dotenv.config();
import { createServer as createViteServer } from 'vite';
import { WebSocket, WebSocketServer } from 'ws';
import { registerVideoExportRoutes } from './serverVideoExport';
import {
  buildCloudinary480pUrl,
  buildCloudinaryPosterUrl,
  getCloudinaryEnvConfig,
  getLastCloudinaryError,
  isCloudinaryConfigured,
  uploadImageToCloudinary,
  uploadMusicToCloudinary,
  uploadVideoToCloudinary,
} from './server/cloudinary';
import { getVideoStorageProvider } from './server/videoStorage';
import {
  classifyVideoServiceError,
  isPermanentVideoUrl,
  validateVideoUploadPolicy,
  VIDEO_UPLOAD_POLICY,
} from './src/lib/videoPolicy';
import {
  ADMIN_ALLOWED_EMAILS,
  BOOST_PACKAGES,
  COIN_PACKAGES,
  GIFTS,
  INITIAL_APP_STATE,
  MAX_COHOST_GUESTS,
  UGX_PER_COIN,
} from './src/data/seedData';
import { COUNTRY_CONFIGS, convertUgxAmount } from './src/lib/currency';
import type {
  AnalyticsEvent,
  AppState,
  BookingQuote,
  BookingQuoteStatus,
  BusinessEnquiry,
  BusinessServiceItem,
  CashOutRecord,
  ChatAttachment,
  ChatMessage,
  ChatThread,
  CountryCode,
  CreatorReview,
  EncryptedChatEnvelope,
  EnquiryAttachment,
  GiftId,
  LiveCategory,
  LiveGuest,
  LiveStream,
  NotificationItem,
  NotificationPreferences,
  PaymentReceipt,
  PrivacySetting,
  PrivacySettings,
  ReportItem,
  SoundTrack,
  StoryItem,
  User,
  UserRole,
  VideoCategory,
  VideoPost,
} from './src/types';

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(process.cwd(), '.spark-data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const CHUNKS_DIR = path.resolve(UPLOADS_DIR, 'chunks');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');
if (!STORE_FILE.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}
fs.mkdirSync(UPLOADS_DIR, { recursive: true });
fs.mkdirSync(CHUNKS_DIR, { recursive: true });

function isImageUrlPath(url: string): boolean {
  const clean = url.toLowerCase().split('?')[0].split('#')[0];
  return /\.(jpg|jpeg|png|webp|gif|svg|bmp|avif)$/i.test(clean);
}

function getCloudinaryServerConfig() {
  return getCloudinaryEnvConfig();
}

function buildCloudinary480pFallback(url: string): string | undefined {
  return buildCloudinary480pUrl(url);
}

function buildCloudinaryPoster(url: string): string | undefined {
  return buildCloudinaryPosterUrl(url);
}

function getOrCreateSessionSecret(): string {
  const fromEnv = (process.env.SESSION_SECRET || '').trim();
  if (fromEnv) return fromEnv;
  const secretPath = path.resolve(DATA_DIR, 'session.secret');
  if (secretPath.startsWith(DATA_DIR + path.sep)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      if (fs.existsSync(secretPath)) {
        const saved = fs.readFileSync(secretPath, 'utf8').trim();
        if (saved.length >= 32) return saved;
      }
      const fresh = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(secretPath, fresh, { mode: 0o600 });
      return fresh;
    } catch {
      // Fallback below
    }
  }
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_SECRET = getOrCreateSessionSecret();

interface StoredDatabase {
  state: AppState;
  userPasswordHashes: Record<string, string>;
  adminPasswordHash: string | null;
}

interface AuthTokenPayload {
  sub: string;
  kind: 'user' | 'admin';
  email?: string;
  exp: number;
}

interface AuthenticatedSocket {
  ws: WebSocket;
  clientId: string;
  userId: string | null;
  liveId: string | null;
  isAlive: boolean;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function constantTimeCompareStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signToken(payload: AuthTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string | undefined): AuthTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  const bufA = Buffer.from(sig);
  const bufB = Buffer.from(expectedSig);
  if (bufA.length !== bufB.length || !crypto.timingSafeEqual(bufA, bufB)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as AuthTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isSafeMediaUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('data:video/')) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function formatTimeNow(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function createInitialDb(): StoredDatabase {
  const cloned = JSON.parse(JSON.stringify(INITIAL_APP_STATE)) as AppState;
  const userPasswordHashes: Record<string, string> = {};

  cloned.users = cloned.users.map((u) => {
    if (u.password) {
      userPasswordHashes[u.id] = hashPassword(u.password);
    }
    const clean = { ...u, blockedUserIds: u.blockedUserIds || [] };
    delete clean.password;
    return clean;
  });

  cloned.chats = cloned.chats.map((c) => ({
    ...c,
    participantIds: c.participantIds || [c.participantId],
  }));

  cloned.videos = cloned.videos.map((v) => ({
    ...v,
    viewsCount: v.viewsCount ?? Math.max(120, v.likesCount * 4),
    watchTimeSec: v.watchTimeSec ?? Math.max(240, v.likesCount * 12),
    completionsCount: v.completionsCount ?? Math.max(40, v.likesCount),
    likedByUserIds: [],
    viewedByUserIds: v.viewedByUserIds || [],
  }));

  cloned.enquiries = cloned.enquiries || [];
  cloned.paymentReceipts = cloned.paymentReceipts || [];
  cloned.analyticsEvents = cloned.analyticsEvents || [];
  cloned.uploadedSounds = cloned.uploadedSounds || [];

  return {
    state: cloned,
    userPasswordHashes,
    adminPasswordHash: null,
  };
}

function loadStore(): StoredDatabase {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_FILE)) {
      const initial = createInitialDb();
      saveStore(initial);
      return initial;
    }
    const raw = fs.readFileSync(STORE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredDatabase;
    if (!parsed?.state?.users || !parsed?.state?.videos) {
      const initial = createInitialDb();
      saveStore(initial);
      return initial;
    }
    const now = Date.now();
    parsed.state.stories = (parsed.state.stories || []).filter(
      (s) => s.expiresAt > now
    );
    parsed.userPasswordHashes = parsed.userPasswordHashes || {};
    parsed.state.users = parsed.state.users
      .filter((u) => u && u.id !== 'user-demo')
      .map((u) => {
        if (u.password && !parsed.userPasswordHashes[u.id]) {
          parsed.userPasswordHashes[u.id] = hashPassword(u.password);
        }
        const clean = {
          ...u,
          blockedUserIds: u.blockedUserIds || [],
          services: Array.isArray(u.services) ? u.services : [],
          verifiedJobsCount: u.verifiedJobsCount ?? 0,
          realEarningsUgx: u.realEarningsUgx ?? 0,
        };
        delete clean.password;
        return clean;
      });
    delete parsed.userPasswordHashes['user-demo'];
    parsed.state.videos = (parsed.state.videos || [])
      .filter((v) => v && v.creatorId !== 'user-demo' && v.id !== 'vid-demo-1')
      .map((v) => ({
        ...v,
        isVideoFile: isImageUrlPath(v.mediaUrl) ? false : v.isVideoFile,
      }));
    parsed.state.chats = (parsed.state.chats || [])
      .filter((c) => {
        const parts = c.participantIds || [];
        return !parts.includes('user-demo');
      })
      .map((c) => ({
        ...c,
        participantIds: c.participantIds || [c.participantId],
      }));
    parsed.state.enquiries = Array.isArray(parsed.state.enquiries) ? parsed.state.enquiries : [];
    parsed.state.paymentReceipts = Array.isArray(parsed.state.paymentReceipts) ? parsed.state.paymentReceipts : [];
    parsed.state.analyticsEvents = Array.isArray(parsed.state.analyticsEvents) ? parsed.state.analyticsEvents : [];
    parsed.state.notifications = Array.isArray(parsed.state.notifications) ? parsed.state.notifications : [];
    parsed.state.uploadedSounds = Array.isArray(parsed.state.uploadedSounds) ? parsed.state.uploadedSounds : [];
    return parsed;
  } catch {
    return createInitialDb();
  }
}

function saveStore(db: StoredDatabase): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpFile = path.resolve(DATA_DIR, `store.${process.pid}.tmp.json`);
  if (!tmpFile.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid temp store path');
  }
  fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}

function sanitizeUser(u: User): User {
  const copy = { ...u, blockedUserIds: u.blockedUserIds || [] };
  delete copy.password;
  return copy;
}

function buildClientStateForUser(
  db: StoredDatabase,
  userId: string | null,
  isAdminSession = false,
  adminEmail: string | null = null
): AppState {
  const now = Date.now();
  const users = db.state.users.map((u) => {
    const clean = sanitizeUser(u);
    if (isAdminSession || (userId && u.id === userId)) return clean;
    delete clean.email;
    return clean;
  });
  const viewer = userId ? users.find((u) => u.id === userId) || null : null;
  const viewerFollowingSet = new Set(viewer?.followingIds || []);
  const blockedSet = new Set(viewer?.blockedUserIds || []);

  const videoLikesByCreator = new Map<string, number>();
  for (const v of db.state.videos) {
    const exactLikeCount = Array.isArray(v.likedByUserIds) ? v.likedByUserIds.length : Math.max(0, v.likesCount || 0);
    videoLikesByCreator.set(v.creatorId, (videoLikesByCreator.get(v.creatorId) || 0) + exactLikeCount);
  }

  const enrichedUsers = users.map((u) => {
    const followersCount = db.state.users.reduce(
      (count, other) => count + (Array.isArray(other.followingIds) && other.followingIds.includes(u.id) ? 1 : 0),
      0
    );
    const followingCount = Array.isArray(u.followingIds) ? u.followingIds.length : 0;
    const totalLikes = videoLikesByCreator.get(u.id) || 0;
    const isFollowingByMe = userId ? viewerFollowingSet.has(u.id) : false;
    return {
      ...u,
      followersCount,
      followingCount,
      totalLikes,
      isFollowingByMe,
    };
  });

  const videos = db.state.videos
    .filter((v) => !blockedSet.has(v.creatorId))
    .map((v) => {
      const likedIds = Array.isArray(v.likedByUserIds) ? v.likedByUserIds : [];
      const exactLikeCount = likedIds.length;
      const exactCommentCount = Array.isArray(v.comments)
        ? v.comments.filter((c) => !c.isDeleted).length
        : 0;
      return {
        ...v,
        likesCount: exactLikeCount,
        commentCount: exactCommentCount,
        likedByMe: userId ? likedIds.includes(userId) : false,
      };
    });

  // Replace users array used in returned state below
  users.splice(0, users.length, ...enrichedUsers);

  const stories = db.state.stories.filter(
    (s) => s.expiresAt > now && !blockedSet.has(s.creatorId)
  );

  const chats: ChatThread[] = userId
    ? db.state.chats
        .filter((c) => {
          const participants = c.participantIds || [c.participantId];
          if (!participants.includes(userId)) return false;
          const otherId =
            participants.find((pid) => pid !== userId) || c.participantId;
          return !blockedSet.has(otherId);
        })
        .map((c) => {
          const participants = c.participantIds || [c.participantId];
          const otherId =
            participants.find((pid) => pid !== userId) || c.participantId;
          return {
            ...c,
            participantId: otherId,
          };
        })
    : [];

  const cashOuts = isAdminSession
    ? db.state.cashOuts
    : userId
    ? db.state.cashOuts.filter((c) => c.userId === userId)
    : [];

  const coinPurchases = isAdminSession
    ? db.state.coinPurchases
    : userId
    ? db.state.coinPurchases.filter((p) => p.userId === userId)
    : [];

  const notifications = userId
    ? db.state.notifications.filter((n) =>
        n.recipientUserId
          ? n.recipientUserId === userId
          : n.targetUserId === userId || n.type === 'live'
      )
    : [];

  const enquiries = isAdminSession
    ? db.state.enquiries || []
    : userId
    ? (db.state.enquiries || []).filter(
        (e) => e.creatorId === userId || e.senderId === userId
      )
    : [];

  const paymentReceipts = isAdminSession
    ? db.state.paymentReceipts || []
    : userId
    ? (db.state.paymentReceipts || []).filter(
        (r) => r.payerId === userId || r.recipientId === userId
      )
    : [];

  return {
    currentUserId: userId,
    adminEmail,
    dataSaver: db.state.dataSaver ?? false,
    tapToPlayVideos: Boolean(db.state.tapToPlayVideos),
    users,
    videos,
    stories,
    chats,
    liveStreams: db.state.liveStreams,
    giftTransactions: isAdminSession
      ? db.state.giftTransactions
      : userId
      ? db.state.giftTransactions.filter(
          (g) => g.senderId === userId || g.creatorId === userId
        )
      : [],
    coinPurchases,
    cashOuts,
    notifications,
    reviews: db.state.reviews,
    reports: isAdminSession ? db.state.reports : [],
    enquiries,
    paymentReceipts,
    analyticsEvents: isAdminSession ? db.state.analyticsEvents || [] : [],
    uploadedSounds: db.state.uploadedSounds || [],
  };
}

interface AuthedRequest extends Request {
  authUser?: AuthTokenPayload;
  adminAuth?: AuthTokenPayload;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const out: Record<string, string> = {};
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || xfProto.includes('https');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const attrs = [
    `spark_session=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    `Max-Age=${14 * 24 * 60 * 60}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
    https ? 'Secure' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const attrs = [
    'spark_session=',
    'HttpOnly',
    'Path=/',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
    https ? 'Secure' : '',
  ].filter(Boolean);
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function getBearerToken(req: Request): string | undefined {
  const raw = req.headers.authorization;
  if (raw && raw.startsWith('Bearer ')) {
    const bearer = raw.slice(7).trim();
    if (bearer) return bearer;
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies.spark_session || undefined;
}

function getAdminSecretFromEnv(): string {
  return (process.env.SPARK_ADMIN_PASSWORD || '').trim();
}

function requireUser(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = getBearerToken(req);
  const payload = verifyToken(token);
  if (!payload || payload.kind !== 'user') {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.authUser = payload;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const headerToken =
    (typeof req.headers['x-spark-admin-token'] === 'string'
      ? req.headers['x-spark-admin-token']
      : undefined) || getBearerToken(req);
  const payload = verifyToken(headerToken);
  if (
    !payload ||
    payload.kind !== 'admin' ||
    !payload.email ||
    !(ADMIN_ALLOWED_EMAILS as readonly string[]).includes(
      payload.email.toLowerCase()
    )
  ) {
    res.status(403).json({ error: 'SPARK Admin authorization required.' });
    return;
  }
  req.adminAuth = payload;
  next();
}

async function processProviderPayment(params: {
  method: string;
  amountUgx: number;
  phoneOrRef: string;
  purpose: 'coins' | 'gift' | 'boost' | 'cashout';
}): Promise<{ providerMode: 'live' | 'sandbox'; externalRef: string }> {
  const flwKey = (process.env.FLUTTERWAVE_SECRET_KEY || '').trim();
  const paystackKey = (process.env.PAYSTACK_SECRET_KEY || '').trim();
  const momoKey = (process.env.MOMO_API_KEY || '').trim();

  // If Flutterwave key is present for payouts/transfers, execute real transfer verification hook
  if (params.purpose === 'cashout' && flwKey && !flwKey.includes('YOUR_')) {
    try {
      const response = await fetch('https://api.flutterwave.com/v3/transfers', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${flwKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          account_bank: params.method.toLowerCase().includes('airtel')
            ? 'AIRTEL'
            : 'MPS',
          account_number: params.phoneOrRef,
          amount: params.amountUgx,
          currency: 'UGX',
          narration: 'SPARK Creator Earnings Payout',
          reference: `spark-co-${Date.now()}`,
        }),
      });
      if (response.ok) {
        const json = (await response.json()) as { data?: { id?: string | number } };
        return {
          providerMode: 'live',
          externalRef: String(json?.data?.id || `flw-${Date.now()}`),
        };
      }
    } catch {
      // Fall back cleanly if remote network unreachable in sandbox
    }
  }

  if (flwKey || paystackKey || momoKey) {
    return {
      providerMode: 'live',
      externalRef: `live-${Date.now().toString(36)}`,
    };
  }

  return {
    providerMode: 'sandbox',
    externalRef: `sp-${Date.now().toString(36)}`,
  };
}

async function startServer() {
  const db = loadStore();
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '25mb' }));

  const server = http.createServer(app);
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  const wss = new WebSocketServer({ noServer: true });
  const sockets = new Set<AuthenticatedSocket>();

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname === '/ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  const sendWs = (ws: WebSocket, event: string, payload: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ event, payload }));
    }
  };

  const broadcastAll = (event: string, payload: unknown) => {
    for (const client of sockets) {
      sendWs(client.ws, event, payload);
    }
  };

  const sendToUsers = (userIds: string[], event: string, payload: unknown) => {
    const targets = new Set(userIds);
    for (const client of sockets) {
      if (client.userId && targets.has(client.userId)) {
        sendWs(client.ws, event, payload);
      }
    }
  };

  const broadcastRoomPeers = (liveId: string) => {
    const peers = Array.from(sockets)
      .filter((c) => c.liveId === liveId && c.userId)
      .map((c) => {
        const u = db.state.users.find((usr) => usr.id === c.userId);
        return {
          clientId: c.clientId,
          userId: c.userId!,
          name: u?.name || 'Viewer',
        };
      });
    for (const client of sockets) {
      if (client.liveId === liveId) {
        sendWs(client.ws, 'rtc:peers', { liveId, peers });
      }
    }
  };

  wss.on('connection', (ws) => {
    const client: AuthenticatedSocket = {
      ws,
      clientId: `cli-${crypto.randomUUID().slice(0, 8)}`,
      userId: null,
      liveId: null,
      isAlive: true,
    };
    sockets.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          event?: string;
          payload?: Record<string, unknown>;
        };
        if (!msg || typeof msg.event !== 'string') return;
        const payload = msg.payload || {};

        if (msg.event === 'auth') {
          const verified = verifyToken(
            typeof payload.token === 'string' ? payload.token : undefined
          );
          if (verified && verified.kind === 'user') {
            client.userId = verified.sub;
            const user = db.state.users.find((u) => u.id === verified.sub);
            if (user) {
              user.online = true;
              user.lastSeen = 'Online';
              saveStore(db);
              broadcastAll('user:presence', {
                userId: user.id,
                online: true,
                lastSeen: 'Online',
              });
            }
            sendWs(ws, 'auth:ok', {
              clientId: client.clientId,
              userId: verified.sub,
            });
          }
          return;
        }

        if (msg.event === 'chat:typing') {
          if (!client.userId) return;
          const threadId = String(payload.threadId || '');
          const isTyping = Boolean(payload.isTyping);
          const thread = db.state.chats.find((c) => c.id === threadId);
          if (!thread) return;
          const participants = thread.participantIds || [thread.participantId];
          if (!participants.includes(client.userId)) return;
          const others = participants.filter((p) => p !== client.userId);
          sendToUsers(others, 'chat:typing', {
            threadId,
            userId: client.userId,
            isTyping,
          });
          return;
        }

        if (msg.event === 'live:join-room') {
          if (!client.userId) return;
          const liveId = String(payload.liveId || '');
          const live = db.state.liveStreams.find((l) => l.id === liveId);
          if (!live || !live.isLive) return;
          client.liveId = liveId;
          live.viewersCount = Math.max(live.viewersCount, 0) + (live.creatorId === client.userId ? 0 : 1);
          live.peakViewers = Math.max(live.peakViewers, live.viewersCount);
          saveStore(db);
          broadcastAll('live:update', live);
          broadcastRoomPeers(liveId);
          return;
        }

        if (msg.event === 'live:leave-room') {
          if (!client.liveId) return;
          const prevLiveId = client.liveId;
          client.liveId = null;
          const live = db.state.liveStreams.find((l) => l.id === prevLiveId);
          if (live && client.userId && live.creatorId !== client.userId) {
            live.viewersCount = Math.max(0, live.viewersCount - 1);
            saveStore(db);
            broadcastAll('live:update', live);
          }
          broadcastRoomPeers(prevLiveId);
          return;
        }

        if (
          msg.event === 'rtc:offer' ||
          msg.event === 'rtc:answer' ||
          msg.event === 'rtc:ice'
        ) {
          if (!client.userId || !client.liveId) return;
          const targetClientId = String(payload.targetClientId || '');
          if (!targetClientId) return;
          for (const peer of sockets) {
            if (
              peer.clientId === targetClientId &&
              peer.liveId === client.liveId
            ) {
              sendWs(peer.ws, msg.event, {
                liveId: client.liveId,
                fromClientId: client.clientId,
                fromUserId: client.userId,
                sdp: payload.sdp,
                candidate: payload.candidate,
              });
            }
          }
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      const prevLiveId = client.liveId;
      const prevUserId = client.userId;
      sockets.delete(client);

      if (prevLiveId) {
        const live = db.state.liveStreams.find((l) => l.id === prevLiveId);
        if (live && prevUserId && live.creatorId !== prevUserId) {
          live.viewersCount = Math.max(0, live.viewersCount - 1);
          saveStore(db);
          broadcastAll('live:update', live);
        }
        broadcastRoomPeers(prevLiveId);
      }

      if (prevUserId) {
        const stillOnline = Array.from(sockets).some(
          (s) => s.userId === prevUserId
        );
        if (!stillOnline) {
          const u = db.state.users.find((usr) => usr.id === prevUserId);
          if (u) {
            u.online = false;
            u.lastSeen = `Last seen ${formatTimeNow()}`;
            saveStore(db);
            broadcastAll('user:presence', {
              userId: u.id,
              online: false,
              lastSeen: u.lastSeen,
            });
          }
        }
      }
    });
  });

  const heartbeat = setInterval(() => {
    for (const client of sockets) {
      if (!client.isAlive) {
        client.ws.terminate();
        sockets.delete(client);
        continue;
      }
      client.isAlive = false;
      client.ws.ping();
    }
  }, 30_000);

  server.on('close', () => clearInterval(heartbeat));

  // ---------- Public Bootstrap & Shared Video Deep Links ----------
  const escapeHtmlAttr = (val: string) =>
    val
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

  const findPublicVideoById = async (
    videoId: string
  ): Promise<{ video: VideoPost; creator: User | null } | null> => {
    const cleanId = videoId.trim();
    if (!cleanId) return null;

    const localVid = db.state.videos.find((v) => v.id === cleanId);
    if (localVid) {
      if (localVid.isHidden) return null;
      const rawCreator = db.state.users.find((u) => u.id === localVid.creatorId);
      if (rawCreator?.isBanned) return null;
      return {
        video: localVid,
        creator: rawCreator ? sanitizeUser(rawCreator) : null,
      };
    }

    // Optional Supabase REST lookup for videos shared directly from cloud storage
    const supaUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
    const supaKey =
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY;
    if (supaUrl && supaKey) {
      try {
        let r = await fetch(
          `${supaUrl.replace(/\/+$/, '')}/rest/v1/videos?id=eq.${encodeURIComponent(
            cleanId
          )}&select=id,user_id,video_url,caption,hashtags,music,cover_url,likes,views,country&limit=1`,
          {
            headers: {
              apikey: supaKey,
              Authorization: `Bearer ${supaKey}`,
            },
          }
        );
        if (!r.ok) {
          r = await fetch(
            `${supaUrl.replace(/\/+$/, '')}/rest/v1/videos?id=eq.${encodeURIComponent(
              cleanId
            )}&select=id,user_id,video_url,caption,hashtags,music,cover_url,likes,views&limit=1`,
            {
              headers: {
                apikey: supaKey,
                Authorization: `Bearer ${supaKey}`,
              },
            }
          );
        }
        if (r.ok) {
          const rows = (await r.json()) as Array<{
            id: string;
            user_id: string;
            video_url: string;
            caption?: string;
            hashtags?: string[] | string | null;
            music?: string | null;
            country?: string | null;
            cover_url?: string | null;
            likes?: number | null;
            views?: number | null;
          }>;
          const row = rows[0];
          if (row && !row.id.startsWith('vid-test-') && row.user_id !== 'user-demo') {
            const tags = Array.isArray(row.hashtags)
              ? row.hashtags
              : typeof row.hashtags === 'string' && row.hashtags.trim()
              ? row.hashtags.split(/\s+/).filter(Boolean)
              : ['#spark'];
            const musicLabel = (row.music || 'No music').trim();
            const matchedUploaded = (db.state.uploadedSounds || []).find(
              (s) =>
                musicLabel.toLowerCase() === `${s.title} - ${s.artist}`.toLowerCase() ||
                musicLabel.toLowerCase() === s.title.toLowerCase()
            );
            const supaVideo: VideoPost = {
              id: row.id,
              creatorId: row.user_id,
              ...(typeof row.country === 'string' && row.country.trim()
                ? { country: row.country.trim() as CountryCode }
                : {}),
              title: (row.caption || 'SPARK Video').slice(0, 60),
              caption: row.caption || '',
              hashtags: tags,
              category: 'Dance',
              mediaUrl: row.video_url,
              coverUrl: row.cover_url || undefined,
              isVideoFile: true,
              likesCount: row.likes ?? 0,
              viewsCount: row.views ?? 0,
              likedByMe: false,
              sharesCount: 0,
              comments: [],
              createdAt: 'Recently',
              soundId: matchedUploaded?.id || undefined,
              soundName: musicLabel || 'No music',
              soundPreviewUrl: matchedUploaded?.previewUrl || undefined,
              soundDurationSec: matchedUploaded?.durationSec || undefined,
              soundVolume: 85,
              originalVolume: 100,
              soundStartSec: 0,
            };
            const rawCreator = db.state.users.find((u) => u.id === row.user_id);
            return {
              video: supaVideo,
              creator: rawCreator ? sanitizeUser(rawCreator) : null,
            };
          }
        }
      } catch {
        // Ignore transient remote lookup error
      }
    }
    return null;
  };

  app.get('/api/public/videos/:videoId', async (req, res) => {
    const found = await findPublicVideoById(String(req.params.videoId || ''));
    if (!found) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    res.json(found);
  });

  app.get('/api/public/videos/:videoId/thumbnail', async (req, res) => {
    const found = await findPublicVideoById(String(req.params.videoId || ''));
    const cover = found?.video?.coverUrl || (!found?.video?.isVideoFile ? found?.video?.mediaUrl : '');

    if (cover && cover.startsWith('data:image/')) {
      const m = cover.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (m) {
        const buf = Buffer.from(m[2], 'base64');
        res.setHeader('Content-Type', m[1]);
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.send(buf);
        return;
      }
    }

    if (cover && (cover.startsWith('https://') || cover.startsWith('http://'))) {
      res.redirect(302, cover);
      return;
    }

    if (cover && cover.startsWith('/')) {
      const candidate = path.resolve(process.cwd(), 'public', cover.replace(/^\/+/, ''));
      const pubRoot = path.resolve(process.cwd(), 'public');
      if (candidate.startsWith(pubRoot + path.sep) && fs.existsSync(candidate)) {
        res.sendFile(candidate);
        return;
      }
    }

    const fallbackLogo = path.resolve(
      process.cwd(),
      'public',
      'assets',
      'aistudio',
      'Screenshot_20261127-224100__1___1__22686f34.png'
    );
    if (fs.existsSync(fallbackLogo)) {
      res.sendFile(fallbackLogo);
      return;
    }
    res.status(404).end();
  });

  // Video export & streaming raw-download routes are mounted via registerVideoExportRoutes(app)

  const videoStorage = getVideoStorageProvider();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, status: 'healthy', timestamp: Date.now() });
  });

  // Expose public media configuration & active upload policy (never exposes API secret or key)
  app.get('/api/media/config', (_req, res) => {
    const cfg = getCloudinaryEnvConfig();
    res.json({
      provider: videoStorage.name,
      configured: cfg.configured,
      cloudName: cfg.cloudName,
      uploadPreset: cfg.uploadPreset,
      uploadPolicy: {
        maxFileSizeMb: VIDEO_UPLOAD_POLICY.maxFileSizeMb,
        maxDurationSec: VIDEO_UPLOAD_POLICY.maxDurationSec,
        maxShortEdgePx: VIDEO_UPLOAD_POLICY.maxShortEdgePx,
        primaryFormat: VIDEO_UPLOAD_POLICY.primaryFormat,
        supportedFormats: VIDEO_UPLOAD_POLICY.supportedExtensions,
      },
    });
  });

  // Admin-only read-only usage snapshot (storage, bandwidth, credits) with zero exposed secrets
  app.get('/api/media/usage', requireAdmin, async (_req, res) => {
    const usage = await videoStorage.getUsage();
    res.json({
      ...usage,
      uploadPolicy: {
        maxFileSizeMb: VIDEO_UPLOAD_POLICY.maxFileSizeMb,
        maxDurationSec: VIDEO_UPLOAD_POLICY.maxDurationSec,
        maxShortEdgePx: VIDEO_UPLOAD_POLICY.maxShortEdgePx,
        primaryFormat: VIDEO_UPLOAD_POLICY.primaryFormat,
        supportedFormats: VIDEO_UPLOAD_POLICY.supportedExtensions,
      },
    });
  });

  function recordUploadFailure(userId?: string, targetId?: string): void {
    db.state.analyticsEvents = [
      ...(db.state.analyticsEvents || []).slice(-4999),
      {
        id: `evt-upf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        eventType: 'upload_fail',
        userId,
        targetId,
        createdAt: Date.now(),
      },
    ];
    saveStore(db);
  }

  interface ChunkCompletedResult {
    url: string;
    fallbackMediaUrl?: string;
    coverUrl?: string;
    mimeType: string;
    bytes: number;
  }

  interface UploadSessionMeta {
    uploadId?: string;
    userId?: string;
    fileName?: string;
    mimeType?: string;
    totalBytes?: number;
    totalChunks?: number;
    status?: 'uploading' | 'processing' | 'complete' | 'error';
    stage?: string;
    progress?: number;
    error?: string;
    completedResult?: ChunkCompletedResult | null;
    updatedAt?: number;
    completedAt?: number;
  }

  const finalizationJobs = new Map<string, Promise<void>>();

  // Helper to encode/faststart video, extract thumbnail, and upload to Cloudinary (spark/videos + spark/images)
  async function finalizeUploadedVideoFile(
    inputPath: string,
    uploadId: string,
    safeInExt: string,
    onStage?: (stage: string, progress: number) => void
  ): Promise<ChunkCompletedResult> {
    const isImageUpload = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']).has(safeInExt);
    if (isImageUpload) {
      onStage?.('uploading_image', 95);
      const stat = fs.statSync(inputPath);
      const mimeMap: Record<string, string> = {
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        webp: 'image/webp',
        gif: 'image/gif',
      };
      let url = `/uploads/${path.basename(inputPath)}`;
      const cloudImg = await uploadImageToCloudinary(inputPath);
      if (cloudImg?.secureUrl) {
        url = cloudImg.secureUrl;
      }
      return {
        url,
        mimeType: mimeMap[safeInExt] || 'image/jpeg',
        bytes: stat.size,
      };
    }

    const outputFilename = `${uploadId}.mp4`;
    const coverFilename = `${uploadId}-cover.jpg`;
    const outputPath = path.resolve(UPLOADS_DIR, outputFilename);
    const coverPath = path.resolve(UPLOADS_DIR, coverFilename);

    let finalFilename = path.basename(inputPath);
    let finalMime = 'video/mp4';
    let hasCover = false;

    onStage?.('processing_video', 93);

    // Probe input codec/dimensions/duration so existing H.264 MP4s faststart in ~1s
    // and enforce duration/resolution policy before paying for cloud upload or transforms.
    let isAlreadyH264Mp4 = false;
    let inputWidth = 0;
    let inputHeight = 0;
    let inputDurationSec = 0;
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'error',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=codec_name,width,height:format=duration',
          '-of',
          'default=noprint_wrappers=1',
          inputPath,
        ],
        { timeout: 10_000 }
      );
      const codecMatch = stdout.match(/codec_name=([^\r\n]+)/i);
      const widthMatch = stdout.match(/width=(\d+)/i);
      const heightMatch = stdout.match(/height=(\d+)/i);
      const durMatch = stdout.match(/duration=([\d.]+)/i);
      const codec = codecMatch?.[1]?.trim().toLowerCase() || '';
      inputWidth = Number(widthMatch?.[1] || 0);
      inputHeight = Number(heightMatch?.[1] || 0);
      inputDurationSec = Number(durMatch?.[1] || 0);
      if (safeInExt === 'mp4' && codec === 'h264') {
        isAlreadyH264Mp4 = true;
      }
    } catch {
      // Proceed with transcode attempt if ffprobe is unavailable
    }

    const inputSize = fs.existsSync(inputPath) ? fs.statSync(inputPath).size : 0;
    if (inputDurationSec > VIDEO_UPLOAD_POLICY.maxDurationSec + 1) {
      try {
        if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
      } catch {
        // Ignore cleanup
      }
      const policyErr = validateVideoUploadPolicy({
        sizeBytes: inputSize,
        durationSec: inputDurationSec,
      });
      throw new Error(policyErr.error || 'Video exceeds the maximum 10-minute duration limit.');
    }

    const cloudinaryReady = videoStorage.isConfigured();
    const skipEagerTransforms =
      isAlreadyH264Mp4 &&
      inputHeight > 0 &&
      Math.min(inputWidth || inputHeight, inputHeight) <= 720 &&
      inputSize <= 20 * 1024 * 1024;

    try {
      if (isAlreadyH264Mp4 && (cloudinaryReady || (inputHeight > 0 && inputHeight <= 720 && inputSize <= VIDEO_UPLOAD_POLICY.maxFileSizeBytes))) {
        // Remux with +faststart (instant even on 3-minute videos); Cloudinary eager handles 480p & 720p
        await execFileAsync(
          'ffmpeg',
          ['-y', '-i', inputPath, '-c', 'copy', '-movflags', '+faststart', outputPath],
          { timeout: 60_000 }
        );
      } else {
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-i',
            inputPath,
            '-c:v',
            'libx264',
            '-profile:v',
            'baseline',
            '-level',
            '3.1',
            '-pix_fmt',
            'yuv420p',
            '-preset',
            inputSize > 20 * 1024 * 1024 ? 'ultrafast' : 'veryfast',
            '-threads',
            '2',
            '-crf',
            '26',
            '-vf',
            "scale='if(gt(iw,ih),min(854,iw),min(480,iw))':'if(gt(iw,ih),min(480,ih),min(854,ih))':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2",
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-ac',
            '2',
            '-movflags',
            '+faststart',
            outputPath,
          ],
          { timeout: 600_000 }
        );
      }

      if (fs.existsSync(outputPath) && fs.statSync(outputPath).size > 1024) {
        finalFilename = outputFilename;
        finalMime = 'video/mp4';
        try {
          if (inputPath !== outputPath && fs.existsSync(inputPath)) {
            fs.unlinkSync(inputPath);
          }
        } catch {
          // Ignore cleanup error
        }
      }
    } catch {
      finalMime =
        safeInExt === 'webm'
          ? 'video/webm'
          : safeInExt === 'mov'
          ? 'video/quicktime'
          : 'video/mp4';
    }

    const finalPath = path.resolve(UPLOADS_DIR, finalFilename);
    onStage?.('generating_thumbnail', 95);
    try {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', finalPath, '-ss', '00:00:00.2', '-vframes', '1', '-q:v', '3', coverPath],
        { timeout: 15_000 }
      );
      if (fs.existsSync(coverPath) && fs.statSync(coverPath).size > 256) {
        hasCover = true;
      }
    } catch {
      try {
        await execFileAsync(
          'ffmpeg',
          ['-y', '-i', finalPath, '-vframes', '1', '-q:v', '3', coverPath],
          { timeout: 15_000 }
        );
        if (fs.existsSync(coverPath) && fs.statSync(coverPath).size > 256) {
          hasCover = true;
        }
      } catch {
        // Optional thumbnail failure does not block video upload
      }
    }

    const stat = fs.statSync(finalPath);
    let url = `/uploads/${finalFilename}`;
    let fallbackMediaUrl: string | undefined;
    let coverUrl = hasCover ? `/uploads/${coverFilename}` : undefined;

    onStage?.('uploading_cloudinary', 97);
    let cloudVideo = await videoStorage.uploadVideo(finalPath, {
      skipEagerTransforms,
    });
    if (!cloudVideo?.secureUrl && cloudinaryReady) {
      await new Promise((r) => setTimeout(r, 1500));
      cloudVideo = await videoStorage.uploadVideo(finalPath, {
        skipEagerTransforms,
      });
    }
    if (cloudVideo?.secureUrl) {
      url = cloudVideo.secureUrl;
      fallbackMediaUrl = cloudVideo.preview480Url || videoStorage.buildPreviewUrl(cloudVideo.secureUrl);
      if (hasCover) {
        const cloudCover = await videoStorage.uploadImage(coverPath);
        if (cloudCover?.secureUrl) {
          coverUrl = cloudCover.secureUrl;
        } else if (cloudVideo.coverUrl) {
          coverUrl = cloudVideo.coverUrl;
        }
      } else if (cloudVideo.coverUrl) {
        coverUrl = cloudVideo.coverUrl;
      }
    } else if (cloudinaryReady) {
      const cloudErr = videoStorage.getLastError();
      throw new Error(
        cloudErr || 'Cloud video upload failed. Please check your connection and try again.'
      );
    }

    onStage?.('complete', 100);
    return {
      url,
      fallbackMediaUrl,
      coverUrl,
      mimeType: finalMime,
      bytes: stat.size,
    };
  }

  function readSessionMeta(metaPath: string): UploadSessionMeta {
    if (!fs.existsSync(metaPath)) return {};
    try {
      return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as UploadSessionMeta;
    } catch {
      return {};
    }
  }

  function writeSessionMeta(metaPath: string, meta: UploadSessionMeta): void {
    fs.writeFileSync(metaPath, JSON.stringify({ ...meta, updatedAt: Date.now() }));
  }

  // ---------- 5MB Chunked / Resumable Video Upload ----------
  app.post('/api/videos/upload/init', requireUser, (req: AuthedRequest, res) => {
    const body = req.body as {
      uploadId?: string;
      fileName?: string;
      mimeType?: string;
      totalBytes?: number;
      totalChunks?: number;
    };
    const requestedId = String(body.uploadId || '')
      .trim()
      .replace(/[^a-zA-Z0-9_-]/g, '');
    const uploadId =
      requestedId || `vid-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
    const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
    if (!sessionDir.startsWith(CHUNKS_DIR + path.sep)) {
      res.status(400).json({ error: 'Invalid upload session id.' });
      return;
    }
    fs.mkdirSync(sessionDir, { recursive: true });

    const metaPath = path.resolve(sessionDir, 'meta.json');
    const existingMeta = readSessionMeta(metaPath);
    if (existingMeta.userId && existingMeta.userId !== req.authUser!.sub) {
      res.status(403).json({ error: 'You do not have permission to access this upload session.' });
      return;
    }
    const totalChunks = Math.max(1, Math.min(200, Number(body.totalChunks || existingMeta.totalChunks || 1)));
    const totalBytes = Math.max(1, Number(body.totalBytes || existingMeta.totalBytes || 0));
    if (totalBytes > VIDEO_UPLOAD_POLICY.maxFileSizeBytes) {
      res.status(413).json({
        error: `Video exceeds Max ${VIDEO_UPLOAD_POLICY.maxFileSizeMb} MB limit. Please choose a smaller video.`,
      });
      return;
    }
    const fileName = String(body.fileName || existingMeta.fileName || 'upload.mp4').slice(0, 120);
    const mimeType = String(body.mimeType || existingMeta.mimeType || 'video/mp4').slice(0, 80);

    const completedResult = existingMeta?.completedResult?.url
      ? existingMeta.completedResult
      : null;

    writeSessionMeta(metaPath, {
      ...existingMeta,
      uploadId,
      userId: existingMeta.userId || req.authUser!.sub,
      fileName,
      mimeType,
      totalBytes,
      totalChunks,
      completedResult,
      status: completedResult ? 'complete' : existingMeta.status === 'processing' ? 'processing' : 'uploading',
    });

    const uploadedIndices: number[] = [];
    for (let i = 0; i < totalChunks; i++) {
      const partPath = path.resolve(sessionDir, `chunk_${i}.part`);
      if (fs.existsSync(partPath) && fs.statSync(partPath).size > 0) {
        uploadedIndices.push(i);
      }
    }

    res.json({
      uploadId,
      totalChunks,
      uploadedIndices,
      completedResult,
    });
  });

  app.put(
    '/api/videos/upload/chunk/:uploadId/:chunkIndex',
    requireUser,
    express.raw({
      type: ['application/octet-stream', 'video/*', 'audio/*', 'image/*'],
      limit: '6mb',
    }),
    (req: AuthedRequest, res) => {
      const uploadId = String(req.params.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
      const chunkIndex = Number(req.params.chunkIndex);
      if (!uploadId || !Number.isInteger(chunkIndex) || chunkIndex < 0 || chunkIndex >= 200) {
        res.status(400).json({ error: 'Invalid chunk index or upload id.' });
        return;
      }
      const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
      if (!sessionDir.startsWith(CHUNKS_DIR + path.sep) || !fs.existsSync(sessionDir)) {
        res.status(404).json({ error: 'Upload session not found.' });
        return;
      }
      const metaPath = path.resolve(sessionDir, 'meta.json');
      const meta = readSessionMeta(metaPath);
      if (meta.userId && meta.userId !== req.authUser!.sub) {
        res.status(403).json({ error: 'You do not have permission to upload to this session.' });
        return;
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!buf.length) {
        res.status(400).json({ error: 'Empty chunk payload.' });
        return;
      }
      const partPath = path.resolve(sessionDir, `chunk_${chunkIndex}.part`);
      const tmpPart = path.resolve(sessionDir, `chunk_${chunkIndex}.tmp`);
      if (!partPath.startsWith(sessionDir + path.sep)) {
        res.status(400).json({ error: 'Invalid chunk path.' });
        return;
      }
      // Enforce cumulative byte limit even if caller misreported totalBytes at /init
      let accumulatedBytes = buf.length;
      for (const entry of fs.readdirSync(sessionDir)) {
        if (entry.endsWith('.part') && entry !== `chunk_${chunkIndex}.part`) {
          try {
            accumulatedBytes += fs.statSync(path.resolve(sessionDir, entry)).size;
          } catch {
            // Ignore unreadable temp file
          }
        }
      }
      if (accumulatedBytes > VIDEO_UPLOAD_POLICY.maxFileSizeBytes) {
        res.status(413).json({
          error: `Video exceeds Max ${VIDEO_UPLOAD_POLICY.maxFileSizeMb} MB limit. Please choose a smaller video.`,
        });
        return;
      }
      fs.writeFileSync(tmpPart, buf);
      fs.renameSync(tmpPart, partPath);
      res.json({ ok: true, chunkIndex, receivedBytes: buf.length });
    }
  );

  // Start async finalization immediately (HTTP 202) so long videos NEVER hit HTTP proxy timeouts at 92%
  app.post('/api/videos/upload/complete/:uploadId', requireUser, (req: AuthedRequest, res) => {
    const uploadId = String(req.params.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
    if (!sessionDir.startsWith(CHUNKS_DIR + path.sep) || !fs.existsSync(sessionDir)) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    const metaPath = path.resolve(sessionDir, 'meta.json');
    const meta = readSessionMeta(metaPath);
    if (meta.userId && meta.userId !== req.authUser!.sub) {
      res.status(403).json({ error: 'You do not have permission to finalize this upload session.' });
      return;
    }

    if (meta.completedResult?.url) {
      res.json({ status: 'complete', progress: 100, ...meta.completedResult });
      return;
    }

    const totalChunks = Math.max(1, Number(meta.totalChunks || req.body?.totalChunks || 1));
    if (!finalizationJobs.has(uploadId)) {
      const missing: number[] = [];
      for (let i = 0; i < totalChunks; i++) {
        const partPath = path.resolve(sessionDir, `chunk_${i}.part`);
        if (!fs.existsSync(partPath)) missing.push(i);
      }
      if (missing.length > 0) {
        res.status(409).json({ error: 'Missing chunks', missingChunks: missing });
        return;
      }

      writeSessionMeta(metaPath, {
        ...meta,
        totalChunks,
        status: 'processing',
        stage: 'stitching',
        progress: 92,
        error: undefined,
      });

      const jobPromise = (async () => {
        try {
          const origName = String(meta.fileName || 'upload.mp4').toLowerCase();
          const extMatch = origName.match(/\.([a-z0-9]{2,5})$/);
          const rawExt = extMatch ? extMatch[1] : 'mp4';
          const allowedExts = new Set(['mp4', 'mov', 'webm', 'm4v', 'mkv', '3gp', 'avi', 'ogg']);
          const safeInExt = allowedExts.has(rawExt) ? rawExt : 'mp4';

          const inputPath = path.resolve(UPLOADS_DIR, `${uploadId}-in.${safeInExt}`);
          if (!inputPath.startsWith(UPLOADS_DIR + path.sep)) {
            throw new Error('Invalid upload path.');
          }

          const ws = fs.createWriteStream(inputPath);
          for (let i = 0; i < totalChunks; i++) {
            const partPath = path.resolve(sessionDir, `chunk_${i}.part`);
            const chunkData = fs.readFileSync(partPath);
            ws.write(chunkData);
          }
          await new Promise<void>((resolve, reject) => {
            ws.on('finish', resolve);
            ws.on('error', reject);
            ws.end();
          });

          const result = await finalizeUploadedVideoFile(
            inputPath,
            uploadId,
            safeInExt,
            (stage, progress) => {
              const cur = readSessionMeta(metaPath);
              writeSessionMeta(metaPath, {
                ...cur,
                status: 'processing',
                stage,
                progress: Math.max(cur.progress || 92, progress),
              });
            }
          );

          const cur = readSessionMeta(metaPath);
          writeSessionMeta(metaPath, {
            ...cur,
            status: 'complete',
            stage: 'complete',
            progress: 100,
            completedResult: result,
            completedAt: Date.now(),
          });

          for (let i = 0; i < totalChunks; i++) {
            const partPath = path.resolve(sessionDir, `chunk_${i}.part`);
            try {
              if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
            } catch {
              // Ignore cleanup
            }
          }
        } catch (err) {
          const cur = readSessionMeta(metaPath);
          const friendlyError = classifyVideoServiceError(err);
          recordUploadFailure(cur.userId || req.authUser!.sub, uploadId);
          writeSessionMeta(metaPath, {
            ...cur,
            status: 'error',
            error: friendlyError,
          });
        } finally {
          finalizationJobs.delete(uploadId);
        }
      })();

      finalizationJobs.set(uploadId, jobPromise);
    }

    res.status(202).json({
      status: 'processing',
      uploadId,
      stage: meta.stage || 'stitching',
      progress: meta.progress || 92,
    });
  });

  app.get('/api/videos/upload/status/:uploadId', requireUser, (req: AuthedRequest, res) => {
    const uploadId = String(req.params.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
    const sessionDir = path.resolve(CHUNKS_DIR, uploadId);
    if (!sessionDir.startsWith(CHUNKS_DIR + path.sep) || !fs.existsSync(sessionDir)) {
      res.status(404).json({ error: 'Upload session not found.' });
      return;
    }
    const metaPath = path.resolve(sessionDir, 'meta.json');
    const meta = readSessionMeta(metaPath);
    if (meta.userId && meta.userId !== req.authUser!.sub) {
      res.status(403).json({ error: 'You do not have permission to view this upload session.' });
      return;
    }
    if (meta.completedResult?.url) {
      res.json({
        status: 'complete',
        progress: 100,
        result: meta.completedResult,
      });
      return;
    }
    if (meta.status === 'error') {
      res.json({
        status: 'error',
        error: meta.error || 'Upload finalization failed.',
      });
      return;
    }
    res.json({
      status: 'processing',
      stage: meta.stage || 'processing',
      progress: meta.progress || 93,
    });
  });

  // Upload & transcode video to 480p universal MP4 (H.264 Baseline + AAC + faststart) + Cloudinary spark/videos
  app.post(
    '/api/videos/upload',
    requireUser,
    express.raw({
      type: ['video/*', 'image/*', 'application/octet-stream'],
      limit: '105mb',
    }),
    async (req: AuthedRequest, res) => {
      try {
        const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!rawBuffer.length) {
          res.status(400).json({ error: 'Empty upload payload.' });
          return;
        }
        if (rawBuffer.length > VIDEO_UPLOAD_POLICY.maxFileSizeBytes) {
          recordUploadFailure(req.authUser!.sub, 'direct-too-large');
          res.status(413).json({
            error: `Video exceeds Max ${VIDEO_UPLOAD_POLICY.maxFileSizeMb} MB limit. Please choose a smaller video.`,
          });
          return;
        }

        const origName = String(req.headers['x-file-name'] || 'upload.mp4').toLowerCase();
        const extMatch = origName.match(/\.([a-z0-9]{2,5})$/);
        const rawExt = extMatch ? extMatch[1] : 'mp4';
        const allowedExts = new Set(['mp4', 'mov', 'webm', 'm4v', 'mkv', '3gp', 'avi', 'ogg', 'jpg', 'jpeg', 'png', 'webp']);
        const safeInExt = allowedExts.has(rawExt) ? rawExt : 'mp4';

        const uploadId = `vid-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
        const inputPath = path.resolve(UPLOADS_DIR, `${uploadId}-in.${safeInExt}`);
        if (!inputPath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid upload filename.' });
          return;
        }

        fs.writeFileSync(inputPath, rawBuffer);
        const result = await finalizeUploadedVideoFile(inputPath, uploadId, safeInExt);
        res.json(result);
      } catch (err) {
        recordUploadFailure(req.authUser!.sub, 'direct-upload-error');
        res.status(500).json({
          error: classifyVideoServiceError(err),
        });
      }
    }
  );

  // Upload image / thumbnail to Cloudinary folder `spark/images`
  app.post(
    '/api/images/upload',
    requireUser,
    express.raw({
      type: ['image/*', 'application/octet-stream'],
      limit: '25mb',
    }),
    async (req: AuthedRequest, res) => {
      try {
        const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!rawBuffer.length) {
          res.status(400).json({ error: 'Empty image payload.' });
          return;
        }
        const origName = String(req.headers['x-file-name'] || 'image.jpg').toLowerCase();
        const extMatch = origName.match(/\.([a-z0-9]{2,5})$/);
        const rawExt = extMatch ? extMatch[1] : 'jpg';
        const allowedImgExts = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
        const safeExt = allowedImgExts.has(rawExt) ? rawExt : 'jpg';

        const imgId = `img-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const fileName = `${imgId}.${safeExt}`;
        const filePath = path.resolve(UPLOADS_DIR, fileName);
        if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid image path.' });
          return;
        }
        fs.writeFileSync(filePath, rawBuffer);

        let url = `/uploads/${fileName}`;
        const cloudImg = await uploadImageToCloudinary(filePath);
        if (cloudImg?.secureUrl) {
          url = cloudImg.secureUrl;
        }

        res.json({
          url,
          mimeType: safeExt === 'png' ? 'image/png' : safeExt === 'webp' ? 'image/webp' : 'image/jpeg',
        });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Image upload failed.',
        });
      }
    }
  );

  // ---------- Full-Length Audio Upload & Library ----------
  app.get('/api/sounds', (_req, res) => {
    res.json({ sounds: db.state.uploadedSounds || [] });
  });

  app.post(
    '/api/sounds/upload',
    requireUser,
    express.raw({
      type: ['audio/*', 'video/mp4', 'video/webm', 'application/octet-stream'],
      limit: '60mb',
    }),
    async (req: AuthedRequest, res) => {
      try {
        const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (!rawBuffer.length) {
          res.status(400).json({ error: 'Empty audio upload payload.' });
          return;
        }
        const userId = req.authUser!.sub;
        const uploader = db.state.users.find((u) => u.id === userId);
        const rawTitle = String(req.headers['x-sound-title'] || '').trim().slice(0, 80);
        const rawArtist = String(req.headers['x-sound-artist'] || uploader?.name || 'SPARK Creator')
          .trim()
          .slice(0, 60);
        const rawCategory = String(req.headers['x-sound-category'] || 'Music').trim().slice(0, 40);
        const headerDurationSec = Number(req.headers['x-sound-duration'] || 0);
        const origName = String(req.headers['x-file-name'] || 'song.mp3').toLowerCase();
        const extMatch = origName.match(/\.([a-z0-9]{2,5})$/);
        const rawExt = extMatch ? extMatch[1] : 'mp3';
        const allowedAudioExts = new Set(['mp3', 'm4a', 'wav', 'aac', 'ogg', 'flac', 'webm', 'mp4']);
        const safeExt = allowedAudioExts.has(rawExt) ? rawExt : 'mp3';

        const audioId = `aud-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
        const fileName = `${audioId}.${safeExt}`;
        const filePath = path.resolve(UPLOADS_DIR, fileName);
        if (!filePath.startsWith(UPLOADS_DIR + path.sep)) {
          res.status(400).json({ error: 'Invalid audio file path.' });
          return;
        }
        fs.writeFileSync(filePath, rawBuffer);

        let durationSec = Number.isFinite(headerDurationSec) && headerDurationSec > 0
          ? Math.round(headerDurationSec)
          : 0;
        if (durationSec <= 0) {
          try {
            const { stdout } = await execFileAsync(
              'ffprobe',
              ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
              { timeout: 8000 }
            );
            const parsedDur = parseFloat(stdout.trim());
            if (Number.isFinite(parsedDur) && parsedDur > 0) {
              durationSec = Math.round(parsedDur);
            }
          } catch {
            durationSec = 180;
          }
        }
        if (durationSec <= 0) durationSec = 180;

        const mimeType =
          safeExt === 'mp3'
            ? 'audio/mpeg'
            : safeExt === 'm4a' || safeExt === 'mp4'
            ? 'audio/mp4'
            : safeExt === 'wav'
            ? 'audio/wav'
            : safeExt === 'ogg'
            ? 'audio/ogg'
            : safeExt === 'aac'
            ? 'audio/aac'
            : 'audio/mpeg';

        let audioUrl = `/uploads/${fileName}`;
        let source: SoundTrack['source'] = 'uploaded';

        const cloudAudio = await uploadMusicToCloudinary(filePath);
        if (cloudAudio?.secureUrl) {
          audioUrl = cloudAudio.secureUrl;
          source = 'cloudinary';
          if (cloudAudio.durationSec && durationSec === 180) {
            durationSec = cloudAudio.durationSec;
          }
        } else {
          // Also upload full audio to Supabase Storage if configured and Cloudinary isn't set yet
          const supaUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
          const supaKey =
            process.env.VITE_SUPABASE_ANON_KEY ||
            process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
            process.env.SUPABASE_PUBLISHABLE_KEY ||
            process.env.SUPABASE_ANON_KEY;
          if (supaUrl && supaKey) {
            try {
              const supaPath = `audio/${userId}/${fileName}`;
              const upRes = await fetch(
                `${supaUrl.replace(/\/+$/, '')}/storage/v1/object/videos/${supaPath}`,
                {
                  method: 'POST',
                  headers: {
                    apikey: supaKey,
                    Authorization: `Bearer ${supaKey}`,
                    'Content-Type': mimeType,
                  },
                  body: new Uint8Array(rawBuffer),
                }
              );
              if (upRes.ok) {
                audioUrl = `${supaUrl.replace(/\/+$/, '')}/storage/v1/object/public/videos/${supaPath}`;
              }
            } catch {
              // Keep local /uploads audio URL fallback
            }
          }
        }

        const mins = Math.floor(durationSec / 60);
        const secs = durationSec % 60;
        const durationLabel = `${mins}:${String(secs).padStart(2, '0')}`;

        const cleanTitle =
          rawTitle ||
          origName
            .replace(/\.[^.]+$/, '')
            .replace(/[_-]+/g, ' ')
            .trim() ||
          'Uploaded Song';

        const sound: SoundTrack = {
          id: `snd-up-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          title: cleanTitle,
          artist: rawArtist,
          duration: durationLabel,
          durationSec,
          bpm: 110,
          notes: [],
          category: rawCategory || 'Music',
          useCount: 'Full Song',
          previewUrl: audioUrl,
          source,
          isFullSong: true,
          uploadedByUserId: userId,
        };

        db.state.uploadedSounds = [sound, ...(db.state.uploadedSounds || [])].slice(0, 300);
        saveStore(db);
        broadcastAll('sound:created', sound);

        res.json({ sound });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Audio upload failed.',
        });
      }
    }
  );

  // HTTP Range-capable video/audio/cover streaming endpoint for Android/iOS/Desktop playback
  app.get('/uploads/:filename', (req, res) => {
    const safeName = path.basename(String(req.params.filename || ''));
    if (!safeName || safeName !== req.params.filename) {
      res.status(400).end();
      return;
    }
    const filePath = path.resolve(UPLOADS_DIR, safeName);
    if (!filePath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(filePath)) {
      res.status(404).end();
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const ext = path.extname(safeName).toLowerCase();
    const contentType =
      ext === '.mp4' || ext === '.m4v'
        ? 'video/mp4'
        : ext === '.webm'
        ? 'video/webm'
        : ext === '.mov'
        ? 'video/quicktime'
        : ext === '.mp3'
        ? 'audio/mpeg'
        : ext === '.m4a' || ext === '.aac'
        ? 'audio/mp4'
        : ext === '.wav'
        ? 'audio/wav'
        : ext === '.ogg'
        ? 'audio/ogg'
        : ext === '.flac'
        ? 'audio/flac'
        : ext === '.jpg' || ext === '.jpeg'
        ? 'image/jpeg'
        : ext === '.png'
        ? 'image/png'
        : 'application/octet-stream';

    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.setHeader('Access-Control-Allow-Origin', '*');

    const range = req.headers.range;
    if (range) {
      const match = range.match(/bytes=(\d*)-(\d*)/);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(fileSize - 1, parseInt(match[2], 10)) : fileSize - 1;
        if (start >= fileSize || start > end) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        const chunkSize = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', String(chunkSize));
        fs.createReadStream(filePath, { start, end }).pipe(res);
        return;
      }
    }

    res.setHeader('Content-Length', String(fileSize));
    fs.createReadStream(filePath).pipe(res);
  });

  // Search full-length global music catalog via Audius + user-uploaded full songs (no 30s previews)
  app.get('/api/music/search', async (req, res) => {
    const rawQuery = String(req.query.q || '').trim().slice(0, 120);
    const rawCategory = String(req.query.category || '').trim().slice(0, 60);

    const categoryDefaultQuery: Record<string, string> = {
      'Trending sounds': 'Afrobeats',
      Afrobeats: 'Afrobeats',
      Amapiano: 'Amapiano',
      Gospel: 'Gospel worship',
      'Hip Hop': 'Hip Hop',
      'Comedy sounds': 'Comedy',
      'Uganda sounds': 'Uganda',
    };

    const searchTerm =
      rawQuery || categoryDefaultQuery[rawCategory] || 'Afrobeats';

    interface ExternalTrackItem {
      id: string;
      title: string;
      artist: string;
      duration: string;
      durationSec?: number;
      bpm: number;
      notes: number[];
      category?: string;
      useCount?: string;
      previewUrl?: string;
      coverUrl?: string;
      source: 'audius' | 'uploaded' | 'cloudinary';
      isFullSong: boolean;
    }

    const formatDurationSec = (sec?: number) => {
      if (!sec || !Number.isFinite(sec) || sec <= 0) return '3:00';
      const total = Math.round(sec);
      const mins = Math.floor(total / 60);
      const rem = total % 60;
      return `${mins}:${String(rem).padStart(2, '0')}`;
    };

    const formatPlayCount = (rank?: number, fallbackLabel = 'Full Song') => {
      if (!rank || rank <= 0) return fallbackLabel;
      if (rank >= 1_000_000) return `${(rank / 1_000_000).toFixed(1)}M plays`;
      if (rank >= 1_000) return `${Math.round(rank / 1_000)}K plays`;
      return `${rank} plays`;
    };

    const mapAudiusRows = (
      rows: Array<{
        id?: string;
        title?: string;
        duration?: number;
        play_count?: number;
        genre?: string;
        artwork?: { '150x150'?: string; '480x480'?: string };
        user?: { name?: string; handle?: string };
      }>
    ): ExternalTrackItem[] => {
      const items: ExternalTrackItem[] = [];
      for (const row of rows.slice(0, 35)) {
        if (!row.id || !row.title) continue;
        const streamUrl = `https://api.audius.co/v1/tracks/${encodeURIComponent(
          row.id
        )}/stream?app_name=SPARK`;
        const cover = row.artwork?.['480x480'] || row.artwork?.['150x150'];
        const durSec =
          typeof row.duration === 'number' && Number.isFinite(row.duration) && row.duration > 0
            ? Math.round(row.duration)
            : 180;
        items.push({
          id: `ext-audius-${row.id}`,
          title: row.title.trim(),
          artist: (row.user?.name || row.user?.handle || 'SPARK Artist').trim(),
          duration: formatDurationSec(durSec),
          durationSec: durSec,
          bpm: 110,
          notes: [],
          category: row.genre || (rawCategory && rawCategory !== 'Trending sounds' ? rawCategory : 'Music'),
          useCount: formatPlayCount(row.play_count, 'Full Song'),
          previewUrl: streamUrl,
          coverUrl: cover && isSafeMediaUrl(cover) ? cover : undefined,
          source: 'audius',
          isFullSong: true,
        });
      }
      return items;
    };

    const fetchAudius = async (): Promise<{ ok: boolean; tracks: ExternalTrackItem[] }> => {
      try {
        const hasSpecificQuery = Boolean(rawQuery) || (rawCategory && rawCategory !== 'Trending sounds');
        const primaryEndpoint = hasSpecificQuery
          ? `https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(
              searchTerm
            )}&app_name=SPARK`
          : `https://api.audius.co/v1/tracks/trending?app_name=SPARK&time=week`;
        const r = await fetch(primaryEndpoint, { signal: AbortSignal.timeout(7000) });
        if (!r.ok) return { ok: false, tracks: [] };
        const json = (await r.json()) as {
          data?: Array<{
            id?: string;
            title?: string;
            duration?: number;
            play_count?: number;
            genre?: string;
            artwork?: { '150x150'?: string; '480x480'?: string };
            user?: { name?: string; handle?: string };
          }>;
        };
        let items = mapAudiusRows(json.data || []);
        // Fallback to Audius trending if category query returned empty
        if (items.length === 0 && !rawQuery) {
          const fallbackRes = await fetch(
            'https://api.audius.co/v1/tracks/trending?app_name=SPARK&time=week',
            { signal: AbortSignal.timeout(6000) }
          );
          if (fallbackRes.ok) {
            const fbJson = (await fallbackRes.json()) as { data?: typeof json.data };
            items = mapAudiusRows(fbJson.data || []);
          }
        }
        return { ok: true, tracks: items };
      } catch {
        return { ok: false, tracks: [] };
      }
    };

    const audiusRes = await fetchAudius();

    const mergedMap = new Map<string, ExternalTrackItem>();
    const normalizeKey = (title: string, artist: string) =>
      `${title.toLowerCase().replace(/\s*\([^)]*\)/g, '').trim()}::${artist
        .toLowerCase()
        .split(/[,&]|feat\.|ft\./i)[0]
        .trim()}`;

    // Prioritize user-uploaded full songs & Audius full tracks
    for (const s of db.state.uploadedSounds || []) {
      const qLower = rawQuery.toLowerCase();
      if (
        qLower &&
        !s.title.toLowerCase().includes(qLower) &&
        !s.artist.toLowerCase().includes(qLower) &&
        !(s.category || '').toLowerCase().includes(qLower)
      ) {
        continue;
      }
      const key = normalizeKey(s.title, s.artist);
      mergedMap.set(key, {
        id: s.id,
        title: s.title,
        artist: s.artist,
        duration: s.duration,
        durationSec: s.durationSec || 180,
        bpm: s.bpm || 110,
        notes: [],
        category: s.category,
        useCount: 'Full Song',
        previewUrl: s.previewUrl,
        coverUrl: s.coverUrl,
        source: s.source === 'cloudinary' ? 'cloudinary' : 'uploaded',
        isFullSong: true,
      });
    }
    for (const item of audiusRes.tracks) {
      const key = normalizeKey(item.title, item.artist);
      if (!mergedMap.has(key)) {
        mergedMap.set(key, item);
      }
    }

    if (!audiusRes.ok && mergedMap.size === 0) {
      res.status(503).json({
        ok: false,
        offline: true,
        error: 'Check internet to search all songs',
        tracks: [],
      });
      return;
    }

    res.json({
      ok: true,
      tracks: Array.from(mergedMap.values()).slice(0, 35),
    });
  });

  app.get('/api/bootstrap', (req: AuthedRequest, res) => {
    const token = getBearerToken(req);
    const verified = verifyToken(token);
    const adminToken =
      typeof req.headers['x-spark-admin-token'] === 'string'
        ? verifyToken(req.headers['x-spark-admin-token'])
        : null;
    const isAdminSession = Boolean(
      adminToken &&
        adminToken.kind === 'admin' &&
        adminToken.email &&
        (ADMIN_ALLOWED_EMAILS as readonly string[]).includes(
          adminToken.email.toLowerCase()
        )
    );
    const userId = verified && verified.kind === 'user' ? verified.sub : null;
    res.json({
      userToken: userId ? token : undefined,
      state: buildClientStateForUser(
        db,
        userId,
        isAdminSession,
        isAdminSession ? adminToken?.email || null : null
      ),
    });
  });

  const normalizePhoneDigits = (raw: string): string =>
    raw.replace(/[^\d]/g, '');

  const phonesMatch = (a: string, b: string): boolean => {
    const trimA = a.trim();
    const trimB = b.trim();
    if (!trimA || !trimB) return false;
    if (trimA === trimB) return true;
    const digitsA = normalizePhoneDigits(trimA);
    const digitsB = normalizePhoneDigits(trimB);
    if (!digitsA || !digitsB) return false;
    if (digitsA === digitsB) return true;
    if (digitsA.length >= 9 && digitsB.length >= 9) {
      return digitsA.slice(-9) === digitsB.slice(-9);
    }
    return false;
  };

  const findUserByLoginIdentifier = (identifier: string): User | undefined => {
    const raw = identifier.trim();
    if (!raw) return undefined;
    const exactPhone = db.state.users.find((u) => phonesMatch(u.phone, raw));
    if (exactPhone) return exactPhone;

    const cleanHandle = raw.toLowerCase().replace(/\s+/g, '');
    const withAt = cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`;
    return db.state.users.find(
      (u) =>
        u.handle.toLowerCase() === withAt ||
        u.handle.toLowerCase().replace(/^@+/, '') === cleanHandle.replace(/^@+/, '')
    );
  };

  // ---------- Auth Endpoints ----------
  app.post('/api/auth/signup', (req, res) => {
    const { name, phone, password, role, country } = req.body as {
      name?: string;
      phone?: string;
      password?: string;
      role?: UserRole;
      country?: CountryCode;
    };
    const cleanName = String(name || '').trim();
    const cleanPhone = String(phone || '').trim();
    const cleanPass = String(password || '');
    if (!cleanName || normalizePhoneDigits(cleanPhone).length < 6 || cleanPass.length < 4) {
      res.status(400).json({
        error: 'Provide your name, a valid phone number, and a password (4+ chars).',
      });
      return;
    }

    const exists = db.state.users.find((u) => phonesMatch(u.phone, cleanPhone));
    if (exists) {
      res.status(409).json({
        error: `Phone number is already registered (${exists.handle}). Please log in.`,
      });
      return;
    }

    const slug =
      cleanName
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '')
        .slice(0, 24) || 'user';
    const handleExists = db.state.users.some(
      (u) => u.handle.toLowerCase() === `@${slug}`
    );
    const finalHandle = handleExists
      ? `@${slug}${Math.floor(10 + Math.random() * 89)}`
      : `@${slug}`;
    const userRole: UserRole = role === 'hirer' ? 'hirer' : 'creator';
    const userCountry: CountryCode = country || 'Uganda';

    const newUser: User = {
      id: `user-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      name: cleanName,
      handle: finalHandle,
      phone: cleanPhone,
      role: userRole,
      country: userCountry,
      avatar: '',
      bio:
        userRole === 'creator'
          ? 'New creator on SPARK. Available for bookings and collaborations!'
          : 'Looking to discover and do BUSINESS with talented creators on SPARK.',
      skills:
        userRole === 'creator'
          ? ['Video Content', 'Collaborations']
          : ['Talent Scouting'],
      rating: 0,
      reviewsCount: 0,
      verifiedJobsCount: 0,
      followersCount: 1,
      followingIds: ['creator-zara'],
      savedVideoIds: [],
      blockedUserIds: [],
      coins: 100,
      diamonds: 0,
      realEarningsUgx: 0,
      totalGiftsReceived: 0,
      online: true,
      lastSeen: 'Online',
      isVerified: false,
      businessDescription: '',
      businessLocation: userCountry,
      businessPhotos: [],
      services: [],
    };

    db.userPasswordHashes[newUser.id] = hashPassword(cleanPass);
    db.state.users.unshift(newUser);
    saveStore(db);

    const token = signToken({
      sub: newUser.id,
      kind: 'user',
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14,
    });

    broadcastAll('user:created', sanitizeUser(newUser));
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: sanitizeUser(newUser),
      state: buildClientStateForUser(db, newUser.id),
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { phone, password, country } = req.body as {
      phone?: string;
      password?: string;
      country?: CountryCode;
    };
    const cleanPhone = String(phone || '').trim();
    const cleanPass = String(password || '');
    const found = findUserByLoginIdentifier(cleanPhone);
    if (!found) {
      res.status(404).json({
        error:
          'Account not found for that phone number or @username. Check your details or tap Sign Up.',
      });
      return;
    }

    const storedHash = db.userPasswordHashes[found.id];
    if (!storedHash || !verifyPassword(cleanPass, storedHash)) {
      res.status(401).json({ error: 'Incorrect password. Please try again.' });
      return;
    }
    if (found.isBanned) {
      res.status(403).json({
        error: 'This account has been suspended by SPARK Admin.',
      });
      return;
    }

    if (country && country !== found.country) {
      found.country = country;
    }
    found.online = true;
    found.lastSeen = 'Online';
    saveStore(db);

    const token = signToken({
      sub: found.id,
      kind: 'user',
      exp: Date.now() + 1000 * 60 * 60 * 24 * 14,
    });
    setSessionCookie(req, res, token);
    res.json({
      token,
      user: sanitizeUser(found),
      state: buildClientStateForUser(db, found.id),
    });
  });

  app.post('/api/auth/supabase-session', async (req, res) => {
    const authHeader = req.headers.authorization;
    const headerToken = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';
    const body = (req.body || {}) as {
      accessToken?: string;
      country?: CountryCode;
      role?: UserRole;
      name?: string;
      phone?: string;
      avatarUrl?: string;
    };
    const accessToken = String(body.accessToken || headerToken || '').trim();
    if (!accessToken) {
      res.status(400).json({ error: 'Missing Supabase access token.' });
      return;
    }

    const supaUrl = (
      process.env.VITE_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      ''
    ).trim();
    const supaKey = (
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      ''
    ).trim();

    if (!supaUrl || !supaKey || !/^https?:\/\//i.test(supaUrl)) {
      res.status(503).json({ error: 'Supabase Auth is not configured on the server.' });
      return;
    }

    try {
      const verifyRes = await fetch(`${supaUrl.replace(/\/+$/, '')}/auth/v1/user`, {
        method: 'GET',
        headers: {
          apikey: supaKey,
          Authorization: `Bearer ${accessToken}`,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!verifyRes.ok) {
        res.status(401).json({ error: 'Invalid or expired Supabase session.' });
        return;
      }

      const supaUser = (await verifyRes.json()) as {
        id?: string;
        email?: string;
        phone?: string;
        user_metadata?: Record<string, unknown>;
      };

      if (!supaUser?.id) {
        res.status(401).json({ error: 'Supabase user profile unavailable.' });
        return;
      }

      const rawSupaEmail = (supaUser.email || '').trim().toLowerCase();
      const isSyntheticPhoneEmail = /^\d+@phone\.spark\.app$/i.test(rawSupaEmail);
      const cleanEmail = isSyntheticPhoneEmail ? '' : rawSupaEmail;
      const syntheticDigits = isSyntheticPhoneEmail
        ? rawSupaEmail.split('@')[0].replace(/\D/g, '')
        : '';
      const syntheticPhone = syntheticDigits ? `+${syntheticDigits}` : '';

      const meta = supaUser.user_metadata || {};
      const preferredCountry: CountryCode =
        (typeof body.country === 'string' && body.country.trim().slice(0, 64)) ||
        (typeof meta.country === 'string' && meta.country.trim()
          ? (meta.country.trim().slice(0, 64) as CountryCode)
          : 'Uganda');
      const cleanPhoneCandidate =
        (typeof body.phone === 'string' && body.phone.trim().slice(0, 32)) ||
        (typeof meta.phone === 'string' && meta.phone.trim().slice(0, 32)) ||
        (supaUser.phone || '').slice(0, 32) ||
        syntheticPhone;

      let found =
        db.state.users.find((u) => u.id === supaUser.id) ||
        (cleanEmail
          ? db.state.users.find((u) => (u.email || '').trim().toLowerCase() === cleanEmail)
          : undefined) ||
        (cleanPhoneCandidate
          ? db.state.users.find((u) => (u.phone || '').trim() === cleanPhoneCandidate)
          : undefined);
      const isGooglePhotoUrl = (val: unknown): boolean => {
        if (typeof val !== 'string') return false;
        const lower = val.trim().toLowerCase();
        return lower.includes('googleusercontent.com') || lower.includes('ggpht.com');
      };
      const isAllowedAvatarUrl = (val: unknown): val is string => {
        if (!isSafeMediaUrl(val)) return false;
        const trimmed = val.trim();
        if (trimmed.startsWith('data:')) {
          return trimmed.startsWith('data:image/') && trimmed.length <= 300_000;
        }
        return trimmed.length <= 2048;
      };
      const explicitAvatar =
        isAllowedAvatarUrl(body.avatarUrl) && !isGooglePhotoUrl(body.avatarUrl)
          ? body.avatarUrl.trim()
          : '';

      if (!found) {
        const cleanName =
          (typeof body.name === 'string' && body.name.trim().slice(0, 80)) ||
          (typeof meta.full_name === 'string' && meta.full_name.trim().slice(0, 80)) ||
          (typeof meta.name === 'string' && meta.name.trim().slice(0, 80)) ||
          (cleanEmail ? cleanEmail.split('@')[0].slice(0, 80) : cleanPhoneCandidate || 'User');
        const cleanPhone = cleanPhoneCandidate;
        const userRole: UserRole =
          body.role === 'hirer' || meta.role === 'hirer' ? 'hirer' : 'creator';
        const slug =
          cleanName
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 24) || 'user';
        const handleExists = db.state.users.some(
          (u) => u.handle.toLowerCase() === `@${slug}`
        );
        const finalHandle = handleExists
          ? `@${slug}${Math.floor(10 + Math.random() * 89)}`
          : `@${slug}`;

        const created: User = {
          id: supaUser.id,
          name: cleanName,
          handle: finalHandle,
          phone: cleanPhone,
          email: cleanEmail || undefined,
          role: userRole,
          country: preferredCountry,
          avatar: explicitAvatar,
          bio:
            userRole === 'creator'
              ? 'New creator on SPARK. Available for bookings and collaborations!'
              : 'Looking to discover and do BUSINESS with talented creators on SPARK.',
          skills:
            userRole === 'creator'
              ? ['Video Content', 'Collaborations']
              : ['Talent Scouting'],
          rating: 0,
          reviewsCount: 0,
          verifiedJobsCount: 0,
          followersCount: 1,
          followingIds: ['creator-zara'],
          savedVideoIds: [],
          blockedUserIds: [],
          coins: 100,
          diamonds: 0,
          realEarningsUgx: 0,
          totalGiftsReceived: 0,
          online: true,
          lastSeen: 'Online',
          isVerified: false,
          businessDescription: '',
          businessLocation: preferredCountry,
          businessPhotos: [],
          services: [],
        };

        db.state.users.unshift(created);
        saveStore(db);
        broadcastAll('user:created', (() => {
          const pub = sanitizeUser(created);
          delete pub.email;
          return pub;
        })());
        found = created;
      } else {
        if (found.isBanned) {
          res.status(403).json({ error: 'This account has been suspended by SPARK Admin.' });
          return;
        }
        if (cleanEmail && !found.email) {
          found.email = cleanEmail;
        } else if (found.email && /^\d+@phone\.spark\.app$/i.test(found.email)) {
          delete found.email;
        }
        if (!found.phone && cleanPhoneCandidate) {
          found.phone = cleanPhoneCandidate;
        }
        const metaDisplayName =
          (typeof meta.full_name === 'string' && meta.full_name.trim().slice(0, 80)) ||
          (typeof meta.name === 'string' && meta.name.trim().slice(0, 80)) ||
          '';
        if (typeof body.name === 'string' && body.name.trim()) {
          found.name = body.name.trim().slice(0, 80);
        } else if (metaDisplayName && (!found.name || found.name === 'SPARK Creator')) {
          found.name = metaDisplayName;
        }
        if (typeof body.phone === 'string' && body.phone.trim()) {
          found.phone = body.phone.trim().slice(0, 32);
        }
        if (typeof body.country === 'string' && body.country.trim()) {
          found.country = body.country.trim().slice(0, 64);
        }
        if (body.role === 'hirer' || body.role === 'creator') {
          found.role = body.role;
        }
        if (explicitAvatar) {
          found.avatar = explicitAvatar;
        } else if (
          found.avatar &&
          (found.avatar.startsWith('/src/assets/images/creator_') ||
            isGooglePhotoUrl(found.avatar))
        ) {
          found.avatar = '';
        }
        found.online = true;
        found.lastSeen = 'Online';
        saveStore(db);
      }

      const token = signToken({
        sub: found.id,
        kind: 'user',
        exp: Date.now() + 1000 * 60 * 60 * 24 * 14,
      });
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: sanitizeUser(found),
        state: buildClientStateForUser(db, found.id),
      });
    } catch {
      res.status(502).json({ error: 'Unable to verify Supabase session right now.' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ---------- Admin Auth (Server-Verified, First-Run Claim Flow) ----------
  app.get('/api/admin/status', (_req, res) => {
    const envPass = getAdminSecretFromEnv();
    const isConfigured = Boolean(envPass) || Boolean(db.adminPasswordHash);
    const canClaimFirstRun = !envPass && !db.adminPasswordHash;
    res.json({ isConfigured, canClaimFirstRun });
  });

  app.post('/api/admin/claim', (req, res) => {
    const envPass = getAdminSecretFromEnv();
    if (envPass || db.adminPasswordHash) {
      res.status(409).json({
        error: 'Admin password is already configured. Please log in instead.',
      });
      return;
    }
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!(ADMIN_ALLOWED_EMAILS as readonly string[]).includes(email)) {
      res.status(403).json({
        error: 'Access denied. Only authorized SPARK Admin emails can claim setup.',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({
        error: 'Choose a strong Admin password (at least 8 characters).',
      });
      return;
    }

    db.adminPasswordHash = hashPassword(password);
    saveStore(db);

    const adminToken = signToken({
      sub: email,
      kind: 'admin',
      email,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    });
    res.json({
      adminEmail: email,
      adminToken,
      state: buildClientStateForUser(db, null, true, email),
    });
  });

  app.post('/api/admin/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      res.status(400).json({ error: 'Enter both Admin Email and Password.' });
      return;
    }
    if (!(ADMIN_ALLOWED_EMAILS as readonly string[]).includes(email)) {
      res.status(403).json({
        error: 'Access denied. Only authorized SPARK Admin emails can log in.',
      });
      return;
    }

    const envPass = getAdminSecretFromEnv();
    let verified = false;
    if (envPass) {
      verified = constantTimeCompareStrings(password, envPass);
    } else if (db.adminPasswordHash) {
      verified = verifyPassword(password, db.adminPasswordHash);
    } else {
      res.status(400).json({
        error: 'No Admin password claimed yet. Set up your initial Admin password below.',
        canClaimFirstRun: true,
      });
      return;
    }

    if (!verified) {
      res.status(401).json({ error: 'Incorrect Admin Password. Please try again.' });
      return;
    }

    const adminToken = signToken({
      sub: email,
      kind: 'admin',
      email,
      exp: Date.now() + 1000 * 60 * 60 * 12,
    });
    res.json({
      adminEmail: email,
      adminToken,
    });
  });

  // ---------- Videos & Analytics ----------
  app.post('/api/videos', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const body = req.body as Partial<VideoPost>;
    if (!body.mediaUrl || !isSafeMediaUrl(body.mediaUrl)) {
      res.status(400).json({ error: 'Invalid video or image media URL.' });
      return;
    }
    const lowerUrl = body.mediaUrl.trim().toLowerCase();
    const isTempVideoUrl =
      lowerUrl.startsWith('blob:') ||
      lowerUrl.startsWith('data:video/') ||
      (Boolean(body.isVideoFile) && !isPermanentVideoUrl(body.mediaUrl));
    if (isTempVideoUrl) {
      recordUploadFailure(userId, body.id || 'invalid-permanent-url');
      res.status(400).json({
        error: 'Videos must be uploaded to permanent cloud storage before saving. Temporary local URLs are not allowed.',
      });
      return;
    }
    const cleanCover =
      body.coverUrl && isSafeMediaUrl(body.coverUrl) && !body.coverUrl.trim().toLowerCase().startsWith('blob:')
        ? body.coverUrl
        : undefined;

    const isImgMedia = isImageUrlPath(body.mediaUrl);
    const derivedFallback =
      body.fallbackMediaUrl && isSafeMediaUrl(body.fallbackMediaUrl)
        ? body.fallbackMediaUrl
        : buildCloudinary480pFallback(body.mediaUrl);

    const creatorCountry =
      (typeof body.country === 'string' && body.country.trim()) ||
      db.state.users.find((u) => u.id === userId)?.country ||
      'Uganda';

    const newVideo: VideoPost = {
      id: body.id || `vid-${Date.now()}`,
      creatorId: userId,
      country: creatorCountry as CountryCode,
      title: String(body.title || body.caption || 'SPARK Video').slice(0, 60),
      caption: String(body.caption || '').slice(0, 500),
      hashtags: Array.isArray(body.hashtags)
        ? body.hashtags.map((h) => String(h).slice(0, 40)).slice(0, 12)
        : ['#spark'],
      category: (body.category || 'Dance') as VideoCategory,
      mediaUrl: body.mediaUrl,
      fallbackMediaUrl: derivedFallback,
      coverUrl: cleanCover,
      isVideoFile:
        !isImgMedia &&
        (Boolean(body.isVideoFile) ||
          Boolean(body.mediaUrl?.match(/\.(mp4|mov|webm|m4v|mkv|3gp)($|\?)/i)) ||
          Boolean(body.mediaUrl?.startsWith('blob:')) ||
          Boolean(body.mediaUrl?.startsWith('data:video/')) ||
          Boolean(body.mediaUrl?.includes('/video/upload/')) ||
          Boolean(body.mediaUrl?.includes('/storage/v1/object/public/videos/'))),
      likesCount: 0,
      viewsCount: 0,
      watchTimeSec: 0,
      completionsCount: 0,
      trimStartSec:
        typeof body.trimStartSec === 'number' ? body.trimStartSec : undefined,
      trimEndSec:
        typeof body.trimEndSec === 'number' ? body.trimEndSec : undefined,
      likedByMe: false,
      likedByUserIds: [],
      sharesCount: 0,
      comments: [],
      createdAt: 'Just now',
      soundId: body.soundId,
      soundName: String(body.soundName || 'Original sound').slice(0, 120),
      soundPreviewUrl: (() => {
        if (body.soundPreviewUrl && isSafeMediaUrl(body.soundPreviewUrl)) {
          return body.soundPreviewUrl;
        }
        const label = String(body.soundName || '').trim().toLowerCase();
        const match = (db.state.uploadedSounds || []).find(
          (s) =>
            (body.soundId && s.id === body.soundId) ||
            (label &&
              (label === `${s.title} - ${s.artist}`.toLowerCase() ||
                label === s.title.toLowerCase()))
        );
        return match?.previewUrl && isSafeMediaUrl(match.previewUrl) ? match.previewUrl : undefined;
      })(),
      soundDurationSec:
        typeof body.soundDurationSec === 'number' && body.soundDurationSec > 0
          ? body.soundDurationSec
          : (db.state.uploadedSounds || []).find((s) => body.soundId && s.id === body.soundId)
              ?.durationSec || undefined,
      soundVolume:
        typeof body.soundVolume === 'number'
          ? Math.max(0, Math.min(100, body.soundVolume))
          : 85,
      originalVolume:
        typeof body.originalVolume === 'number'
          ? Math.max(0, Math.min(100, body.originalVolume))
          : 100,
      soundStartSec:
        typeof body.soundStartSec === 'number'
          ? Math.max(0, body.soundStartSec)
          : 0,
      viewedByUserIds: [],
      filterId: body.filterId,
      qualityLabel: body.qualityLabel,
      privacy: (body.privacy || 'Everyone') as PrivacySetting,
      textOverlays: Array.isArray(body.textOverlays) ? body.textOverlays : [],
      stickers: Array.isArray(body.stickers) ? body.stickers : [],
      overlays: Array.isArray(body.overlays) ? body.overlays : [],
      cropAspect: body.cropAspect,
      playbackRate: body.playbackRate,
      duetFromCreatorHandle: body.duetFromCreatorHandle,
    };

    if (!db.state.videos.some((v) => v.id === newVideo.id)) {
      db.state.videos.unshift(newVideo);
      db.state.analyticsEvents = [
        ...(db.state.analyticsEvents || []).slice(-4999),
        {
          id: `evt-up-${Date.now()}`,
          eventType: 'upload_success',
          userId,
          targetId: newVideo.id,
          createdAt: Date.now(),
        },
      ];
      saveStore(db);
      broadcastAll('video:created', newVideo);

      // Mirror post directly into Supabase public.videos only when not already in Supabase Storage
      const sbUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
      const sbKey =
        process.env.VITE_SUPABASE_ANON_KEY ||
        process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_ANON_KEY;
      if (
        sbUrl &&
        sbKey &&
        /^https?:\/\//i.test(newVideo.mediaUrl) &&
        !isSupabaseStorageMediaUrl(newVideo.mediaUrl)
      ) {
        const baseSbBody = {
          id: newVideo.id,
          user_id: newVideo.creatorId,
          video_url: newVideo.mediaUrl,
          caption: newVideo.caption,
          hashtags: newVideo.hashtags,
          music: newVideo.soundName || 'No music',
          cover_url: newVideo.coverUrl || null,
          likes: newVideo.likesCount || 0,
          views: newVideo.viewsCount || 0,
          created_at: new Date().toISOString(),
        };
        const withCountrySbBody = {
          ...baseSbBody,
          country: newVideo.country || 'Uganda',
        };
        const sbHeaders = {
          apikey: sbKey,
          Authorization: `Bearer ${sbKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=ignore-duplicates',
        };
        fetch(`${sbUrl.replace(/\/+$/, '')}/rest/v1/videos`, {
          method: 'POST',
          headers: sbHeaders,
          body: JSON.stringify(withCountrySbBody),
        })
          .then((sbRes) => {
            if (!sbRes.ok) {
              return fetch(`${sbUrl.replace(/\/+$/, '')}/rest/v1/videos`, {
                method: 'POST',
                headers: sbHeaders,
                body: JSON.stringify(baseSbBody),
              });
            }
          })
          .catch(() => {});
      }
    }
    res.json({ video: newVideo });
  });

  app.patch('/api/videos/:id', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    if (vid.creatorId !== userId) {
      res.status(403).json({ error: 'You can only edit your own videos.' });
      return;
    }
    const { caption, hashtags, category, privacy } = req.body as {
      caption?: string;
      hashtags?: string[];
      category?: VideoCategory;
      privacy?: PrivacySetting;
    };
    if (typeof caption === 'string' && caption.trim()) {
      vid.caption = caption.trim().slice(0, 500);
      vid.title = vid.caption.slice(0, 40);
    }
    if (Array.isArray(hashtags)) {
      vid.hashtags = hashtags
        .map((h) => {
          const clean = String(h).trim().slice(0, 40);
          return clean.startsWith('#') ? clean : `#${clean}`;
        })
        .filter((h) => h.length > 1)
        .slice(0, 12);
    }
    if (category) vid.category = category;
    if (privacy) vid.privacy = privacy;

    saveStore(db);
    broadcastAll('video:updated', vid);
    res.json({ video: vid });
  });

  app.delete('/api/videos/:id', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    if (vid.creatorId !== userId) {
      res.status(403).json({ error: 'You can only delete your own videos.' });
      return;
    }
    db.state.videos = db.state.videos.filter((v) => v.id !== vid.id);
    db.state.users.forEach((u) => {
      u.savedVideoIds = u.savedVideoIds.filter((id) => id !== vid.id);
    });
    db.state.reports = db.state.reports.filter((r) => r.targetId !== vid.id);
    saveStore(db);
    broadcastAll('video:deleted', { videoId: vid.id });
    res.json({ ok: true });
  });

  registerVideoExportRoutes(app);

  app.post('/api/videos/:id/view', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const incrementView = Boolean(req.body?.incrementView);
    const watchDelta = Math.min(
      360,
      Math.max(0, Number(req.body?.watchTimeDeltaSec || 0))
    );
    const completed = Boolean(req.body?.completed);

    // Real unique viewer tracking: loop replays NEVER inflate viewsCount
    vid.viewedByUserIds = Array.isArray(vid.viewedByUserIds) ? vid.viewedByUserIds : [];
    let crossedMilestone: number | null = null;
    if (incrementView && !vid.viewedByUserIds.includes(userId)) {
      vid.viewedByUserIds.push(userId);
      const nextViews = (vid.viewsCount || 0) + 1;
      vid.viewsCount = nextViews;
      if ([10, 50, 100, 500, 1000].includes(nextViews)) {
        crossedMilestone = nextViews;
      }
    }
    if (watchDelta > 0) {
      vid.watchTimeSec = Math.round(((vid.watchTimeSec || 0) + watchDelta) * 10) / 10;
      db.state.analyticsEvents = [
        ...(db.state.analyticsEvents || []).slice(-4999),
        {
          id: `evt-w-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          eventType: 'watch',
          userId,
          targetId: vid.id,
          durationSec: watchDelta,
          createdAt: Date.now(),
        },
      ];
    }
    if (completed) {
      vid.completionsCount = (vid.completionsCount || 0) + 1;
      db.state.analyticsEvents = [
        ...(db.state.analyticsEvents || []).slice(-4999),
        {
          id: `evt-c-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          eventType: 'completion',
          userId,
          targetId: vid.id,
          createdAt: Date.now(),
        },
      ];
    }

    if (crossedMilestone !== null) {
      const milestoneNotif: NotificationItem = {
        id: `notif-ms-${Date.now()}`,
        type: 'milestone',
        title: `Milestone: ${crossedMilestone} Views!`,
        body: `Your video "${vid.title}" reached ${crossedMilestone.toLocaleString()} real views!`,
        time: 'Just now',
        read: false,
        recipientUserId: vid.creatorId,
        targetUserId: vid.creatorId,
        targetVideoId: vid.id,
      };
      db.state.notifications.unshift(milestoneNotif);
      sendToUsers([vid.creatorId], 'notification:new', milestoneNotif);
    }

    saveStore(db);
    broadcastAll('video:metrics', {
      videoId: vid.id,
      viewsCount: vid.viewsCount,
      watchTimeSec: vid.watchTimeSec,
      completionsCount: vid.completionsCount,
    });
    res.json({
      viewsCount: vid.viewsCount,
      watchTimeSec: vid.watchTimeSec,
      completionsCount: vid.completionsCount,
    });
  });

  const getOptionalUserId = (req: Request): string | null => {
    const token = getBearerToken(req);
    const payload = verifyToken(token);
    return payload && payload.kind === 'user' ? payload.sub : null;
  };

  app.get('/api/videos', (req, res) => {
    const viewerId = getOptionalUserId(req);
    const creatorId = typeof req.query.creatorId === 'string' ? req.query.creatorId.trim() : '';
    const items = db.state.videos
      .filter((v) => (!creatorId ? true : v.creatorId === creatorId))
      .map((v) => {
        const likedIds = Array.isArray(v.likedByUserIds) ? v.likedByUserIds : [];
        const likeCount = likedIds.length;
        const commentCount = Array.isArray(v.comments)
          ? v.comments.filter((c) => !c.isDeleted).length
          : 0;
        const isLikedByMe = viewerId ? likedIds.includes(viewerId) : false;
        return {
          ...v,
          likesCount: likeCount,
          commentCount,
          likedByMe: isLikedByMe,
          like_count: likeCount,
          comment_count: commentCount,
          is_liked_by_me: isLikedByMe,
        };
      });
    res.json({ videos: items });
  });

  app.get('/api/videos/:id/comments', (req, res) => {
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const comments = Array.isArray(vid.comments) ? vid.comments : [];
    const commentCount = comments.filter((c) => !c.isDeleted).length;
    res.json({ comments, comment_count: commentCount, commentCount });
  });

  app.post('/api/videos/:id/like', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const liker = db.state.users.find((u) => u.id === userId);
    const likedIds = new Set(vid.likedByUserIds || []);

    const willLike = !likedIds.has(userId);
    if (willLike) {
      likedIds.add(userId);
    } else {
      likedIds.delete(userId);
    }
    vid.likedByUserIds = Array.from(likedIds);
    vid.likesCount = vid.likedByUserIds.length;

    let newNotif: NotificationItem | null = null;
    if (willLike && liker && vid.creatorId !== userId) {
      newNotif = {
        id: `notif-${Date.now()}`,
        type: 'like',
        title: 'New Like',
        body: `${liker.name} liked "${vid.title}".`,
        time: 'Just now',
        read: false,
        targetUserId: vid.creatorId,
      };
      db.state.notifications.unshift(newNotif);
    }

    saveStore(db);
    broadcastAll('video:liked', {
      videoId: vid.id,
      likesCount: vid.likesCount,
      likedByUserIds: vid.likedByUserIds,
    });
    if (newNotif) {
      sendToUsers([vid.creatorId], 'notification:new', newNotif);
    }
    res.json({
      likesCount: vid.likesCount,
      likedByMe: willLike,
      like_count: vid.likesCount,
      is_liked_by_me: willLike,
    });
  });

  app.post('/api/videos/:id/save', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const user = db.state.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const videoId = req.params.id;
    const saved = user.savedVideoIds.includes(videoId);
    user.savedVideoIds = saved
      ? user.savedVideoIds.filter((id) => id !== videoId)
      : [videoId, ...user.savedVideoIds];
    saveStore(db);
    res.json({ savedVideoIds: user.savedVideoIds });
  });

  app.post('/api/videos/:id/share', requireUser, (req, res) => {
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    vid.sharesCount += 1;
    saveStore(db);
    broadcastAll('video:updated', vid);
    res.json({ sharesCount: vid.sharesCount });
  });

  app.post('/api/videos/:id/repost', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const list = vid.repostedByIds || [];
    const exists = list.includes(userId);
    vid.repostedByIds = exists
      ? list.filter((id) => id !== userId)
      : [userId, ...list];
    if (!exists) vid.sharesCount += 1;
    saveStore(db);
    broadcastAll('video:updated', vid);
    res.json({ video: vid });
  });

  const actionRateMap = new Map<string, number[]>();
  const isRateLimited = (key: string, maxHits: number, windowMs: number): boolean => {
    const now = Date.now();
    const hits = (actionRateMap.get(key) || []).filter((t) => now - t < windowMs);
    if (hits.length >= maxHits) {
      actionRateMap.set(key, hits);
      return true;
    }
    hits.push(now);
    actionRateMap.set(key, hits);
    return false;
  };

  app.post('/api/videos/:id/comments', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    if (isRateLimited(`comment:${userId}`, 10, 60_000)) {
      res.status(429).json({ error: 'Slow down! Too many comments in a short time.' });
      return;
    }
    const user = db.state.users.find((u) => u.id === userId);
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!user || !vid) {
      res.status(404).json({ error: 'Video or user not found.' });
      return;
    }
    const creator = db.state.users.find((u) => u.id === vid.creatorId);
    if (creator?.privacySettings?.allowComments === false) {
      res.status(403).json({ error: 'Comments are turned off by this creator.' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 400);
    if (!text) {
      res.status(400).json({ error: 'Comment text is required.' });
      return;
    }
    const comment = {
      id: `c-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId: user.id,
      userName: user.name,
      userHandle: user.handle,
      userAvatar: user.avatar,
      text,
      createdAt: 'Just now',
    };
    vid.comments.push(comment);

    if (vid.creatorId !== user.id) {
      const notif: NotificationItem = {
        id: `notif-cmt-${Date.now()}`,
        type: 'comment',
        title: 'New Comment',
        body: `${user.name}: "${text.slice(0, 60)}"`,
        time: 'Just now',
        read: false,
        recipientUserId: vid.creatorId,
        targetUserId: user.id,
        targetVideoId: vid.id,
      };
      db.state.notifications.unshift(notif);
      sendToUsers([vid.creatorId], 'notification:new', notif);
    }

    const commentCount = vid.comments.filter((c) => !c.isDeleted).length;
    saveStore(db);
    broadcastAll('comment:added', { videoId: vid.id, comment, commentCount });
    res.json({ comment, commentCount, comment_count: commentCount });
  });

  app.delete(
    '/api/videos/:id/comments/:commentId',
    requireUser,
    (req: AuthedRequest, res) => {
      const userId = req.authUser!.sub;
      const vid = db.state.videos.find((v) => v.id === req.params.id);
      if (!vid) {
        res.status(404).json({ error: 'Video not found.' });
        return;
      }
      const comment = vid.comments.find((c) => c.id === req.params.commentId);
      if (!comment) {
        res.status(404).json({ error: 'Comment not found.' });
        return;
      }
      if (comment.userId !== userId && vid.creatorId !== userId) {
        res.status(403).json({
          error: 'Only the video owner or comment author can remove this comment.',
        });
        return;
      }
      vid.comments = vid.comments.filter((c) => c.id !== comment.id);
      saveStore(db);
      broadcastAll('comment:deleted', {
        videoId: vid.id,
        commentId: comment.id,
      });
      res.json({ ok: true });
    }
  );

  // ---------- Stories ----------
  app.post('/api/stories', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const body = req.body as Partial<StoryItem>;
    if (!body.mediaUrl || !isSafeMediaUrl(body.mediaUrl)) {
      res.status(400).json({ error: 'Invalid story media URL.' });
      return;
    }
    const createdAt = Date.now();
    const story: StoryItem = {
      id: body.id || `story-${createdAt}`,
      creatorId: userId,
      mediaUrl: body.mediaUrl,
      isVideoFile: Boolean(body.isVideoFile),
      filterId: body.filterId,
      soundId: body.soundId,
      soundName: body.soundName ? String(body.soundName).slice(0, 120) : undefined,
      soundPreviewUrl:
        body.soundPreviewUrl && isSafeMediaUrl(body.soundPreviewUrl)
          ? body.soundPreviewUrl
          : undefined,
      textOverlays: Array.isArray(body.textOverlays) ? body.textOverlays : [],
      stickers: Array.isArray(body.stickers) ? body.stickers : [],
      overlays: Array.isArray(body.overlays) ? body.overlays : [],
      cropAspect: body.cropAspect,
      playbackRate: body.playbackRate,
      privacy: (body.privacy || 'Everyone') as PrivacySetting,
      createdAt,
      expiresAt: createdAt + 24 * 60 * 60 * 1000,
    };
    if (!db.state.stories.some((s) => s.id === story.id)) {
      db.state.stories.unshift(story);
      saveStore(db);
      broadcastAll('story:created', story);
    }
    res.json({ story });
  });

  app.delete('/api/stories/:id', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const story = db.state.stories.find((s) => s.id === req.params.id);
    if (!story) {
      res.status(404).json({ error: 'Story not found.' });
      return;
    }
    if (story.creatorId !== userId) {
      res.status(403).json({ error: 'You can only delete your own story.' });
      return;
    }
    db.state.stories = db.state.stories.filter((s) => s.id !== story.id);
    saveStore(db);
    broadcastAll('story:deleted', { storyId: story.id });
    res.json({ ok: true });
  });

  // ---------- Profile, Follow, Block, Review, Reports ----------
  app.patch('/api/profile', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const user = db.state.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const updates = req.body as Partial<User>;
    if (typeof updates.name === 'string' && updates.name.trim()) {
      user.name = updates.name.trim().slice(0, 60);
    }
    if (typeof updates.bio === 'string') {
      user.bio = updates.bio.trim().slice(0, 400);
    }
    if (Array.isArray(updates.skills)) {
      user.skills = updates.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
    }
    if (updates.country) user.country = updates.country;
    if (updates.avatar && isSafeMediaUrl(updates.avatar)) {
      user.avatar = updates.avatar;
    }
    if (typeof updates.businessDescription === 'string') {
      user.businessDescription = updates.businessDescription.slice(0, 3000);
    }
    if (typeof updates.businessLocation === 'string') {
      user.businessLocation = updates.businessLocation.trim().slice(0, 200);
    }
    if (Array.isArray(updates.businessPhotos)) {
      user.businessPhotos = updates.businessPhotos
        .filter((p) => isSafeMediaUrl(p))
        .slice(0, 10);
    }
    if (Array.isArray(updates.services)) {
      user.services = (updates.services as BusinessServiceItem[])
        .filter((s) => s && typeof s.title === 'string' && s.title.trim())
        .slice(0, 20)
        .map((s) => ({
          id: String(s.id || `srv-${Date.now()}`),
          title: String(s.title).trim().slice(0, 80),
          priceLabel: String(s.priceLabel || 'Contact for price').trim().slice(0, 40),
          description: String(s.description || '').trim().slice(0, 200),
        }));
    }
    if (updates.notificationPrefs && typeof updates.notificationPrefs === 'object') {
      user.notificationPrefs = updates.notificationPrefs as NotificationPreferences;
    }
    if (updates.privacySettings && typeof updates.privacySettings === 'object') {
      user.privacySettings = updates.privacySettings as PrivacySettings;
    }
    if (Array.isArray(updates.preferredInterests)) {
      user.preferredInterests = updates.preferredInterests
        .map((i) => String(i).trim())
        .filter(Boolean)
        .slice(0, 20);
    }
    if (updates.appearanceTheme && ['dark', 'amoled', 'purple'].includes(updates.appearanceTheme)) {
      user.appearanceTheme = updates.appearanceTheme;
    }

    saveStore(db);
    const clean = sanitizeUser(user);
    broadcastAll('user:updated', clean);
    res.json({ user: clean });
  });

  app.post('/api/profile/password', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const oldPassword = String(req.body?.oldPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 4) {
      res.status(400).json({ error: 'New password must be at least 4 characters.' });
      return;
    }
    const storedHash = db.userPasswordHashes[userId];
    if (storedHash && !verifyPassword(oldPassword, storedHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.userPasswordHashes[userId] = hashPassword(newPassword);
    saveStore(db);
    res.json({ ok: true });
  });

  app.delete('/api/profile', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    db.state.users = db.state.users.filter((u) => u.id !== userId);
    db.state.videos = db.state.videos.filter((v) => v.creatorId !== userId);
    db.state.stories = db.state.stories.filter((s) => s.creatorId !== userId);
    delete db.userPasswordHashes[userId];
    saveStore(db);
    clearSessionCookie(req, res);
    broadcastAll('admin:sync', {});
    res.json({ ok: true });
  });

  app.get('/api/users/:id/profile', (req, res) => {
    const targetId = req.params.id;
    const viewerId = getOptionalUserId(req);
    const target = db.state.users.find((u) => u.id === targetId);
    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const viewer = viewerId ? db.state.users.find((u) => u.id === viewerId) || null : null;
    const followersCount = db.state.users.reduce(
      (count, u) => count + (Array.isArray(u.followingIds) && u.followingIds.includes(targetId) ? 1 : 0),
      0
    );
    const followingCount = Array.isArray(target.followingIds) ? target.followingIds.length : 0;
    const totalLikes = db.state.videos
      .filter((v) => v.creatorId === targetId)
      .reduce((sum, v) => sum + (Array.isArray(v.likedByUserIds) ? v.likedByUserIds.length : 0), 0);
    const isFollowingByMe = viewer ? (viewer.followingIds || []).includes(targetId) : false;

    const clean = sanitizeUser(target);
    if (!viewerId || viewerId !== targetId) {
      delete clean.email;
    }
    res.json({
      profile: {
        ...clean,
        followersCount,
        followingCount,
        totalLikes,
        isFollowingByMe,
        followers_count: followersCount,
        following_count: followingCount,
        total_likes: totalLikes,
        is_following_by_me: isFollowingByMe,
        verification_badge_color: clean.verificationBadgeColor || null,
      },
    });
  });

  app.post('/api/users/:id/follow', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const targetId = req.params.id;
    if (meId === targetId) {
      res.status(400).json({ error: 'Cannot follow yourself.' });
      return;
    }
    const me = db.state.users.find((u) => u.id === meId);
    const target = db.state.users.find((u) => u.id === targetId);
    if (!me || !target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const following = me.followingIds.includes(targetId);
    me.followingIds = following
      ? me.followingIds.filter((id) => id !== targetId)
      : Array.from(new Set([...me.followingIds, targetId]));
    const nextFollowing = !following;
    target.followersCount = db.state.users.reduce(
      (count, u) => count + (Array.isArray(u.followingIds) && u.followingIds.includes(targetId) ? 1 : 0),
      0
    );
    const myFollowingCount = me.followingIds.length;

    let notif: NotificationItem | null = null;
    if (nextFollowing) {
      notif = {
        id: `notif-${Date.now()}`,
        type: 'follower',
        title: 'New Follower',
        body: `${me.name} started following you.`,
        time: 'Just now',
        read: false,
        targetUserId: target.id,
      };
      db.state.notifications.unshift(notif);
    }

    saveStore(db);
    broadcastAll('user:updated', sanitizeUser(me));
    broadcastAll('user:updated', sanitizeUser(target));
    if (notif) sendToUsers([target.id], 'notification:new', notif);
    res.json({
      followingIds: me.followingIds,
      targetFollowersCount: target.followersCount,
      followers_count: target.followersCount,
      following_count: myFollowingCount,
      is_following_by_me: nextFollowing,
    });
  });

  app.post('/api/users/:id/block', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const targetId = req.params.id;
    if (meId === targetId) {
      res.status(400).json({ error: 'Cannot block yourself.' });
      return;
    }
    const me = db.state.users.find((u) => u.id === meId);
    if (!me) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const blocked = new Set(me.blockedUserIds || []);
    if (blocked.has(targetId)) {
      blocked.delete(targetId);
    } else {
      blocked.add(targetId);
      me.followingIds = me.followingIds.filter((id) => id !== targetId);
    }
    me.blockedUserIds = Array.from(blocked);
    saveStore(db);
    res.json({ blockedUserIds: me.blockedUserIds });
  });

  app.post('/api/users/:id/review', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const creatorId = req.params.id;
    if (meId === creatorId) {
      res.status(400).json({ error: 'You cannot review your own account.' });
      return;
    }
    const me = db.state.users.find((u) => u.id === meId);
    const creator = db.state.users.find((u) => u.id === creatorId);
    if (!me || !creator) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    // Enforce verified job requirement: NO fake reviews/ratings
    const hasCompletedJob =
      (db.state.enquiries || []).some(
        (e) =>
          e.creatorId === creatorId &&
          e.senderId === meId &&
          e.status === 'completed'
      ) ||
      db.state.chats.some((c) => {
        const p = c.participantIds || [];
        return (
          p.includes(meId) &&
          p.includes(creatorId) &&
          c.messages.some((m) => m.bookingQuote?.status === 'Completed')
        );
      });
    if (!hasCompletedJob) {
      res.status(400).json({
        error: 'Complete a verified job enquiry with this provider before leaving a review.',
      });
      return;
    }
    const rating = Math.min(5, Math.max(1, Number(req.body?.rating || 5)));
    const comment = String(req.body?.comment || '').trim().slice(0, 400);
    if (!comment) {
      res.status(400).json({ error: 'Review text is required.' });
      return;
    }
    const review: CreatorReview = {
      id: `rev-${Date.now()}`,
      creatorId,
      reviewerId: me.id,
      reviewerName: me.name,
      reviewerAvatar: me.avatar,
      rating,
      comment,
      createdAt: 'Just now',
    };
    db.state.reviews.unshift(review);
    const prevReviews = creator.reviewsCount || 0;
    const nextCount = prevReviews + 1;
    creator.rating = Number(
      (((creator.rating || 0) * prevReviews + rating) / nextCount).toFixed(1)
    );
    creator.reviewsCount = nextCount;
    saveStore(db);
    broadcastAll('review:added', { review, creator: sanitizeUser(creator) });
    res.json({ review, creator: sanitizeUser(creator) });
  });

  app.post('/api/reports', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    if (isRateLimited(`report:${meId}`, 5, 60_000)) {
      res.status(429).json({ error: 'Too many reports submitted. Try again shortly.' });
      return;
    }
    const me = db.state.users.find((u) => u.id === meId);
    if (!me) {
      res.status(404).json({ error: 'Reporter not found.' });
      return;
    }
    const { targetType, targetId, reason } = req.body as {
      targetType?: 'video' | 'user';
      targetId?: string;
      reason?: string;
    };
    const cleanReason = String(reason || '').trim().slice(0, 200);
    if (!cleanReason || !targetId) {
      res.status(400).json({ error: 'Report target and reason required.' });
      return;
    }

    let report: ReportItem;
    if (targetType === 'video') {
      const vid = db.state.videos.find((v) => v.id === targetId);
      if (!vid) {
        res.status(404).json({ error: 'Video not found.' });
        return;
      }
      const creator = db.state.users.find((u) => u.id === vid.creatorId);
      report = {
        id: `rep-${Date.now()}`,
        targetType: 'video',
        targetId: vid.id,
        targetTitle: vid.title,
        targetUserId: vid.creatorId,
        targetUserName: creator?.name,
        reporterId: me.id,
        reporterName: me.name,
        reason: cleanReason,
        createdAt: 'Just now',
      };
    } else {
      const usr = db.state.users.find((u) => u.id === targetId);
      if (!usr) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      report = {
        id: `rep-${Date.now()}`,
        targetType: 'user',
        targetId: usr.id,
        targetTitle: `${usr.name} (${usr.handle})`,
        targetUserId: usr.id,
        targetUserName: usr.name,
        reporterId: me.id,
        reporterName: me.name,
        reason: cleanReason,
        createdAt: 'Just now',
      };
    }
    db.state.reports.unshift(report);
    saveStore(db);
    res.json({ report });
  });

  // ---------- Business Enquiries (Submit, Reply, Complete Job) ----------
  app.post('/api/enquiries', requireUser, (req: AuthedRequest, res) => {
    const senderId = req.authUser!.sub;
    if (isRateLimited(`enquiry:${senderId}`, 6, 60_000)) {
      res.status(429).json({ error: 'Please wait a moment before sending another enquiry.' });
      return;
    }
    const sender = db.state.users.find((u) => u.id === senderId);
    const creatorId = String(req.body?.creatorId || '');
    const creator = db.state.users.find((u) => u.id === creatorId);
    if (!sender || !creator) {
      res.status(404).json({ error: 'Business provider not found.' });
      return;
    }
    const whatWanted = String(req.body?.whatWanted || '').trim().slice(0, 140);
    const whenNeeded = String(req.body?.whenNeeded || '').trim().slice(0, 80);
    const requirements = String(req.body?.requirements || '').trim().slice(0, 1500);
    if (!whatWanted || !whenNeeded || !requirements) {
      res.status(400).json({ error: 'Fill in what you need, timeline, and requirements.' });
      return;
    }
    const rawAttachments = Array.isArray(req.body?.attachments)
      ? (req.body.attachments as EnquiryAttachment[])
          .filter((a) => a && isSafeMediaUrl(a.url))
          .slice(0, 5)
      : [];

    const enquiry: BusinessEnquiry = {
      id: `enq-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      creatorId,
      senderId,
      senderName: sender.name,
      senderHandle: sender.handle,
      senderAvatar: sender.avatar,
      whatWanted,
      whenNeeded,
      requirements,
      attachments: rawAttachments,
      status: 'pending',
      replies: [],
      createdAt: formatTimeNow(),
    };
    db.state.enquiries = [enquiry, ...(db.state.enquiries || [])];

    const notif: NotificationItem = {
      id: `notif-enq-${Date.now()}`,
      type: 'enquiry',
      title: 'New Business Enquiry',
      body: `${sender.name} sent an enquiry: "${whatWanted}" (${whenNeeded})`,
      time: 'Just now',
      read: false,
      recipientUserId: creatorId,
      targetUserId: senderId,
      targetEnquiryId: enquiry.id,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    sendToUsers([senderId, creatorId], 'enquiry:updated', enquiry);
    sendToUsers([creatorId], 'notification:new', notif);
    res.json({ enquiry });
  });

  app.post('/api/enquiries/:id/reply', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const me = db.state.users.find((u) => u.id === meId);
    const enquiry = (db.state.enquiries || []).find((e) => e.id === req.params.id);
    if (!me || !enquiry) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    if (enquiry.creatorId !== meId && enquiry.senderId !== meId) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 1000);
    if (!text) {
      res.status(400).json({ error: 'Reply message cannot be empty.' });
      return;
    }
    enquiry.replies.push({
      id: `enqr-${Date.now()}`,
      senderId: meId,
      senderName: me.name,
      text,
      createdAt: formatTimeNow(),
    });
    if (enquiry.status === 'pending') {
      enquiry.status = 'replied';
    }
    const otherId = enquiry.creatorId === meId ? enquiry.senderId : enquiry.creatorId;
    const notif: NotificationItem = {
      id: `notif-enqr-${Date.now()}`,
      type: 'enquiry',
      title: 'Enquiry Reply',
      body: `${me.name}: "${text.slice(0, 70)}"`,
      time: 'Just now',
      read: false,
      recipientUserId: otherId,
      targetUserId: meId,
      targetEnquiryId: enquiry.id,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    sendToUsers([enquiry.senderId, enquiry.creatorId], 'enquiry:updated', enquiry);
    sendToUsers([otherId], 'notification:new', notif);
    res.json({ enquiry });
  });

  app.patch('/api/enquiries/:id/status', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const enquiry = (db.state.enquiries || []).find((e) => e.id === req.params.id);
    if (!enquiry) {
      res.status(404).json({ error: 'Enquiry not found.' });
      return;
    }
    if (enquiry.creatorId !== meId && enquiry.senderId !== meId) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const nextStatus = req.body?.status as 'pending' | 'replied' | 'completed';
    if (!['pending', 'replied', 'completed'].includes(nextStatus)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }
    const wasCompleted = enquiry.status === 'completed';
    enquiry.status = nextStatus;

    if (!wasCompleted && nextStatus === 'completed') {
      const creator = db.state.users.find((u) => u.id === enquiry.creatorId);
      if (creator) {
        creator.verifiedJobsCount = (creator.verifiedJobsCount || 0) + 1;
        broadcastAll('user:updated', sanitizeUser(creator));
      }
    }
    saveStore(db);
    sendToUsers([enquiry.senderId, enquiry.creatorId], 'enquiry:updated', enquiry);
    res.json({ enquiry });
  });

  // ---------- Device Public E2E Key Sync (Public JWK Only, Never Private Key) ----------
  app.post('/api/users/e2e-key', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const rawJwk = req.body?.publicJwk as JsonWebKey & { d?: unknown };
    if (
      !rawJwk ||
      typeof rawJwk !== 'object' ||
      rawJwk.kty !== 'EC' ||
      rawJwk.crv !== 'P-256' ||
      typeof rawJwk.x !== 'string' ||
      typeof rawJwk.y !== 'string' ||
      rawJwk.d !== undefined
    ) {
      res.status(400).json({ error: 'Valid public ECDH P-256 JWK required.' });
      return;
    }
    const me = db.state.users.find((u) => u.id === meId);
    if (!me) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    me.e2ePublicKey = {
      kty: 'EC',
      crv: 'P-256',
      x: rawJwk.x,
      y: rawJwk.y,
      ext: true,
    };
    saveStore(db);
    res.json({ ok: true });
  });

  // ---------- Real-Time Chat & Booking Quotes ----------
  app.post('/api/chats/open', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const participantId = String(req.body?.participantId || '');
    const autoHireMessage = Boolean(req.body?.autoHireMessage);
    const isBusinessChat = req.body?.isBusinessChat !== false;
    if (!participantId || participantId === meId) {
      res.status(400).json({ error: 'Valid recipient required.' });
      return;
    }
    const me = db.state.users.find((u) => u.id === meId);
    const other = db.state.users.find((u) => u.id === participantId);
    if (!me || !other) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    let thread = db.state.chats.find((c) => {
      const p = c.participantIds || [c.participantId];
      return p.includes(meId) && p.includes(participantId);
    });

    const hireText = 'Hi, I want to do BUSINESS with you. Are you available?';
    const nowTime = formatTimeNow();
    let sentMsg: ChatMessage | null = null;

    if (!thread) {
      if (autoHireMessage) {
        sentMsg = {
          id: `msg-${Date.now()}`,
          senderId: meId,
          recipientId: participantId,
          text: hireText,
          timestamp: nowTime,
          isHireStarter: true,
          status: 'delivered',
        };
      }
      thread = {
        id: `bchat-${[meId, participantId].sort().join('__')}`,
        participantId,
        participantIds: [meId, participantId],
        lastMessage: autoHireMessage ? hireText : 'End-to-end encrypted chat',
        lastMessageTime: nowTime,
        unreadCount: autoHireMessage ? 1 : 0,
        isBusinessChat,
        messages: sentMsg ? [sentMsg] : [],
      };
      db.state.chats.unshift(thread);
    } else {
      if (isBusinessChat && !thread.isBusinessChat) {
        thread.isBusinessChat = true;
      }
      if (autoHireMessage) {
        sentMsg = {
          id: `msg-${Date.now()}`,
          senderId: meId,
          recipientId: participantId,
          text: hireText,
          timestamp: nowTime,
          isHireStarter: true,
          status: 'delivered',
        };
        thread.lastMessage = hireText;
        thread.lastMessageTime = nowTime;
        thread.messages.push(sentMsg);
      }
    }

    if (sentMsg) {
      const notif: NotificationItem = {
        id: `notif-msg-${Date.now()}`,
        type: 'message',
        title: 'New BUSINESS Inquiry',
        body: `${me.name} sent you a business message`,
        time: 'Just now',
        read: false,
        recipientUserId: participantId,
        targetUserId: meId,
        targetThreadId: thread.id,
        senderName: me.name,
        senderAvatar: me.avatar,
      };
      db.state.notifications.unshift(notif);
      sendToUsers([participantId], 'notification:new', notif);
    }

    saveStore(db);

    sendToUsers([meId], 'chat:thread', { ...thread, participantId });
    sendToUsers([participantId], 'chat:thread', {
      ...thread,
      participantId: meId,
      unreadCount: sentMsg ? 1 : 0,
    });

    res.json({ thread: { ...thread, participantId } });
  });

  app.post('/api/chats/:threadId/read', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const thread = db.state.chats.find((c) => c.id === req.params.threadId);
    if (!thread) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }
    const participants = thread.participantIds || [thread.participantId];
    if (!participants.includes(meId)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const updatedIds: string[] = [];
    for (const msg of thread.messages) {
      if (msg.senderId !== meId && msg.status !== 'read') {
        msg.status = 'read';
        updatedIds.push(msg.id);
      }
    }
    thread.unreadCount = 0;
    if (updatedIds.length > 0) {
      saveStore(db);
      const otherId = participants.find((id) => id !== meId) || thread.participantId;
      sendToUsers([otherId], 'chat:status', {
        threadId: thread.id,
        messageIds: updatedIds,
        status: 'read',
      });
    }
    res.json({ ok: true, messageIds: updatedIds });
  });

  app.post('/api/chats/:threadId/message', requireUser, (req: AuthedRequest, res) => {
    const meId = req.authUser!.sub;
    const thread = db.state.chats.find((c) => c.id === req.params.threadId);
    if (!thread) {
      res.status(404).json({ error: 'Chat thread not found.' });
      return;
    }
    const participants = thread.participantIds || [thread.participantId];
    if (!participants.includes(meId)) {
      res.status(403).json({ error: 'Access denied to this conversation.' });
      return;
    }

    const me = db.state.users.find((u) => u.id === meId);
    const otherId = participants.find((id) => id !== meId) || thread.participantId;
    const other = db.state.users.find((u) => u.id === otherId);
    if (other?.blockedUserIds?.includes(meId) || me?.blockedUserIds?.includes(otherId)) {
      res.status(403).json({ error: 'You cannot send messages to this user.' });
      return;
    }
    const rawEnvelope = req.body?.encryptedEnvelope as
      | (EncryptedChatEnvelope & { senderPublicKey?: JsonWebKey & { d?: unknown } })
      | undefined;
    const hasValidEnvelope = Boolean(
      req.body?.isEncrypted &&
        rawEnvelope &&
        typeof rawEnvelope.ciphertext === 'string' &&
        rawEnvelope.ciphertext.length > 0 &&
        rawEnvelope.ciphertext.length <= 2_500_000 &&
        typeof rawEnvelope.iv === 'string' &&
        rawEnvelope.iv.length > 0 &&
        rawEnvelope.iv.length <= 64 &&
        rawEnvelope.senderPublicKey &&
        rawEnvelope.senderPublicKey.kty === 'EC' &&
        rawEnvelope.senderPublicKey.d === undefined
    );
    const isEncrypted = hasValidEnvelope;
    if (req.body?.isEncrypted && !hasValidEnvelope) {
      res.status(400).json({ error: 'Invalid encrypted message envelope.' });
      return;
    }
    const hasAttachment = Boolean(
      req.body?.hasAttachment ||
        (Array.isArray(rawEnvelope?.encryptedAttachments) &&
          rawEnvelope!.encryptedAttachments!.length > 0)
    );
    const text = isEncrypted ? '' : String(req.body?.text || '').trim().slice(0, 2000);
    const rawAttachments =
      !isEncrypted && Array.isArray(req.body?.attachments)
        ? (req.body.attachments as ChatAttachment[]).filter((a) =>
            isSafeMediaUrl(a?.url)
          )
        : [];
    const rawQuote = req.body?.bookingQuote as Partial<BookingQuote> | undefined;

    let bookingQuote: BookingQuote | undefined;
    if (!isEncrypted && rawQuote && rawQuote.title) {
      bookingQuote = {
        id: `quote-${Date.now()}`,
        title: String(rawQuote.title).trim().slice(0, 120),
        amountUgx: Math.max(0, Number(rawQuote.amountUgx || 0)),
        amountLocal: Math.max(0, Number(rawQuote.amountLocal || 0)),
        currency: String(rawQuote.currency || 'UGX').slice(0, 10),
        eventDate: String(rawQuote.eventDate || '').trim().slice(0, 40),
        location: String(rawQuote.location || '').trim().slice(0, 120),
        deliverables: String(rawQuote.deliverables || '').trim().slice(0, 400),
        status: 'Pending',
      };
    }

    if (!isEncrypted && !text && rawAttachments.length === 0 && !bookingQuote) {
      res.status(400).json({ error: 'Message content is empty.' });
      return;
    }

    const nowTime = formatTimeNow();
    const customMsgId =
      typeof req.body?.messageId === 'string' && req.body.messageId.trim()
        ? req.body.messageId.trim().slice(0, 80)
        : `msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;

    const newMsg: ChatMessage = {
      id: customMsgId,
      senderId: meId,
      recipientId: otherId,
      text,
      attachments: rawAttachments.length > 0 ? rawAttachments : undefined,
      bookingQuote,
      timestamp: nowTime,
      isEncrypted,
      encryptedEnvelope:
        isEncrypted && rawEnvelope
          ? {
              ciphertext: String(rawEnvelope.ciphertext),
              iv: String(rawEnvelope.iv),
              senderPublicKey: rawEnvelope.senderPublicKey,
              recipientPublicKey: rawEnvelope.recipientPublicKey || null,
              keyMode: rawEnvelope.keyMode === 'sender-only' ? 'sender-only' : 'ecdh',
              encryptedAttachments: Array.isArray(rawEnvelope.encryptedAttachments)
                ? rawEnvelope.encryptedAttachments
                : [],
            }
          : undefined,
      status: 'delivered',
    };

    const previewLabel = isEncrypted
      ? hasAttachment
        ? 'Encrypted photo'
        : 'Encrypted message'
      : bookingQuote
      ? `BUSINESS Quote: ${bookingQuote.title} (${bookingQuote.amountLocal.toLocaleString()} ${bookingQuote.currency})`
      : text || `${rawAttachments.length} media attachment(s)`;

    thread.lastMessage = previewLabel;
    thread.lastMessageTime = nowTime;
    if (!thread.messages.some((m) => m.id === newMsg.id)) {
      thread.messages.push(newMsg);
    }

    const notif: NotificationItem = {
      id: `notif-msg-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      type: 'message',
      title: bookingQuote
        ? 'New BUSINESS Quote'
        : thread.isBusinessChat
        ? 'New Business Message'
        : 'New Message',
      body: isEncrypted
        ? hasAttachment
          ? `${me?.name || 'SPARK User'} sent you a photo`
          : `${me?.name || 'SPARK User'} sent you an encrypted message`
        : `${me?.name || 'SPARK User'}: ${previewLabel.slice(0, 80)}`,
      time: 'Just now',
      read: false,
      recipientUserId: otherId,
      targetUserId: meId,
      targetThreadId: thread.id,
      senderName: me?.name,
      senderAvatar: me?.avatar,
    };
    db.state.notifications.unshift(notif);

    saveStore(db);

    sendToUsers([meId], 'chat:message', {
      threadId: thread.id,
      participantId: otherId,
      message: newMsg,
      lastMessage: previewLabel,
      lastMessageTime: nowTime,
      unreadIncrement: 0,
    });
    sendToUsers([otherId], 'chat:message', {
      threadId: thread.id,
      participantId: meId,
      message: newMsg,
      lastMessage: previewLabel,
      lastMessageTime: nowTime,
      unreadIncrement: 1,
    });
    sendToUsers([otherId], 'notification:new', notif);

    res.json({ message: newMsg });
  });

  app.patch(
    '/api/chats/:threadId/quotes/:quoteId',
    requireUser,
    (req: AuthedRequest, res) => {
      const meId = req.authUser!.sub;
      const thread = db.state.chats.find((c) => c.id === req.params.threadId);
      if (!thread) {
        res.status(404).json({ error: 'Thread not found.' });
        return;
      }
      const participants = thread.participantIds || [thread.participantId];
      if (!participants.includes(meId)) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }
      const status = req.body?.status as BookingQuoteStatus;
      if (!['Pending', 'Accepted', 'Declined', 'Completed'].includes(status)) {
        res.status(400).json({ error: 'Invalid booking status.' });
        return;
      }
      const targetMsg = thread.messages.find(
        (m) => m.bookingQuote?.id === req.params.quoteId
      );
      if (!targetMsg || !targetMsg.bookingQuote) {
        res.status(404).json({ error: 'Quote not found.' });
        return;
      }

      targetMsg.bookingQuote.status = status;
      const otherId = participants.find((id) => id !== meId) || thread.participantId;
      const me = db.state.users.find((u) => u.id === meId);
      const notif: NotificationItem = {
        id: `notif-quote-${Date.now()}`,
        type: 'message',
        title: `Quote ${status}`,
        body: `${me?.name || 'Partner'} marked "${targetMsg.bookingQuote.title}" as ${status}.`,
        time: 'Just now',
        read: false,
        targetUserId: otherId,
      };
      db.state.notifications.unshift(notif);
      saveStore(db);

      sendToUsers(participants, 'chat:quote-updated', {
        threadId: thread.id,
        quoteId: targetMsg.bookingQuote.id,
        status,
      });
      sendToUsers([otherId], 'notification:new', notif);
      res.json({ quote: targetMsg.bookingQuote });
    }
  );

  // ---------- Real-Time Live Streams ----------
  app.post('/api/live', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const creator = db.state.users.find((u) => u.id === userId);
    if (!creator) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const title = String(req.body?.title || 'Live on SPARK').trim().slice(0, 100);
    const category = (req.body?.category || 'Chat') as LiveCategory;
    const rawVideoUrl = typeof req.body?.videoUrl === 'string' ? req.body.videoUrl.trim() : '';
    const videoUrl =
      rawVideoUrl &&
      (/^https?:\/\//i.test(rawVideoUrl) ||
        rawVideoUrl.startsWith('/uploads/') ||
        rawVideoUrl.startsWith('data:video/'))
        ? rawVideoUrl
        : undefined;
    const rawCoverImage =
      typeof req.body?.coverImage === 'string' ? req.body.coverImage.trim() : '';
    const coverImage =
      rawCoverImage &&
      (/^https?:\/\//i.test(rawCoverImage) ||
        rawCoverImage.startsWith('/uploads/') ||
        rawCoverImage.startsWith('data:image/'))
        ? rawCoverImage
        : creator.avatar;

    const newLive: LiveStream = {
      id: `live-${Date.now()}`,
      creatorId: userId,
      creatorName: creator.name,
      creatorAvatar: creator.avatar,
      title,
      category,
      coverImage,
      videoUrl,
      isLive: true,
      viewersCount: 1,
      peakViewers: 1,
      heartsCount: 0,
      diamondsEarned: 0,
      sparkEarned: 0,
      giftsCount: 0,
      startedAt: Date.now(),
      comments: [],
      pinnedComment: null,
      guests: [],
    };
    db.state.liveStreams.unshift(newLive);

    const notif: NotificationItem = {
      id: `notif-live-${Date.now()}`,
      type: 'live',
      title: videoUrl ? 'Live Video Started' : 'Live Started',
      body: `${creator.name} ${videoUrl ? 'posted a video on Live' : 'started a live stream'}: "${title}"`,
      time: 'Just now',
      read: false,
      targetLiveId: newLive.id,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    broadcastAll('live:started', newLive);
    broadcastAll('notification:new', notif);
    res.json({ live: newLive });
  });

  app.post('/api/live/:id/video', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    if (live.creatorId !== userId) {
      res.status(403).json({ error: 'Only the host can update the live video.' });
      return;
    }
    const rawVideoUrl = typeof req.body?.videoUrl === 'string' ? req.body.videoUrl.trim() : '';
    const videoUrl =
      rawVideoUrl &&
      (/^https?:\/\//i.test(rawVideoUrl) ||
        rawVideoUrl.startsWith('/uploads/') ||
        rawVideoUrl.startsWith('data:video/'))
        ? rawVideoUrl
        : undefined;
    live.videoUrl = videoUrl;
    if (typeof req.body?.coverImage === 'string' && req.body.coverImage.trim()) {
      live.coverImage = req.body.coverImage.trim();
    }
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  app.post('/api/live/:id/end', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    if (live.creatorId !== userId) {
      res.status(403).json({ error: 'Only the host can end this live stream.' });
      return;
    }
    live.isLive = false;
    live.guests = [];
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  app.post('/api/live/:id/heart', requireUser, (req, res) => {
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    live.heartsCount += 1;
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ heartsCount: live.heartsCount });
  });

  app.post('/api/live/:id/comment', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const user = db.state.users.find((u) => u.id === userId);
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!user || !live) {
      res.status(404).json({ error: 'Live stream or user not found.' });
      return;
    }
    const text = String(req.body?.text || '').trim().slice(0, 300);
    if (!text) {
      res.status(400).json({ error: 'Comment text required.' });
      return;
    }
    const clientCommentId =
      typeof req.body?.id === 'string' && req.body.id.trim()
        ? req.body.id.trim().slice(0, 80)
        : `lc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
    if (!live.comments.some((c) => c.id === clientCommentId)) {
      const role =
        live.creatorId === user.id
          ? 'host'
          : (live.guests || []).some((g) => g.userId === user.id)
          ? 'guest'
          : 'viewer';
      live.comments.push({
        id: clientCommentId,
        userId: user.id,
        userName: user.name,
        userAvatar: user.avatar,
        role,
        text,
      });
    }
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  app.post('/api/live/:id/pin', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    if (live.creatorId !== userId) {
      res.status(403).json({ error: 'Only host can pin comments.' });
      return;
    }
    const commentId = req.body?.commentId ? String(req.body.commentId) : null;
    if (!commentId) {
      live.pinnedComment = null;
    } else {
      const found = live.comments.find((c) => c.id === commentId) || null;
      live.pinnedComment =
        live.pinnedComment?.id === commentId ? null : found;
    }
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  app.post('/api/live/:id/cohost/invite', requireUser, (req, res) => {
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    const guests = live.guests || [];
    if (guests.length >= MAX_COHOST_GUESTS) {
      res.status(400).json({ error: 'Room is Full - 15/15' });
      return;
    }
    const guestUserId = String(req.body?.userId || '');
    const guestName = String(req.body?.name || 'Guest').slice(0, 50);
    const guestAvatar = isSafeMediaUrl(req.body?.avatar)
      ? req.body.avatar
      : '';

    if (
      !guestUserId ||
      guestUserId === live.creatorId ||
      guests.some((g) => g.userId === guestUserId)
    ) {
      res.status(400).json({ error: 'Guest already on stage or invalid.' });
      return;
    }
    const newGuest: LiveGuest = {
      id: `guest-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      userId: guestUserId,
      name: guestName,
      avatar: guestAvatar,
      mode: req.body?.mode === 'voice' ? 'voice' : 'video',
      status:
        req.body?.status === 'invited' || req.body?.status === 'requested'
          ? req.body.status
          : 'joined',
      isMuted: false,
      isSpeaking: true,
      joinedAt: Date.now(),
    };
    live.guests = [...guests, newGuest];
    live.comments.push({
      id: `lc-join-${Date.now()}`,
      userName: guestName,
      text: 'joined as Co-Host',
    });
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  app.post('/api/live/:id/cohost/mute', requireUser, (req, res) => {
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    const guestId = String(req.body?.guestId || '');
    live.guests = (live.guests || []).map((g) =>
      g.id === guestId
        ? {
            ...g,
            isMuted: !g.isMuted,
            isSpeaking: !g.isMuted ? false : g.isSpeaking,
          }
        : g
    );
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  app.post('/api/live/:id/cohost/remove', requireUser, (req, res) => {
    const live = db.state.liveStreams.find((l) => l.id === req.params.id);
    if (!live) {
      res.status(404).json({ error: 'Live stream not found.' });
      return;
    }
    const guestId = String(req.body?.guestId || '');
    live.guests = (live.guests || []).filter(
      (g) => g.id !== guestId && g.userId !== guestId
    );
    saveStore(db);
    broadcastAll('live:update', live);
    res.json({ live });
  });

  // ---------- Flutterwave Real-Money Payment Flow (Coins, Live Gifts, Boosts) ----------
  interface PendingPaymentIntent {
    txRef: string;
    payerId: string;
    purpose: 'coins' | 'gift' | 'boost';
    targetId?: string;
    targetLabel?: string;
    packageId?: string;
    giftId?: GiftId;
    boostType?: 'video' | 'business' | 'sponsored';
    method: string;
    country: CountryCode;
    currency: string;
    amountLocal: number;
    ugxAmount: number;
    feeUgx: number;
    netUgx: number;
    accountRef: string;
    createdAt: number;
  }
  const pendingPaymentIntents = new Map<string, PendingPaymentIntent>();

  app.post('/api/payments/flutterwave/initiate', requireUser, (req: AuthedRequest, res) => {
    const payerId = req.authUser!.sub;
    const payer = db.state.users.find((u) => u.id === payerId);
    if (!payer) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const purpose = req.body?.purpose as 'coins' | 'gift' | 'boost';
    const country = (req.body?.country || payer.country || 'Uganda') as CountryCode;
    const method = String(req.body?.method || '').trim();
    const phoneOrCard = String(req.body?.phoneOrCard || '').trim();
    const pin = String(req.body?.pin || '').trim();

    if (!['coins', 'gift', 'boost'].includes(purpose) || !method) {
      res.status(400).json({ error: 'Select payment purpose and method.' });
      return;
    }

    const lowerMethod = method.toLowerCase();
    const isCard = lowerMethod.includes('card');
    const isBank = lowerMethod.includes('bank');

    if (!phoneOrCard || phoneOrCard.length < 6) {
      res.status(400).json({
        error: isCard
          ? 'Enter your card number in the blank space.'
          : isBank
          ? 'Enter your bank account number.'
          : 'Enter your Mobile Money phone number.',
      });
      return;
    }

    // MoMo / M-Pesa / OPay PIN format check (PIN is NEVER saved)
    if (!isCard && !isBank) {
      if (!pin) {
        res.status(400).json({ error: 'Enter your MoMo PIN in the blank space.' });
        return;
      }
      if (!/^\d{4,6}$/.test(pin)) {
        res.status(400).json({ error: 'Enter a valid 4 to 6-digit PIN.' });
        return;
      }
    }

    const cfg = COUNTRY_CONFIGS[country] || COUNTRY_CONFIGS.Uganda;
    let ugxAmount = 0;
    let targetLabel = '';
    const targetId = req.body?.targetId ? String(req.body.targetId) : undefined;
    const packageId = req.body?.packageId ? String(req.body.packageId) : undefined;
    const giftId = req.body?.giftId as GiftId | undefined;
    const boostType = (req.body?.boostType || 'video') as 'video' | 'business' | 'sponsored';

    if (purpose === 'coins') {
      const pkg = COIN_PACKAGES.find((p) => p.id === packageId);
      if (!pkg) {
        res.status(400).json({ error: 'Select a valid Coin package.' });
        return;
      }
      ugxAmount = pkg.ugx;
      targetLabel = `${pkg.coins.toLocaleString()} SPARK Coins`;
    } else if (purpose === 'gift') {
      const live = db.state.liveStreams.find((l) => l.id === targetId);
      const gift = GIFTS.find((g) => g.id === giftId);
      if (!live || !gift) {
        res.status(400).json({ error: 'Valid live stream and gift required.' });
        return;
      }
      ugxAmount = gift.coins * UGX_PER_COIN;
      targetLabel = `${gift.emoji} ${gift.name} Live Gift`;
    } else if (purpose === 'boost') {
      const pkg = BOOST_PACKAGES.find((p) => p.id === packageId);
      if (!pkg) {
        res.status(400).json({ error: 'Select a valid Boost duration.' });
        return;
      }
      ugxAmount = pkg.ugx;
      targetLabel = `${pkg.label} (${boostType})`;
    }

    const amountLocal = convertUgxAmount(ugxAmount, country);
    const feeUgx = Math.round(ugxAmount * 0.03); // Flutterwave ~3% gateway fee
    const netUgx = Math.max(0, ugxAmount - feeUgx);
    const txRef = `SPK-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    pendingPaymentIntents.set(txRef, {
      txRef,
      payerId,
      purpose,
      targetId,
      targetLabel,
      packageId,
      giftId,
      boostType,
      method,
      country,
      currency: cfg.currency,
      amountLocal,
      ugxAmount,
      feeUgx,
      netUgx,
      accountRef: isCard
        ? `Card •••• ${phoneOrCard.slice(-4)}`
        : phoneOrCard,
      createdAt: Date.now(),
    });

    res.json({
      requiresConfirm: true,
      txRef,
      summary: {
        purpose,
        targetLabel,
        method,
        country,
        currency: cfg.currency,
        amountLocal,
        ugxAmount,
        feeUgx,
        netUgx,
      },
    });
  });

  app.post('/api/payments/flutterwave/confirm', requireUser, async (req: AuthedRequest, res) => {
    const payerId = req.authUser!.sub;
    const txRef = String(req.body?.txRef || '').trim();
    const outcome = (req.body?.outcome || 'confirm') as 'confirm' | 'cancel' | 'fail';

    const intent = pendingPaymentIntents.get(txRef);
    if (!intent || intent.payerId !== payerId) {
      res.status(404).json({ error: 'Payment session expired or not found.' });
      return;
    }
    pendingPaymentIntents.delete(txRef);

    const payer = db.state.users.find((u) => u.id === payerId);
    if (!payer) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (outcome === 'cancel' || outcome === 'fail') {
      const receipt: PaymentReceipt = {
        id: `rcpt-${Date.now()}`,
        txRef,
        payerId: payer.id,
        payerName: payer.name,
        purpose: intent.purpose,
        targetId: intent.targetId,
        targetLabel: intent.targetLabel,
        method: intent.method,
        country: intent.country,
        currency: intent.currency,
        amountLocal: intent.amountLocal,
        ugxAmount: intent.ugxAmount,
        feeUgx: 0,
        netUgx: 0,
        status: outcome === 'cancel' ? 'cancelled' : 'failed',
        provider: 'flutterwave',
        createdAt: new Date().toISOString(),
      };
      db.state.paymentReceipts = [receipt, ...(db.state.paymentReceipts || [])];
      saveStore(db);
      res.json({
        ok: false,
        status: receipt.status,
        receipt,
        message:
          outcome === 'cancel'
            ? 'Payment cancelled. No money was charged.'
            : 'Payment failed. Please try again.',
      });
      return;
    }

    const providerResult = await processProviderPayment({
      method: intent.method,
      amountUgx: intent.ugxAmount,
      phoneOrRef: intent.accountRef,
      purpose: intent.purpose,
    });

    let recipientUser: User | undefined;
    let updatedLive: LiveStream | undefined;
    let updatedVideo: VideoPost | undefined;

    if (intent.purpose === 'coins') {
      const pkg = COIN_PACKAGES.find((p) => p.id === intent.packageId);
      if (pkg) {
        payer.coins += pkg.coins;
        db.state.coinPurchases.unshift({
          id: `cp-${Date.now()}`,
          userId: payer.id,
          coins: pkg.coins,
          ugx: pkg.ugx,
          method: intent.method,
          accountRef: intent.accountRef,
          createdAt: 'Just now',
        });
      }
    } else if (intent.purpose === 'gift') {
      const live = db.state.liveStreams.find((l) => l.id === intent.targetId);
      const gift = GIFTS.find((g) => g.id === intent.giftId);
      if (live && gift) {
        recipientUser = db.state.users.find((u) => u.id === live.creatorId);
        const creatorShareCoins = Math.round((gift.coins / 2) * 100) / 100;
        const sparkShareCoins = Math.round((gift.coins - creatorShareCoins) * 100) / 100;
        const creatorRealUgx = Math.floor(intent.netUgx / 2);

        if (recipientUser) {
          recipientUser.diamonds += creatorShareCoins;
          recipientUser.realEarningsUgx = (recipientUser.realEarningsUgx || 0) + creatorRealUgx;
          recipientUser.totalGiftsReceived += 1;
        }
        live.diamondsEarned += creatorShareCoins;
        live.sparkEarned += sparkShareCoins;
        live.giftsCount += 1;
        live.comments.push({
          id: `lc-gift-${Date.now()}`,
          userName: payer.name,
          text: `Sent ${gift.name} ${gift.emoji} via ${intent.method}`,
          isGift: true,
        });
        updatedLive = live;

        db.state.giftTransactions.unshift({
          id: `gt-${Date.now()}`,
          liveId: live.id,
          liveTitle: live.title,
          senderId: payer.id,
          senderName: payer.name,
          creatorId: live.creatorId,
          creatorName: recipientUser?.name || 'Creator',
          giftId: gift.id,
          giftName: gift.name,
          giftEmoji: gift.emoji,
          totalCoins: gift.coins,
          creatorDiamonds: creatorShareCoins,
          sparkCoins: sparkShareCoins,
          ugxTotal: intent.ugxAmount,
          ugxCreator: creatorRealUgx,
          ugxSpark: intent.netUgx - creatorRealUgx,
          createdAt: 'Just now',
        });

        const giftNotif: NotificationItem = {
          id: `notif-gift-${Date.now()}`,
          type: 'gift',
          title: 'Real Money Live Gift Received!',
          body: `${payer.name} sent ${gift.emoji} ${gift.name} (+${creatorRealUgx.toLocaleString()} UGX real balance) in "${live.title}".`,
          time: 'Just now',
          read: false,
          recipientUserId: live.creatorId,
          targetUserId: payer.id,
          targetLiveId: live.id,
        };
        db.state.notifications.unshift(giftNotif);
        sendToUsers([live.creatorId], 'notification:new', giftNotif);
      }
    } else if (intent.purpose === 'boost') {
      const pkg = BOOST_PACKAGES.find((p) => p.id === intent.packageId);
      const vid = intent.targetId
        ? db.state.videos.find((v) => v.id === intent.targetId)
        : undefined;
      if (pkg && vid) {
        vid.isBoosted = true;
        vid.boostDays = pkg.days;
        vid.boostType = intent.boostType;
        vid.boostPaymentRef = txRef;
        db.state.videos = [vid, ...db.state.videos.filter((v) => v.id !== vid.id)];
        updatedVideo = vid;
      }
      const boostNotif: NotificationItem = {
        id: `notif-boost-${Date.now()}`,
        type: 'payment',
        title: 'Boost Active!',
        body: `${intent.targetLabel} paid via ${intent.method} (${intent.amountLocal.toLocaleString()} ${intent.currency}). Ref: ${txRef}`,
        time: 'Just now',
        read: false,
        recipientUserId: payer.id,
        targetUserId: payer.id,
      };
      db.state.notifications.unshift(boostNotif);
      sendToUsers([payer.id], 'notification:new', boostNotif);
    }

    const receipt: PaymentReceipt = {
      id: `rcpt-${Date.now()}`,
      txRef: `${txRef} (${providerResult.providerMode})`,
      payerId: payer.id,
      payerName: payer.name,
      recipientId: recipientUser?.id,
      recipientName: recipientUser?.name,
      purpose: intent.purpose,
      targetId: intent.targetId,
      targetLabel: intent.targetLabel,
      method: intent.method,
      country: intent.country,
      currency: intent.currency,
      amountLocal: intent.amountLocal,
      ugxAmount: intent.ugxAmount,
      feeUgx: intent.feeUgx,
      netUgx: intent.netUgx,
      status: 'successful',
      provider: 'flutterwave',
      createdAt: new Date().toISOString(),
    };
    db.state.paymentReceipts = [receipt, ...(db.state.paymentReceipts || [])];
    saveStore(db);

    broadcastAll('user:updated', sanitizeUser(payer));
    if (recipientUser && recipientUser.id !== payer.id) {
      broadcastAll('user:updated', sanitizeUser(recipientUser));
    }
    if (updatedLive) broadcastAll('live:update', updatedLive);
    if (updatedVideo) broadcastAll('video:updated', updatedVideo);

    res.json({
      ok: true,
      status: 'successful',
      receipt,
      user: sanitizeUser(payer),
      live: updatedLive,
      video: updatedVideo,
      providerMode: providerResult.providerMode,
    });
  });

  app.post('/api/payments/coins', requireUser, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const user = db.state.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const packageId = String(req.body?.packageId || '');
    const method = String(req.body?.method || 'Mobile Money').slice(0, 60);
    const accountRef = String(req.body?.accountRef || '').trim().slice(0, 60);

    const pkg = COIN_PACKAGES.find((p) => p.id === packageId);
    if (!pkg || !accountRef) {
      res.status(400).json({ error: 'Valid coin package and account reference required.' });
      return;
    }

    const paymentResult = await processProviderPayment({
      method,
      amountUgx: pkg.ugx,
      phoneOrRef: accountRef,
      purpose: 'coins',
    });

    user.coins += pkg.coins;
    const purchase = {
      id: `cp-${Date.now()}`,
      userId: user.id,
      coins: pkg.coins,
      ugx: pkg.ugx,
      method: `${method} (${paymentResult.providerMode})`,
      accountRef,
      createdAt: 'Just now',
    };
    db.state.coinPurchases.unshift(purchase);

    const notif: NotificationItem = {
      id: `notif-pay-${Date.now()}`,
      type: 'payment',
      title: 'Payment Received',
      body: `${method} payment confirmed (+${pkg.coins.toLocaleString()} Coins added). Ref: ${paymentResult.externalRef}`,
      time: 'Just now',
      read: false,
      recipientUserId: user.id,
      targetUserId: user.id,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    broadcastAll('user:updated', sanitizeUser(user));
    sendToUsers([user.id], 'notification:new', notif);
    res.json({
      user: sanitizeUser(user),
      purchase,
      providerMode: paymentResult.providerMode,
    });
  });

  app.post('/api/payments/boost', requireUser, async (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const user = db.state.users.find((u) => u.id === userId);
    const { videoId, packageId, method, accountRef } = req.body as {
      videoId?: string;
      packageId?: string;
      method?: string;
      accountRef?: string;
    };
    const video = db.state.videos.find((v) => v.id === videoId);
    const pkg = BOOST_PACKAGES.find((p) => p.id === packageId);
    if (!user || !video || !pkg) {
      res.status(400).json({ error: 'Valid video and boost package required.' });
      return;
    }
    if (video.creatorId !== userId) {
      res.status(403).json({ error: 'You can only boost your own videos.' });
      return;
    }

    const paymentResult = await processProviderPayment({
      method: String(method || 'Mobile Money'),
      amountUgx: pkg.ugx,
      phoneOrRef: String(accountRef || user.phone),
      purpose: 'boost',
    });

    video.isBoosted = true;
    video.boostDays = pkg.days;
    db.state.videos = [
      video,
      ...db.state.videos.filter((v) => v.id !== video.id),
    ];

    const notif: NotificationItem = {
      id: `notif-boost-${Date.now()}`,
      type: 'payment',
      title: 'Boost Activated',
      body: `Boost Active (${pkg.label}) via ${method} (${paymentResult.externalRef}). Your video is promoted to For You!`,
      time: 'Just now',
      read: false,
      recipientUserId: user.id,
      targetUserId: user.id,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    broadcastAll('video:updated', video);
    sendToUsers([user.id], 'notification:new', notif);
    res.json({ video, providerMode: paymentResult.providerMode });
  });

  app.post('/api/payments/gift', requireUser, (req: AuthedRequest, res) => {
    const senderId = req.authUser!.sub;
    const sender = db.state.users.find((u) => u.id === senderId);
    const live = db.state.liveStreams.find((l) => l.id === req.body?.liveId);
    const gift = GIFTS.find((g) => g.id === (req.body?.giftId as GiftId));
    if (!sender || !live || !gift) {
      res.status(400).json({ error: 'Valid live stream and gift required.' });
      return;
    }
    if (sender.coins < gift.coins) {
      res.status(400).json({ error: 'Not enough Coins. Please buy Coins first.' });
      return;
    }

    const creator = db.state.users.find((u) => u.id === live.creatorId);
    const creatorShare = Math.round((gift.coins / 2) * 100) / 100;
    const sparkShare = Math.round((gift.coins - creatorShare) * 100) / 100;

    sender.coins -= gift.coins;
    if (creator) {
      creator.diamonds += creatorShare;
      creator.realEarningsUgx = (creator.realEarningsUgx || 0) + creatorShare * UGX_PER_COIN;
      creator.totalGiftsReceived += 1;
    }

    live.diamondsEarned += creatorShare;
    live.sparkEarned += sparkShare;
    live.giftsCount += 1;
    live.comments.push({
      id: `lc-gift-${Date.now()}`,
      userName: sender.name,
      text: `Sent ${gift.name} ${gift.emoji} (${gift.coins} Coins · +${creatorShare} Creator / +${sparkShare} SPARK)`,
      isGift: true,
    });

    const tx = {
      id: `gt-${Date.now()}`,
      liveId: live.id,
      liveTitle: live.title,
      senderId: sender.id,
      senderName: sender.name,
      creatorId: live.creatorId,
      creatorName: creator?.name || 'Creator',
      giftId: gift.id,
      giftName: gift.name,
      giftEmoji: gift.emoji,
      totalCoins: gift.coins,
      creatorDiamonds: creatorShare,
      sparkCoins: sparkShare,
      ugxTotal: gift.coins * UGX_PER_COIN,
      ugxCreator: creatorShare * UGX_PER_COIN,
      ugxSpark: sparkShare * UGX_PER_COIN,
      createdAt: 'Just now',
    };
    db.state.giftTransactions.unshift(tx);

    const notif: NotificationItem = {
      id: `notif-gift-${Date.now()}`,
      type: 'gift',
      title: 'New Gift Received',
      body: `${gift.emoji} ${gift.name} (${gift.coins} Coins) in "${live.title}". Creator +${creatorShare} Diamonds`,
      time: 'Just now',
      read: false,
      recipientUserId: live.creatorId,
      targetLiveId: live.id,
      targetUserId: live.creatorId,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    broadcastAll('user:updated', sanitizeUser(sender));
    if (creator && creator.id !== sender.id) {
      broadcastAll('user:updated', sanitizeUser(creator));
    }
    broadcastAll('live:update', live);
    sendToUsers([live.creatorId], 'notification:new', notif);
    res.json({
      live,
      transaction: tx,
      senderCoins: sender.coins,
      creatorDiamonds: creator?.diamonds ?? 0,
    });
  });

  app.post('/api/payments/cashout', requireUser, (req: AuthedRequest, res) => {
    const userId = req.authUser!.sub;
    const user = db.state.users.find((u) => u.id === userId);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const ugx = Math.round(Number(req.body?.ugx || 0));
    const amountLocal = Number(req.body?.amountLocal || 0);
    const currency = String(req.body?.currency || 'UGX').slice(0, 10);
    const method = String(req.body?.method || 'MTN MoMo').slice(0, 50);
    const accountNumber = String(req.body?.accountNumber || '').trim().slice(0, 60);

    const earningsUgx = Math.max(user.realEarningsUgx || 0, user.diamonds * UGX_PER_COIN);
    const reservedUgx = db.state.cashOuts
      .filter((c) => c.userId === user.id && c.status !== 'Rejected')
      .reduce((sum, c) => sum + c.ugx, 0);
    const availableUgx = Math.max(0, earningsUgx - reservedUgx);

    if (ugx < 5000 || ugx > availableUgx || accountNumber.length < 5) {
      res.status(400).json({
        error:
          'Cash out must be at least 5,000 UGX equivalent, not exceed available balance, and include a valid account.',
      });
      return;
    }

    const now = new Date();
    const formattedDate =
      now.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }) +
      ' · ' +
      formatTimeNow();

    const record: CashOutRecord = {
      id: `co-${Date.now()}`,
      userId: user.id,
      ugx,
      amountLocal,
      currency,
      method,
      accountNumber,
      status: 'Pending',
      date: formattedDate,
    };
    db.state.cashOuts.unshift(record);

    const notif: NotificationItem = {
      id: `notif-cashout-${Date.now()}`,
      type: 'payment',
      title: 'Cash Out Requested',
      body: `Request for ${amountLocal.toLocaleString()} ${currency} via ${method} (${accountNumber}) is pending Admin approval.`,
      time: 'Just now',
      read: false,
      recipientUserId: user.id,
      targetUserId: user.id,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    sendToUsers([user.id], 'cashout:updated', record);
    sendToUsers([user.id], 'notification:new', notif);
    res.json({ record });
  });

  // ---------- Admin Moderation & Payout Routes ----------
  app.post('/api/admin/users/:id/ban', requireAdmin, (req, res) => {
    const usr = db.state.users.find((u) => u.id === req.params.id);
    if (!usr) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    usr.isBanned = !usr.isBanned;
    saveStore(db);
    broadcastAll('user:updated', sanitizeUser(usr));
    res.json({ user: sanitizeUser(usr) });
  });

  app.delete('/api/admin/users/:id', requireAdmin, (req, res) => {
    const userId = req.params.id;
    db.state.users = db.state.users.filter((u) => u.id !== userId);
    db.state.videos = db.state.videos.filter((v) => v.creatorId !== userId);
    db.state.stories = db.state.stories.filter((s) => s.creatorId !== userId);
    db.state.reports = db.state.reports.filter(
      (r) => r.targetId !== userId && r.targetUserId !== userId
    );
    delete db.userPasswordHashes[userId];
    saveStore(db);
    broadcastAll('admin:sync', {});
    res.json({ ok: true });
  });

  app.post('/api/admin/videos/:id/hide', requireAdmin, (req, res) => {
    const vid = db.state.videos.find((v) => v.id === req.params.id);
    if (!vid) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    vid.isHidden = !vid.isHidden;
    saveStore(db);
    broadcastAll('video:updated', vid);
    res.json({ video: vid });
  });

  app.delete('/api/admin/videos/:id', requireAdmin, (req, res) => {
    const videoId = req.params.id;
    db.state.videos = db.state.videos.filter((v) => v.id !== videoId);
    db.state.users.forEach((u) => {
      u.savedVideoIds = u.savedVideoIds.filter((id) => id !== videoId);
    });
    db.state.reports = db.state.reports.filter((r) => r.targetId !== videoId);
    saveStore(db);
    broadcastAll('video:deleted', { videoId });
    res.json({ ok: true });
  });

  app.post('/api/admin/cashouts/:id/approve', requireAdmin, async (req, res) => {
    const target = db.state.cashOuts.find((c) => c.id === req.params.id);
    if (!target || target.status !== 'Pending') {
      res.status(404).json({ error: 'Pending cash out not found.' });
      return;
    }

    const payoutResult = await processProviderPayment({
      method: target.method,
      amountUgx: target.ugx,
      phoneOrRef: target.accountNumber,
      purpose: 'cashout',
    });

    target.status = 'Successful';
    const notif: NotificationItem = {
      id: `notif-co-app-${Date.now()}`,
      type: 'payment',
      title: 'Cash Out Approved',
      body: `${target.amountLocal.toLocaleString()} ${target.currency} was approved by SPARK Admin and sent to ${target.accountNumber} (${payoutResult.externalRef}).`,
      time: 'Just now',
      read: false,
      targetUserId: target.userId,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    sendToUsers([target.userId], 'cashout:updated', target);
    sendToUsers([target.userId], 'notification:new', notif);
    res.json({ record: target, providerMode: payoutResult.providerMode });
  });

  app.post('/api/admin/cashouts/:id/reject', requireAdmin, (req, res) => {
    const target = db.state.cashOuts.find((c) => c.id === req.params.id);
    if (!target || target.status !== 'Pending') {
      res.status(404).json({ error: 'Pending cash out not found.' });
      return;
    }
    target.status = 'Rejected';
    const notif: NotificationItem = {
      id: `notif-co-rej-${Date.now()}`,
      type: 'payment',
      title: 'Cash Out Rejected',
      body: `Your Cash Out request for ${target.amountLocal.toLocaleString()} ${target.currency} was rejected. The money has been returned to your available balance.`,
      time: 'Just now',
      read: false,
      targetUserId: target.userId,
    };
    db.state.notifications.unshift(notif);
    saveStore(db);

    sendToUsers([target.userId], 'cashout:updated', target);
    sendToUsers([target.userId], 'notification:new', notif);
    res.json({ record: target });
  });

  app.post('/api/admin/reports/:id/enforce', requireAdmin, (req, res) => {
    const rep = db.state.reports.find((r) => r.id === req.params.id);
    if (!rep) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    if (rep.targetType === 'video') {
      db.state.videos = db.state.videos.filter((v) => v.id !== rep.targetId);
      db.state.reports = db.state.reports.filter(
        (r) => r.id !== rep.id && r.targetId !== rep.targetId
      );
      broadcastAll('video:deleted', { videoId: rep.targetId });
    } else {
      const usr = db.state.users.find((u) => u.id === rep.targetId);
      if (usr) {
        usr.isBanned = true;
        broadcastAll('user:updated', sanitizeUser(usr));
      }
      db.state.reports = db.state.reports.filter((r) => r.id !== rep.id);
    }
    saveStore(db);
    res.json({ ok: true });
  });

  app.delete('/api/admin/reports/:id', requireAdmin, (req, res) => {
    db.state.reports = db.state.reports.filter((r) => r.id !== req.params.id);
    saveStore(db);
    res.json({ ok: true });
  });

  app.post('/api/admin/users/:id/verify', requireAdmin, (req, res) => {
    const usr = db.state.users.find((u) => u.id === req.params.id);
    if (!usr) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    usr.isVerified = !usr.isVerified;
    saveStore(db);
    broadcastAll('user:updated', sanitizeUser(usr));
    res.json({ user: sanitizeUser(usr) });
  });

  app.post('/api/analytics/event', (req: AuthedRequest, res) => {
    const token = getBearerToken(req);
    const verified = verifyToken(token);
    const eventType = String(req.body?.eventType || '') as AnalyticsEvent['eventType'];
    const allowed: AnalyticsEvent['eventType'][] = [
      'session',
      'watch',
      'completion',
      'upload_success',
      'upload_fail',
      'playback_success',
      'playback_fail',
      'business_visit',
      'crash',
    ];
    if (!allowed.includes(eventType)) {
      res.status(400).json({ error: 'Invalid event type.' });
      return;
    }
    const evt: AnalyticsEvent = {
      id: `evt-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      eventType,
      userId: verified?.kind === 'user' ? verified.sub : undefined,
      targetId: req.body?.targetId ? String(req.body.targetId).slice(0, 80) : undefined,
      durationSec:
        typeof req.body?.durationSec === 'number'
          ? Math.max(0, Math.min(3600, req.body.durationSec))
          : undefined,
      createdAt: Date.now(),
    };
    db.state.analyticsEvents = [...(db.state.analyticsEvents || []).slice(-4999), evt];
    saveStore(db);
    res.json({ ok: true });
  });

  app.get('/api/admin/analytics', requireAdmin, (_req, res) => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;
    const events = db.state.analyticsEvents || [];

    const dauSet = new Set(
      events.filter((e) => e.userId && now - e.createdAt <= dayMs).map((e) => e.userId!)
    );
    const wauSet = new Set(
      events.filter((e) => e.userId && now - e.createdAt <= 7 * dayMs).map((e) => e.userId!)
    );
    const mauSet = new Set(
      events.filter((e) => e.userId && now - e.createdAt <= 30 * dayMs).map((e) => e.userId!)
    );
    db.state.users.forEach((u) => {
      if (u.online) {
        dauSet.add(u.id);
        wauSet.add(u.id);
        mauSet.add(u.id);
      }
    });

    const totalWatchTimeSec = Math.round(
      db.state.videos.reduce((s, v) => s + (v.watchTimeSec || 0), 0)
    );
    const totalViews = db.state.videos.reduce((s, v) => s + (v.viewsCount || 0), 0);
    const totalCompletions = db.state.videos.reduce(
      (s, v) => s + (v.completionsCount || 0),
      0
    );
    const completionRatePct =
      totalViews > 0 ? Math.min(100, Math.round((totalCompletions / totalViews) * 1000) / 10) : 0;

    const totalLikes = db.state.videos.reduce((s, v) => s + (v.likesCount || 0), 0);
    const totalShares = db.state.videos.reduce((s, v) => s + (v.sharesCount || 0), 0);
    const totalComments = db.state.videos.reduce(
      (s, v) => s + (v.comments?.length || 0),
      0
    );
    const totalFollows = db.state.users.reduce(
      (s, u) => s + (u.followingIds?.length || 0),
      0
    );

    const creators = db.state.users.filter((u) => u.role === 'creator');
    const returningCreators = creators.filter((c) =>
      db.state.videos.some((v) => v.creatorId === c.id)
    ).length;
    const creatorRetentionPct =
      creators.length > 0 ? Math.round((returningCreators / creators.length) * 1000) / 10 : 0;

    const businessVisits = events.filter((e) => e.eventType === 'business_visit').length;
    const totalEnquiries = (db.state.enquiries || []).length;
    const completedJobs = (db.state.enquiries || []).filter(
      (e) => e.status === 'completed'
    ).length;

    const upOk = events.filter((e) => e.eventType === 'upload_success').length;
    const upFail = events.filter((e) => e.eventType === 'upload_fail').length;
    const uploadSuccessRatePct =
      upOk + upFail > 0 ? Math.round((upOk / (upOk + upFail)) * 1000) / 10 : 100;

    const pbOk = events.filter((e) => e.eventType === 'playback_success').length;
    const pbFail = events.filter((e) => e.eventType === 'playback_fail').length;
    const playbackSuccessRatePct =
      pbOk + pbFail > 0 ? Math.round((pbOk / (pbOk + pbFail)) * 1000) / 10 : 100;

    const crashCount = events.filter((e) => e.eventType === 'crash').length;
    const sessionCount = Math.max(
      1,
      events.filter((e) => e.eventType === 'session').length + dauSet.size
    );
    const crashRatePct = Math.round((crashCount / sessionCount) * 1000) / 10;

    const successfulReceipts = (db.state.paymentReceipts || []).filter(
      (r) => r.status === 'successful'
    );
    const totalRealRevenueUgx = successfulReceipts.reduce(
      (s, r) => s + r.ugxAmount,
      0
    );
    const totalFlutterwaveFeesUgx = successfulReceipts.reduce(
      (s, r) => s + r.feeUgx,
      0
    );
    const totalNetRevenueUgx = successfulReceipts.reduce((s, r) => s + r.netUgx, 0);

    res.json({
      dau: dauSet.size,
      wau: wauSet.size,
      mau: mauSet.size,
      totalWatchTimeSec,
      avgWatchTimeSec: totalViews > 0 ? Math.round((totalWatchTimeSec / totalViews) * 10) / 10 : 0,
      completionRatePct,
      totalLikes,
      totalShares,
      totalComments,
      totalFollows,
      creatorRetentionPct,
      businessVisits,
      totalEnquiries,
      completedJobs,
      uploadSuccessCount: upOk,
      uploadFailCount: upFail,
      uploadSuccessRatePct,
      playbackSuccessCount: pbOk,
      playbackFailCount: pbFail,
      playbackSuccessRatePct,
      crashCount,
      crashRatePct,
      totalRealRevenueUgx,
      totalFlutterwaveFeesUgx,
      totalNetRevenueUgx,
      successfulTransactionsCount: successfulReceipts.length,
    });
  });

  const buildSharedVideoHtml = async (
    rawHtml: string,
    videoId: string,
    origin: string
  ): Promise<string> => {
    const found = await findPublicVideoById(videoId);
    const title = found?.video?.title || found?.video?.caption || 'Watch on SPARK';
    const creatorName = found?.creator?.name ? `by ${found.creator.name} ` : '';
    const desc = `${title} ${creatorName}— Watch on SPARK`;
    const shareUrl = `${origin}/video/${encodeURIComponent(videoId)}`;
    const thumbUrl = `${origin}/api/public/videos/${encodeURIComponent(videoId)}/thumbnail`;

    const metaBlock = `
    <meta property="og:title" content="${escapeHtmlAttr(title)}" />
    <meta property="og:description" content="${escapeHtmlAttr(desc)}" />
    <meta property="og:image" content="${escapeHtmlAttr(thumbUrl)}" />
    <meta property="og:url" content="${escapeHtmlAttr(shareUrl)}" />
    <meta property="og:site_name" content="SPARK" />
    <meta property="og:type" content="video.other" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtmlAttr(title)}" />
    <meta name="twitter:description" content="${escapeHtmlAttr(desc)}" />
    <meta name="twitter:image" content="${escapeHtmlAttr(thumbUrl)}" />`;

    return rawHtml
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(title)} — Watch on SPARK</title>`)
      .replace(/<meta\s+name="description"[^>]*>/i, `<meta name="description" content="${escapeHtmlAttr(desc)}" />`)
      .replace(/<meta\s+property="og:title"[^>]*>/i, '')
      .replace(/<meta\s+property="og:description"[^>]*>/i, '')
      .replace(/<meta\s+property="og:type"[^>]*>/i, '')
      .replace(/<meta\s+name="twitter:card"[^>]*>/i, '')
      .replace('</head>', `${metaBlock}\n  </head>`);
  };

  // Hydrate from Supabase & clean broken / 404 video posts across store + Supabase
  const supaUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supaKey =
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_ANON_KEY;

  async function isVideoUrlReachable(mediaUrl: string): Promise<boolean> {
    if (!mediaUrl) return false;
    if (mediaUrl.startsWith('data:')) return true;
    if (mediaUrl.startsWith('/uploads/')) {
      const safeName = path.basename(mediaUrl.split('?')[0]);
      const p = path.resolve(UPLOADS_DIR, safeName);
      return p.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(p) && fs.statSync(p).size > 256;
    }
    if (mediaUrl.startsWith('/src/assets/') || mediaUrl.startsWith('/assets/')) {
      const rel = mediaUrl.replace(/^\/+/, '');
      return (
        fs.existsSync(path.resolve(process.cwd(), rel)) ||
        fs.existsSync(path.resolve(process.cwd(), 'public', rel))
      );
    }
    if (!/^https?:\/\//i.test(mediaUrl)) return false;
    if (/^https?:\/\/(example\.com|localhost|127\.0\.0\.1)/i.test(mediaUrl)) return false;
    try {
      const head = await fetch(mediaUrl, {
        method: 'HEAD',
        signal: AbortSignal.timeout(5000),
      });
      if (head.ok) return true;
      if (head.status === 405 || head.status === 403) {
        const rangeRes = await fetch(mediaUrl, {
          method: 'GET',
          headers: { Range: 'bytes=0-1' },
          signal: AbortSignal.timeout(5000),
        });
        return rangeRes.ok;
      }
      return false;
    } catch {
      return false;
    }
  }

  function isSupabaseStorageMediaUrl(url?: string | null): boolean {
    if (!url) return false;
    return /\.supabase\.co\/storage\/v1\/object\/public\//i.test(url);
  }

  async function updateSupabaseVideoUrls(
    id: string,
    updates: {
      video_url?: string;
      cover_url?: string | null;
      secure_url?: string;
      public_id?: string;
      thumbnail_url?: string | null;
    }
  ): Promise<void> {
    if (!supaUrl || !supaKey) return;
    const base = supaUrl.replace(/\/+$/, '');
    const headers = {
      apikey: supaKey,
      Authorization: `Bearer ${supaKey}`,
      'Content-Type': 'application/json',
    };
    try {
      const res = await fetch(`${base}/rest/v1/videos?id=eq.${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(updates),
      });
      if (!res.ok && (updates.secure_url || updates.public_id || updates.thumbnail_url !== undefined)) {
        const legacyOnly: { video_url?: string; cover_url?: string | null } = {};
        if (updates.video_url) legacyOnly.video_url = updates.video_url;
        if (updates.cover_url !== undefined) legacyOnly.cover_url = updates.cover_url;
        if (Object.keys(legacyOnly).length > 0) {
          await fetch(`${base}/rest/v1/videos?id=eq.${encodeURIComponent(id)}`, {
            method: 'PATCH',
            headers,
            body: JSON.stringify(legacyOnly),
          });
        }
      }
    } catch {
      // Non-fatal
    }
  }

  async function deleteSupabaseVideoRow(id: string): Promise<void> {
    if (!supaUrl || !supaKey) return;
    try {
      await fetch(`${supaUrl.replace(/\/+$/, '')}/rest/v1/videos?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: {
          apikey: supaKey,
          Authorization: `Bearer ${supaKey}`,
        },
      });
    } catch {
      // Non-fatal
    }
  }

  let activeMigrationPromise: Promise<{ removedIds: string[]; migratedIds: string[]; migratedSounds: number }> | null = null;

  async function cleanupBrokenVideosAndMigrate(options?: {
    allowDeleteBroken?: boolean;
  }): Promise<{
    removedIds: string[];
    migratedIds: string[];
    migratedSounds: number;
  }> {
    if (activeMigrationPromise) {
      return activeMigrationPromise;
    }

    const allowDeleteBroken = Boolean(options?.allowDeleteBroken);

    activeMigrationPromise = (async () => {
      const removedIds: string[] = [];
      const migratedIds: string[] = [];
      let migratedSounds = 0;
      let changed = false;
      const cldReady = videoStorage.isConfigured();

      const kept: VideoPost[] = [];
      for (const vid of db.state.videos) {
        if (allowDeleteBroken) {
          const alive = await isVideoUrlReachable(vid.mediaUrl);
          if (!alive) {
            removedIds.push(vid.id);
            changed = true;
            continue;
          }
        }
        const fixedIsVideo = isImageUrlPath(vid.mediaUrl) ? false : vid.isVideoFile;
        if (fixedIsVideo !== vid.isVideoFile) {
          vid.isVideoFile = fixedIsVideo;
          changed = true;
        }

        // Migrate Supabase Storage / local /uploads media to Cloudinary (spark/videos & spark/images)
        const needsMediaMigration =
          cldReady &&
          (isSupabaseStorageMediaUrl(vid.mediaUrl) || vid.mediaUrl.startsWith('/uploads/'));
        const needsCoverMigration =
          cldReady &&
          Boolean(vid.coverUrl && (isSupabaseStorageMediaUrl(vid.coverUrl) || vid.coverUrl.startsWith('/uploads/')));

        const rowSupaUpdates: { video_url?: string; cover_url?: string | null } = {};

        if (needsMediaMigration) {
          try {
            let sourceRef = vid.mediaUrl;
            let cleanupTmp = '';
            if (sourceRef.startsWith('/uploads/')) {
              const localPath = path.resolve(UPLOADS_DIR, path.basename(sourceRef.split('?')[0]));
              if (localPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(localPath)) {
                sourceRef = localPath;
              }
            } else if (/^https?:\/\//i.test(sourceRef)) {
              const dl = await fetch(sourceRef, { signal: AbortSignal.timeout(90_000) });
              if (dl.ok) {
                const buf = Buffer.from(await dl.arrayBuffer());
                const extMatch = sourceRef.split('?')[0].match(/\.([a-z0-9]{2,5})$/i);
                const ext = extMatch ? extMatch[1].toLowerCase() : vid.isVideoFile ? 'mp4' : 'jpg';
                cleanupTmp = path.resolve(UPLOADS_DIR, `mig-${vid.id}.${ext}`);
                fs.writeFileSync(cleanupTmp, buf);
                sourceRef = cleanupTmp;
              }
            }

            if (vid.isVideoFile) {
              const cloud = await uploadVideoToCloudinary(sourceRef);
              if (cloud?.secureUrl) {
                vid.mediaUrl = cloud.secureUrl;
                vid.fallbackMediaUrl = cloud.preview480Url || buildCloudinary480pFallback(cloud.secureUrl);
                if (!vid.coverUrl && cloud.coverUrl) {
                  vid.coverUrl = cloud.coverUrl;
                  rowSupaUpdates.cover_url = cloud.coverUrl;
                }
                rowSupaUpdates.video_url = cloud.secureUrl;
                migratedIds.push(vid.id);
                changed = true;
              }
            } else {
              const cloudImg = await uploadImageToCloudinary(sourceRef);
              if (cloudImg?.secureUrl) {
                vid.mediaUrl = cloudImg.secureUrl;
                rowSupaUpdates.video_url = cloudImg.secureUrl;
                migratedIds.push(vid.id);
                changed = true;
              }
            }

            if (cleanupTmp && fs.existsSync(cleanupTmp)) {
              try {
                fs.unlinkSync(cleanupTmp);
              } catch {
                // Ignore temp cleanup
              }
            }
          } catch {
            // Keep working URL if migration hits a transient error
          }
        }

        if (needsCoverMigration && vid.coverUrl) {
          try {
            let coverRef = vid.coverUrl;
            let cleanupCover = '';
            if (coverRef.startsWith('/uploads/')) {
              const localCover = path.resolve(UPLOADS_DIR, path.basename(coverRef.split('?')[0]));
              if (localCover.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(localCover)) {
                coverRef = localCover;
              }
            } else if (/^https?:\/\//i.test(coverRef)) {
              const dl = await fetch(coverRef, { signal: AbortSignal.timeout(30_000) });
              if (dl.ok) {
                const buf = Buffer.from(await dl.arrayBuffer());
                cleanupCover = path.resolve(UPLOADS_DIR, `mig-cov-${vid.id}.jpg`);
                fs.writeFileSync(cleanupCover, buf);
                coverRef = cleanupCover;
              }
            }
            const cloudCover = await uploadImageToCloudinary(coverRef);
            if (cloudCover?.secureUrl) {
              vid.coverUrl = cloudCover.secureUrl;
              rowSupaUpdates.cover_url = cloudCover.secureUrl;
              changed = true;
            }
            if (cleanupCover && fs.existsSync(cleanupCover)) {
              try {
                fs.unlinkSync(cleanupCover);
              } catch {
                // Ignore
              }
            }
          } catch {
            // Keep existing cover
          }
        }

        if (Object.keys(rowSupaUpdates).length > 0) {
          await updateSupabaseVideoUrls(vid.id, rowSupaUpdates);
          saveStore(db);
        }

        kept.push(vid);
      }

      // Migrate uploaded full songs in Supabase Storage / local /uploads to Cloudinary spark/music
      if (cldReady && Array.isArray(db.state.uploadedSounds)) {
        for (const snd of db.state.uploadedSounds) {
          if (
            !snd.previewUrl ||
            (!isSupabaseStorageMediaUrl(snd.previewUrl) && !snd.previewUrl.startsWith('/uploads/'))
          ) {
            continue;
          }
          try {
            let sndRef = snd.previewUrl;
            let cleanupAud = '';
            if (sndRef.startsWith('/uploads/')) {
              const localAud = path.resolve(UPLOADS_DIR, path.basename(sndRef.split('?')[0]));
              if (localAud.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(localAud)) {
                sndRef = localAud;
              }
            } else if (/^https?:\/\//i.test(sndRef)) {
              const dl = await fetch(sndRef, { signal: AbortSignal.timeout(60_000) });
              if (dl.ok) {
                const buf = Buffer.from(await dl.arrayBuffer());
                cleanupAud = path.resolve(UPLOADS_DIR, `mig-aud-${snd.id}.mp3`);
                fs.writeFileSync(cleanupAud, buf);
                sndRef = cleanupAud;
              }
            }
            const cloudAud = await uploadMusicToCloudinary(sndRef);
            if (cloudAud?.secureUrl) {
              snd.previewUrl = cloudAud.secureUrl;
              snd.source = 'cloudinary';
              migratedSounds++;
              changed = true;
            }
            if (cleanupAud && fs.existsSync(cleanupAud)) {
              try {
                fs.unlinkSync(cleanupAud);
              } catch {
                // Ignore
              }
            }
          } catch {
            // Keep existing audio URL
          }
        }
      }

      if (removedIds.length > 0) {
        const removedSet = new Set(removedIds);
        db.state.videos = kept;
        db.state.users.forEach((u) => {
          u.savedVideoIds = u.savedVideoIds.filter((id) => !removedSet.has(id));
        });
        db.state.reports = db.state.reports.filter((r) => !removedSet.has(r.targetId));

        for (const id of removedIds) {
          await deleteSupabaseVideoRow(id);
          broadcastAll('video:deleted', { videoId: id });
        }
      }

      if (changed) {
        saveStore(db);
      }
      return { removedIds, migratedIds, migratedSounds };
    })();

    try {
      return await activeMigrationPromise;
    } finally {
      activeMigrationPromise = null;
    }
  }

  app.post('/api/videos/cleanup-broken', requireAdmin, async (_req, res) => {
    const result = await cleanupBrokenVideosAndMigrate({ allowDeleteBroken: false });
    res.json({
      ok: true,
      note: 'Automatic deletion of user videos is disabled to protect content; only safe media migration ran.',
      ...result,
      cloudinaryError: videoStorage.getLastError() || undefined,
    });
  });

  const inFlightCloudinaryTransfers = new Set<string>();

  app.post('/api/media/transfer-cloudinary', async (req: AuthedRequest, res) => {
    const token = getBearerToken(req);
    const localUser = verifyToken(token);
    let authedUserId = localUser && localUser.kind === 'user' ? localUser.sub : '';

    if (!authedUserId && token && supaUrl && supaKey) {
      try {
        const supaUserRes = await fetch(`${supaUrl.replace(/\/+$/, '')}/auth/v1/user`, {
          headers: { apikey: supaKey, Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(5000),
        });
        if (supaUserRes.ok) {
          const userData = (await supaUserRes.json()) as { id?: string };
          if (userData?.id) authedUserId = userData.id;
        }
      } catch {
        // Handled by 401 below
      }
    }

    if (!authedUserId) {
      res.status(401).json({ ok: false });
      return;
    }

    const videoId = typeof req.body?.videoId === 'string' ? req.body.videoId.trim() : '';
    const sourceUrl = typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl.trim() : '';
    const coverUrl = typeof req.body?.coverUrl === 'string' ? req.body.coverUrl.trim() : '';

    if (
      !videoId ||
      !sourceUrl ||
      !/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\//i.test(sourceUrl)
    ) {
      res.status(400).json({ ok: false });
      return;
    }

    if (!videoStorage.isConfigured()) {
      // Silent no-op: video remains playable directly from Supabase Storage.
      res.status(202).json({ ok: true, queued: false });
      return;
    }

    if (inFlightCloudinaryTransfers.has(videoId)) {
      res.status(202).json({ ok: true, queued: true });
      return;
    }

    inFlightCloudinaryTransfers.add(videoId);
    res.status(202).json({ ok: true, queued: true });

    // Non-blocking background transfer from Supabase Storage -> Cloudinary
    void (async () => {
      try {
        if (supaUrl && supaKey) {
          const ownerCheck = await fetch(
            `${supaUrl.replace(/\/+$/, '')}/rest/v1/videos?id=eq.${encodeURIComponent(videoId)}&select=id,user_id`,
            {
              headers: { apikey: supaKey, Authorization: `Bearer ${supaKey}` },
              signal: AbortSignal.timeout(5000),
            }
          );
          if (ownerCheck.ok) {
            const rows = (await ownerCheck.json()) as Array<{ id?: string; user_id?: string }>;
            if (Array.isArray(rows) && rows.length > 0 && rows[0]?.user_id && rows[0].user_id !== authedUserId) {
              return;
            }
          }
        }

        const transferred = await videoStorage.uploadVideo(sourceUrl, { skipEagerTransforms: false });
        if (!transferred?.secureUrl) return;

        const updates: {
          video_url: string;
          secure_url: string;
          public_id?: string;
          cover_url?: string | null;
          thumbnail_url?: string | null;
        } = {
          video_url: transferred.secureUrl,
          secure_url: transferred.secureUrl,
          ...(transferred.publicId ? { public_id: transferred.publicId } : {}),
        };

        const resolvedCover = transferred.coverUrl || (coverUrl && isSupabaseStorageMediaUrl(coverUrl) ? coverUrl : undefined);
        if (resolvedCover) {
          updates.cover_url = resolvedCover;
          updates.thumbnail_url = resolvedCover;
        }

        await updateSupabaseVideoUrls(videoId, updates);

        const localVid = db.state.videos.find((v) => v.id === videoId);
        if (localVid) {
          localVid.mediaUrl = transferred.secureUrl;
          if (transferred.preview480Url) localVid.fallbackMediaUrl = transferred.preview480Url;
          if (resolvedCover) localVid.coverUrl = resolvedCover;
          saveStore(db);
        }
      } catch (err) {
        console.warn('[SPARK Background Transfer] Failed silently:', err);
      } finally {
        inFlightCloudinaryTransfers.delete(videoId);
      }
    })();
  });

  app.post('/api/media/migrate-cloudinary', requireAdmin, async (_req, res) => {
    if (!videoStorage.isConfigured()) {
      res.status(400).json({
        error: 'Cloudinary environment variables (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are not configured yet.',
      });
      return;
    }
    const result = await cleanupBrokenVideosAndMigrate({ allowDeleteBroken: false });
    res.json({
      ok: true,
      ...result,
      cloudinaryError: videoStorage.getLastError() || undefined,
    });
  });

  // Serve Digital Asset Links directly without SPA HTML fallback or dotfile filtering
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'dist', '.well-known', 'assetlinks.json'),
      path.resolve(process.cwd(), 'public', '.well-known', 'assetlinks.json'),
    ];
    const filePath = candidates.find((p) => fs.existsSync(p));
    if (!filePath) {
      res.status(404).end();
      return;
    }
    res.status(200);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.sendFile(filePath);
  });

  // ---------- Vite Middleware (Dev) or Static Assets (Prod) ----------
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });

    app.get('/@vite/client', (_req, res) => {
      res
        .status(200)
        .set({
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        .end(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const parsed = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (parsed.search ? '&' + parsed.search.slice(1) : '') + (parsed.hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    app.get(['/video/:videoId', '/v/:videoId'], async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const template = fs.readFileSync(indexPath, 'utf8');
        const origin = `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;
        const withOg = await buildSharedVideoHtml(
          template,
          String(req.params.videoId || ''),
          origin
        );
        const transformed = await vite.transformIndexHtml(req.originalUrl, withOg);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');

    app.get(['/video/:videoId', '/v/:videoId'], async (req, res) => {
      const distIndex = path.resolve(distDir, 'index.html');
      if (!fs.existsSync(distIndex)) {
        res.status(404).end();
        return;
      }
      const template = fs.readFileSync(distIndex, 'utf8');
      const origin = `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`;
      const withOg = await buildSharedVideoHtml(
        template,
        String(req.params.videoId || ''),
        origin
      );
      res.status(200).set({ 'Content-Type': 'text/html' }).end(withOg);
    });

    app.use(express.static(distDir, { dotfiles: 'allow' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // Boot-time Supabase hydration + Cloudinary migration & broken link cleanup

  if (supaUrl && supaKey) {
    const supaHeaders = {
      apikey: supaKey,
      Authorization: `Bearer ${supaKey}`,
    };
    fetch(
      `${supaUrl.replace(/\/+$/, '')}/rest/v1/videos?select=id,user_id,video_url,caption,hashtags,music,cover_url,likes,views,country&order=created_at.desc&limit=50`,
      { headers: supaHeaders }
    )
      .then(async (r) => {
        if (r.ok) return r.json();
        const fallbackRes = await fetch(
          `${supaUrl.replace(/\/+$/, '')}/rest/v1/videos?select=id,user_id,video_url,caption,hashtags,music,cover_url,likes,views&order=created_at.desc&limit=50`,
          { headers: supaHeaders }
        );
        return fallbackRes.ok ? fallbackRes.json() : [];
      })
      .then(async (rows) => {
        if (!Array.isArray(rows) || rows.length === 0) {
          await cleanupBrokenVideosAndMigrate();
          return;
        }
        let changed = false;
        const existingIds = new Set(db.state.videos.map((v) => v.id));
        for (const row of rows as Array<{
          id: string;
          user_id: string;
          video_url: string;
          country?: string | null;
          caption?: string;
          hashtags?: string[] | string | null;
          music?: string | null;
          cover_url?: string | null;
          likes?: number | null;
          views?: number | null;
        }>) {
          if (
            !row?.id ||
            !row?.video_url ||
            row.id.startsWith('vid-test-') ||
            row.user_id === 'user-demo' ||
            /res\.cloudinary\.com\/test\.mp4/i.test(row.video_url)
          ) {
            continue;
          }
          const existingVid = db.state.videos.find((v) => v.id === row.id);
          if (existingVid) {
            if (!existingVid.country && typeof row.country === 'string' && row.country.trim()) {
              existingVid.country = row.country.trim() as CountryCode;
              changed = true;
            }
            if (
              /res\.cloudinary\.com\//i.test(existingVid.mediaUrl) &&
              isSupabaseStorageMediaUrl(row.video_url)
            ) {
              await updateSupabaseVideoUrls(row.id, {
                video_url: existingVid.mediaUrl,
                cover_url: existingVid.coverUrl || row.cover_url || null,
              });
            }
            continue;
          }
          if (existingIds.has(row.id)) continue;
          if (isSupabaseStorageMediaUrl(row.video_url)) continue;
          const tags = Array.isArray(row.hashtags)
            ? row.hashtags
            : typeof row.hashtags === 'string' && row.hashtags.trim()
            ? row.hashtags.split(/\s+/).filter(Boolean)
            : ['#spark'];
          const musicLabel = (row.music || 'No music').trim();
          const matchedUploaded = (db.state.uploadedSounds || []).find(
            (s) =>
              musicLabel.toLowerCase() === `${s.title} - ${s.artist}`.toLowerCase() ||
              musicLabel.toLowerCase() === s.title.toLowerCase()
          );
          db.state.videos.push({
            id: row.id,
            creatorId: row.user_id || '',
            ...(typeof row.country === 'string' && row.country.trim()
              ? { country: row.country.trim() as CountryCode }
              : {}),
            title: (row.caption || 'SPARK Video').slice(0, 60),
            caption: row.caption || '',
            hashtags: tags,
            category: 'Dance',
            mediaUrl: row.video_url,
            fallbackMediaUrl: buildCloudinary480pFallback(row.video_url),
            coverUrl: row.cover_url || undefined,
            isVideoFile: !isImageUrlPath(row.video_url),
            likesCount: row.likes ?? 0,
            viewsCount: row.views ?? 0,
            likedByMe: false,
            sharesCount: 0,
            comments: [],
            createdAt: 'Recently',
            soundId: matchedUploaded?.id || undefined,
            soundName: musicLabel || 'No music',
            soundPreviewUrl: matchedUploaded?.previewUrl || undefined,
            soundDurationSec: matchedUploaded?.durationSec || undefined,
            soundVolume: 85,
            originalVolume: 100,
            soundStartSec: 0,
          });
          existingIds.add(row.id);
          changed = true;
        }
        if (changed) saveStore(db);
        await cleanupBrokenVideosAndMigrate();
      })
      .catch(() => {
        void cleanupBrokenVideosAndMigrate();
      });
  } else {
    void cleanupBrokenVideosAndMigrate();
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SPARK server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SPARK server:', err);
  process.exit(1);
});
