import process from 'node:process';

export interface SerializableIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface TurnResolutionResult {
  iceServers: SerializableIceServer[];
  turnConfigured: boolean;
  provider: 'cloudflare' | 'metered' | 'custom' | 'stun-only';
  ttlSeconds: number;
}

const DEFAULT_STUN_SERVERS: SerializableIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const METERED_DOMAIN_RE = /^[a-zA-Z0-9][a-zA-Z0-9.-]{1,100}\.[a-zA-Z]{2,}$/;
const CLOUDFLARE_KEY_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;
const ALLOWED_ICE_URL_RE = /^(stun|turn|turns):[a-zA-Z0-9._-]+(:\d{1,5})?(\?transport=(udp|tcp))?$/i;

let cachedResult: { data: TurnResolutionResult; expiresAtMs: number } | null = null;

function sanitizeIceServerList(rawList: unknown): SerializableIceServer[] {
  if (!Array.isArray(rawList)) return [];
  const cleaned: SerializableIceServer[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const rawUrls = obj.urls;
    const urls = Array.isArray(rawUrls)
      ? rawUrls.filter((u): u is string => typeof u === 'string' && ALLOWED_ICE_URL_RE.test(u.trim())).map((u) => u.trim())
      : typeof rawUrls === 'string' && ALLOWED_ICE_URL_RE.test(rawUrls.trim())
        ? rawUrls.trim()
        : null;
    if (!urls || (Array.isArray(urls) && urls.length === 0)) continue;

    const entry: SerializableIceServer = { urls };
    if (typeof obj.username === 'string' && obj.username.length > 0 && obj.username.length <= 512) {
      entry.username = obj.username;
    }
    if (typeof obj.credential === 'string' && obj.credential.length > 0 && obj.credential.length <= 512) {
      entry.credential = obj.credential;
    }
    cleaned.push(entry);
  }
  return cleaned;
}

function hasTurnUrls(servers: SerializableIceServer[]): boolean {
  return servers.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => u.startsWith('turn:') || u.startsWith('turns:'));
  });
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveTurnIceServers(): Promise<TurnResolutionResult> {
  const now = Date.now();
  if (cachedResult && cachedResult.expiresAtMs > now) {
    return cachedResult.data;
  }

  // 1. Cloudflare Realtime TURN (preferred: 1 TB free/month, global Anycast, UDP/TCP/TLS 443)
  const cfKeyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim();
  const cfToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (cfKeyId && cfToken && CLOUDFLARE_KEY_ID_RE.test(cfKeyId)) {
    try {
      const ttlSeconds = 86400;
      const endpoint = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`;
      const resp = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${cfToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ttl: ttlSeconds }),
        },
        4000
      );
      if (resp.ok) {
        const json = (await resp.json()) as { iceServers?: unknown };
        const servers = sanitizeIceServerList(json.iceServers);
        if (hasTurnUrls(servers)) {
          const result: TurnResolutionResult = {
            iceServers: [...servers, ...DEFAULT_STUN_SERVERS],
            turnConfigured: true,
            provider: 'cloudflare',
            ttlSeconds,
          };
          cachedResult = { data: result, expiresAtMs: now + 30 * 60 * 1000 };
          return result;
        }
      }
    } catch {
      // Fall through to secondary TURN providers
    }
  }

  // 2. Metered.ca TURN / Open Relay (20 GB free tier, ports 80/443 UDP/TCP/TLS)
  const meteredDomain = (process.env.METERED_DOMAIN || '').trim();
  const meteredApiKey = (process.env.METERED_API_KEY || '').trim();
  if (
    meteredDomain &&
    meteredApiKey &&
    METERED_DOMAIN_RE.test(meteredDomain) &&
    !meteredDomain.includes('localhost')
  ) {
    try {
      const endpoint = `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`;
      const resp = await fetchWithTimeout(endpoint, { method: 'GET' }, 4000);
      if (resp.ok) {
        const json = (await resp.json()) as unknown;
        const servers = sanitizeIceServerList(json);
        if (hasTurnUrls(servers)) {
          const result: TurnResolutionResult = {
            iceServers: [...servers, ...DEFAULT_STUN_SERVERS],
            turnConfigured: true,
            provider: 'metered',
            ttlSeconds: 3600,
          };
          cachedResult = { data: result, expiresAtMs: now + 10 * 60 * 1000 };
          return result;
        }
      }
    } catch {
      // Fall through to custom static TURN
    }
  }

  // 3. Generic / Coturn / ExpressTURN static env configuration
  const rawTurnUrls = (process.env.TURN_URLS || '')
    .split(',')
    .map((u) => u.trim())
    .filter((u) => ALLOWED_ICE_URL_RE.test(u));
  const turnUsername = (process.env.TURN_USERNAME || '').trim();
  const turnCredential = (process.env.TURN_CREDENTIAL || '').trim();

  if (rawTurnUrls.length > 0 && turnUsername && turnCredential) {
    const result: TurnResolutionResult = {
      iceServers: [
        {
          urls: rawTurnUrls,
          username: turnUsername,
          credential: turnCredential,
        },
        ...DEFAULT_STUN_SERVERS,
      ],
      turnConfigured: true,
      provider: 'custom',
      ttlSeconds: 3600,
    };
    cachedResult = { data: result, expiresAtMs: now + 10 * 60 * 1000 };
    return result;
  }

  // Fallback STUN-only (works on non-symmetric NAT / same network)
  return {
    iceServers: DEFAULT_STUN_SERVERS,
    turnConfigured: false,
    provider: 'stun-only',
    ttlSeconds: 300,
  };
}
