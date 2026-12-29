import axios from "axios";

/**
 * Shared public listings API layer (jobs / courses / events).
 * - In-memory + sessionStorage cache (anon only in sessionStorage)
 * - In-flight request deduplication
 * - Explicit server page params where the backend supports them
 * - Auth-scoped cache keys so candidate eligibility responses stay isolated
 *
 * No new dependencies. Does not alter backend contracts.
 */

const TTL_MS = 3 * 60 * 1000;
const SESSION_PREFIX = "foc_pl_v1:";

const memoryCache = new Map();
const inflight = new Map();

function getBackendUrl() {
  return process.env.REACT_APP_MIPIE_BACKEND_URL || "";
}

function readAuthToken() {
  try {
    return (
      localStorage.getItem("token") ||
      sessionStorage.getItem("token") ||
      ""
    );
  } catch {
    return "";
  }
}

/** Short fingerprint — never store the raw token in cache keys. */
function getAuthScope() {
  const token = readAuthToken();
  if (!token) return "anon";
  let hash = 2166136261;
  for (let i = 0; i < token.length; i += 1) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `u:${hash >>> 0}`;
}

function stableQuery(query = {}) {
  return Object.keys(query)
    .filter((k) => query[k] !== undefined && query[k] !== null && query[k] !== "")
    .sort()
    .map((k) => `${k}=${String(query[k])}`)
    .join("&");
}

function makeKey(resource, page, query) {
  return `${getAuthScope()}|${resource}|p=${page}|${stableQuery(query)}`;
}

function readSession(key) {
  if (getAuthScope() !== "anon") return null;
  try {
    const raw = sessionStorage.getItem(SESSION_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.expires !== "number") return null;
    if (parsed.expires <= Date.now()) {
      sessionStorage.removeItem(SESSION_PREFIX + key);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeSession(key, entry) {
  if (getAuthScope() !== "anon") return;
  try {
    sessionStorage.setItem(SESSION_PREFIX + key, JSON.stringify(entry));
  } catch {
    /* quota / private mode — memory cache still works */
  }
}

async function cachedFetch(key, fetcher) {
  const now = Date.now();
  const mem = memoryCache.get(key);
  if (mem && mem.expires > now) {
    return mem.data;
  }

  const sessionHit = readSession(key);
  if (sessionHit) {
    memoryCache.set(key, sessionHit);
    return sessionHit.data;
  }

  if (inflight.has(key)) {
    return inflight.get(key);
  }

  const promise = (async () => {
    try {
      const data = await fetcher();
      const entry = { expires: Date.now() + TTL_MS, data };
      memoryCache.set(key, entry);
      writeSession(key, entry);
      return data;
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, promise);
  return promise;
}

function normalizeJobs(payload = {}) {
  return {
    recentJobs: Array.isArray(payload.recentJobs) ? payload.recentJobs : [],
    uniqueSectors: Array.isArray(payload.uniqueSectors) ? payload.uniqueSectors : [],
    sectors: Array.isArray(payload.sectors) ? payload.sectors : [],
    page: Number(payload.page) || 1,
    totalPages: Number(payload.totalPages) || 1,
    data: payload.data,
  };
}

function normalizeCourses(payload = {}) {
  return {
    courses: Array.isArray(payload.courses) ? payload.courses : [],
    uniqueSectors: Array.isArray(payload.uniqueSectors) ? payload.uniqueSectors : [],
    phoneToCall: payload.phoneToCall,
    page: Number(payload.page) || 1,
    totalPages: Number(payload.totalPages) || 1,
  };
}

function normalizeEvents(payload = {}) {
  return {
    events: Array.isArray(payload.events) ? payload.events : [],
    page: Number(payload.page) || 1,
    totalPages: Number(payload.totalPages) || 1,
  };
}

async function getWithFallback(path, params) {
  const backendUrl = getBackendUrl();
  if (backendUrl) {
    try {
      return await axios.get(`${backendUrl}${path}`, { params });
    } catch (error) {
      if (error?.response) throw error;
      /* network / CORS — try same-origin proxy path */
    }
  }
  return axios.get(path, { params });
}

/**
 * GET /joblisting — supports ?page= and ?limit= (backend default 10, max 100).
 * Callers here filter client-side, so request the max page size by default.
 */
export function fetchJobListing({ page = 1, query = {} } = {}) {
  syncPublicListingsAuthScope();
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const params = { limit: PUBLIC_LISTING_PAGE_SIZES.joblisting, page: safePage, ...query };
  const key = makeKey("joblisting", safePage, params);
  return cachedFetch(key, async () => {
    const response = await getWithFallback("/joblisting", params);
    return normalizeJobs(response.data);
  });
}

/**
 * GET /courses — backend perPage is fixed at 50; supports ?page=
 */
export function fetchCourses({ page = 1, query = {} } = {}) {
  syncPublicListingsAuthScope();
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const key = makeKey("courses", safePage, query);
  return cachedFetch(key, async () => {
    const response = await getWithFallback("/courses", { page: safePage, ...query });
    return normalizeCourses(response.data);
  });
}

/**
 * GET /event — backend currently returns the full set (skip/limit not applied server-side;
 * page/totalPages are informational). Pass page for forward compatibility and cache keying.
 */
export function fetchEvents({ page = 1, query = {} } = {}) {
  syncPublicListingsAuthScope();
  const safePage = Math.max(1, parseInt(page, 10) || 1);
  const key = makeKey("event", safePage, query);
  return cachedFetch(key, async () => {
    const response = await getWithFallback("/event", { page: safePage, ...query });
    return normalizeEvents(response.data);
  });
}

/**
 * Prefetch independent listings in parallel (deduped via cache/inflight).
 * Pass false for any resource to skip it.
 */
export function prefetchPublicListings(options = {}) {
  const tasks = [];
  if (options.jobs !== false) tasks.push(fetchJobListing({ page: options.jobsPage || 1 }));
  if (options.courses !== false) tasks.push(fetchCourses({ page: options.coursesPage || 1 }));
  if (options.events !== false) tasks.push(fetchEvents({ page: options.eventsPage || 1 }));
  return Promise.all(tasks);
}

/** Page sizes used by this client. */
export const PUBLIC_LISTING_PAGE_SIZES = {
  joblisting: 100, // max limit accepted by the backend
  courses: 50,
  event: null, // full payload today
};

export function clearPublicListingsCache() {
  memoryCache.clear();
  inflight.clear();
  try {
    const toRemove = [];
    for (let i = 0; i < sessionStorage.length; i += 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith(SESSION_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

/** Drop cached entries when auth identity changes (login/logout). */
export function syncPublicListingsAuthScope() {
  const scope = getAuthScope();
  if (syncPublicListingsAuthScope._lastScope && syncPublicListingsAuthScope._lastScope !== scope) {
    clearPublicListingsCache();
  }
  syncPublicListingsAuthScope._lastScope = scope;
}

if (typeof window !== "undefined") {
  syncPublicListingsAuthScope._lastScope = getAuthScope();
  window.addEventListener("storage", (event) => {
    if (event.key === "token") {
      clearPublicListingsCache();
      syncPublicListingsAuthScope._lastScope = getAuthScope();
    }
  });
}
