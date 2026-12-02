import { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import 'maplibre-gl/dist/maplibre-gl.css';
// MapLibre runs its heavy work in a web worker. The bundler moves code into hashed files, so we give
// MapLibre the worker's real address instead of letting it guess one next to the bundle.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { haversineKm, normLng } from './geo';
import { NODES, nearestNode } from './nodes';
import {
  H,
  RADIUS_KM,
  SPEED_STEPS,
  buildLetter,
  fmtDuration,
  fmtHours,
  legCoords,
  makeIncoming,
  planLegs,
  positionOf,
  progressOf,
  seedLetters,
  sendLetter,
  statusOf,
  totalHours,
  transportAt,
  uid,
  type InboxItem,
  type Letter,
  type Transport,
} from './sim';
import { makeChatLine } from './text';
import { PIGEON_SVG, PIGEON_UP_SVG, SCROLL_SVG } from './icons';
import { Logo } from './Logo';
import { IS_APP, buzz, remindOnArrival, setupNative, watchOnline } from './native';
import { BACKEND_ENABLED, EMAIL_CODE, GOOGLE_SIGNIN } from './backend/config';
import * as api from './backend/api';
import { rowToLetter } from './backend/wire';
import { fetchWind, type WindPoint } from './wind';
import './extra.css';
import './life.css';

const MAP_STYLE = 'https://demotiles.maplibre.org/style.json';
maplibregl.setWorkerUrl(maplibreWorkerUrl);
const STORAGE_KEY = 'sea-scroll-node';
const REPORT_KEY = 'sea-scroll-reports';
const SPAWN_MS = 7000;
// Clock speed is a developer switch: add ?dev to the address to show it. Real time is the default.
const DEV_TOOLS = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('dev');
const SEND_MESSAGES: Record<(typeof api.SEND_ERRORS)[number] | 'unknown', string> = {
  rate_limited: 'You have reached today\'s limit for sending letters. Try again later.',
  bad_route: 'That route could not be verified. Please send the letter again.',
  bad_departure: 'The departure time was out of date. Please send the letter again.',
  same_node: 'The letter needs a different destination. Please try again.',
  not_signed_in: 'Sign in with Google to send letters.',
  unknown: 'Your letter was not sent. Please try again.',
};
const CLAIM_MESSAGES: Record<api.ClaimReason, string> = {
  not_signed_in: 'Sign in with Google to keep or copy letters.',
  own_letter: 'That one is yours. You cannot keep your own letter.',
  already_kept: 'Someone already kept that letter.',
  already_claimed: 'You already have a copy of that letter.',
  not_in_flight: 'That letter is no longer in the air.',
  not_passing_region: 'That letter is no longer passing your region.',
  not_found: 'That letter could not be found.',
  unavailable: 'That letter has been paused for review and cannot be kept right now.',
  unknown: 'Something went wrong. Please try again.',
};
const REPLY_MESSAGES: Record<api.ReplyReason, string> = {
  rate_limited: 'You are sending too fast. Wait a few minutes and try again.',
  bad_route: 'That route does not match how a letter can travel. Please pick another.',
  window_exceeded: 'That route is too slow for this reply window. Pick a faster one.',
  wrong_destination: 'Replies go back to the sender of the letter.',
  wrong_origin: 'Replies start from the region where you received the letter.',
  not_received: 'You can only reply to letters you have received.',
  bad_departure: 'Your reply left at the wrong time. Please send it again.',
  not_signed_in: 'Sign in with Google to reply.',
  unknown: 'The reply could not be sent. Please try again.',
};
type Tab = 'sky' | 'write' | 'inbox' | 'sent';
type Compose = 'type' | 'draw';
interface Account {
  id: string;
  name: string;
}

interface ChatMsg {
  from: 'me' | 'them';
  text: string;
}

/** Small saved settings (pen name, guide seen). Storage can be blocked, so every access is guarded. */
function readStore(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeStore(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not saved this time. The app still works.
  }
}

const TABS: [Tab, string, string][] = [
  ['sky', 'Sky', '🕊️'],
  ['write', 'Write', '✍️'],
  ['inbox', 'Inbox', '📬'],
  ['sent', 'Sent', '📤'],
];

const GUIDE: { art: string; title: string; text: string }[] = [
  { art: '✍️ → 🕊️', title: 'Write to a stranger', text: 'Type or handwrite a letter. Nobody picks who gets it: it flies off somewhere new.' },
  { art: '🕊️ … 🌊 📜', title: 'It travels for real', text: 'Pigeons fly over land. At the coast they hand over to a sea scroll. A trip takes up to 7 days.' },
  { art: '📍 ✋', title: 'Catch what passes you', text: 'When a letter passes your region, keep it (it stops) or take a copy (it flies on). Then you can reply.' },
];

const DEFAULT_NODE = Math.max(0, NODES.findIndex((n) => n.name === 'London'));
const icon = (t: Transport) => (t === 'pigeon' ? '🕊️' : '📜');
const tname = (t: Transport) => (t === 'pigeon' ? 'pigeon' : 'sea scroll');
// Each tab has its own address (/sky, /write, /inbox, /sent), so the back button and links work.
function tabFromPath(pathname: string): Tab {
  const first = pathname.replace(/^\//, '').split('/')[0];
  return (['sky', 'write', 'inbox', 'sent'] as const).includes(first as Tab) ? (first as Tab) : 'sky';
}

function loadNodeId(): number {
  try {
    const v = Number(localStorage.getItem(STORAGE_KEY));
    if (Number.isInteger(v) && NODES[v]) return v;
  } catch {
    // storage can be blocked; use the default
  }
  return DEFAULT_NODE;
}

function loadReports(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(REPORT_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function saveReports(ids: string[]) {
  try {
    localStorage.setItem(REPORT_KEY, JSON.stringify(ids));
  } catch {
    // ignore; reports stay for this session only
  }
}

/** Shows how long a letter took (or is planned to take) to travel. */
// A small arrow pointing north. The map rotates it to show the way the wind blows.
function windArrow(): ImageData | null {
  try {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 32;
    const g = c.getContext('2d');
    if (!g) return null;
    g.strokeStyle = '#2d6f86';
    g.lineWidth = 3;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(16, 28);
    g.lineTo(16, 6);
    g.moveTo(9, 13);
    g.lineTo(16, 5);
    g.lineTo(23, 13);
    g.stroke();
    return g.getImageData(0, 0, 32, 32);
  } catch {
    return null;
  }
}

function Stamp({ hours, label }: { hours: number; label?: string }) {
  return (
    <span className="stamp" title="Time in transit">
      ✉ {label ? `${label} ` : ''}
      {fmtHours(hours)}
    </span>
  );
}

function saveNodeId(id: number) {
  try {
    localStorage.setItem(STORAGE_KEY, String(id));
  } catch {
    // ignore; the app works without saving
  }
}

interface MarkerEntry {
  marker: maplibregl.Marker;
  el: HTMLButtonElement;
  tr: string;
}

/** Simple on-screen pen for handwritten letters. Sends a PNG data URL on pen-up. */
function DrawPad({ onChange }: { onChange: (url: string | undefined) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) {
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(0, 0, c.width, c.height);
    }
  }, []);

  function pos(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height };
  }

  function down(e: React.PointerEvent<HTMLCanvasElement>) {
    drawing.current = true;
    last.current = pos(e);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: React.PointerEvent<HTMLCanvasElement>) {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!drawing.current || !ctx || !last.current) return;
    const p = pos(e);
    ctx.strokeStyle = '#3b3128';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  }

  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    last.current = null;
    onChange(ref.current?.toDataURL('image/png'));
  }

  function clear() {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (c && ctx) {
      ctx.fillStyle = '#fffaf0';
      ctx.fillRect(0, 0, c.width, c.height);
    }
    onChange(undefined);
  }

  return (
    <div className="drawpad">
      <canvas
        ref={ref}
        width={640}
        height={400}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
      />
      <div className="row">
        <button className="ghost" onClick={clear}>
          Clear
        </button>
        <span className="meta">Draw or handwrite. Lifting the pen saves your letter.</span>
      </div>
    </div>
  );
}

/** A progress bar with the pigeon or sea scroll riding along it. */
function Ride({ pct, how }: { pct: number; how: Transport }) {
  const p = Math.max(0, Math.min(100, pct));
  return (
    <div className="ride" role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100}>
      <div className="bar">
        <div style={{ width: `${p}%` }} />
      </div>
      <span className={'rider ' + how} style={{ left: `${p}%` }} aria-hidden>
        {how === 'pigeon' ? '🕊️' : '📜'}
      </span>
      <span className="ride-end" aria-hidden>
        🏁
      </span>
    </div>
  );
}

/** A little moving picture for empty pages: a pigeon flying over waves and a bobbing sea scroll. */
function Scene() {
  return (
    <div className="scene" aria-hidden>
      <span className="scene-sun">☀️</span>
      <span className="scene-pigeon">🕊️</span>
      <span className="scene-scroll">📜</span>
      <div className="scene-sea" />
    </div>
  );
}

export default function App() {
  const [nodeId, setNodeId] = useState(loadNodeId);
  const me = NODES[nodeId];
  const meRef = useRef(me);
  meRef.current = me;
  const [regionQuery, setRegionQuery] = useState(me.label);
  const [locating, setLocating] = useState(false);
  // Signed in (only possible when the backend is configured): letters and clock come from the server.
  const [account, setAccount] = useState<Account | null>(null);
  const serverMode = BACKEND_ENABLED && account !== null;
  const serverRef = useRef(false);
  serverRef.current = serverMode;
  const claimedRef = useRef(new Set<string>());
  // Your own letters' text, read once from the server and kept here (the server returns it only to you).
  const ownBodiesRef = useRef(new Map<string, { text: string; drawing?: string }>());
  // Until the session is known we show "Checking sign-in…" rather than the sign-in card, so nothing flickers.
  const [authChecked, setAuthChecked] = useState(!BACKEND_ENABLED);
  const [signInEmail, setSignInEmail] = useState('');
  const [signingIn, setSigningIn] = useState<'idle' | 'sending' | 'sent' | 'checking'>('idle');
  const [signInCode, setSignInCode] = useState('');
  // With the backend on, nothing can be sent, received or kept without a Google sign-in.
  const needsSignIn = BACKEND_ENABLED && account === null;

  const [speed, setSpeed] = useState(1);
  const nowRef = useRef(Date.now());
  const [now, setNow] = useState(nowRef.current);
  const [letters, setLetters] = useState<Letter[]>(() =>
    BACKEND_ENABLED ? [] : seedLetters(nowRef.current, NODES[loadNodeId()]),
  );
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [chats, setChats] = useState<Record<string, ChatMsg[]>>({});
  const navigate = useNavigate();
  const location = useLocation();
  const tab = tabFromPath(location.pathname);
  const goTo = (t: Tab) => navigate(`/${t}`);
  const [showAll, setShowAll] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [compose, setCompose] = useState<Compose>('type');
  const [draft, setDraft] = useState('');
  const [drawing, setDrawing] = useState<string | undefined>(undefined);
  const [padKey, setPadKey] = useState(0);

  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyRoute, setReplyRoute] = useState<Transport | null>(null);
  const [chatFor, setChatFor] = useState<string | null>(null);
  const [chatText, setChatText] = useState('');

  const lastSpawnRef = useRef(Date.now());
  const [reports, setReports] = useState<string[]>(loadReports);
  const [notice, setNotice] = useState('');
  const [arrival, setArrival] = useState('');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [online, setOnline] = useState(true);
  const [penName, setPenNameState] = useState(() => readStore('seascroll.penName') ?? '');
  const setPenName = (v: string) => {
    setPenNameState(v);
    writeStore('seascroll.penName', v);
  };
  // The welcome guide shows once, on the first visit.
  const [guideStep, setGuideStep] = useState<number | null>(() => (readStore('seascroll.guideSeen') ? null : 0));
  const closeGuide = () => {
    setGuideStep(null);
    writeStore('seascroll.guideSeen', '1');
  };
  // The short "off it goes" animation after sending.
  const [launch, setLaunch] = useState<{ how: Transport; dest: string } | null>(null);
  useEffect(() => {
    if (!launch) return;
    const t = setTimeout(() => setLaunch(null), 2200);
    return () => clearTimeout(t);
  }, [launch]);
  const [mapReady, setMapReady] = useState(false);
  const [wind, setWind] = useState(false);
  const [windPoints, setWindPoints] = useState<WindPoint[]>([]);

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  const homeMarkerRef = useRef<maplibregl.Marker | null>(null);

  useEffect(() => {
    saveNodeId(nodeId);
    setRegionQuery(NODES[nodeId].label);
  }, [nodeId]);

  // Simulated clock: real time scaled by the chosen speed. With an account the clock is real time,
  // because the server checks departure times against the real clock.
  useEffect(() => {
    const id = setInterval(() => {
      nowRef.current = serverMode || speed === 1 ? Date.now() : nowRef.current + 200 * speed;
      setNow(nowRef.current);
    }, 200);
    return () => clearInterval(id);
  }, [speed, serverMode]);

  // Simulated senders keep posting letters.
  useEffect(() => {
    const id = setInterval(() => {
      if (serverRef.current || BACKEND_ENABLED) return;
      const t = nowRef.current;
      lastSpawnRef.current = Date.now();
      setLetters((ls) => [
        ...ls.filter((l) => l.owner === 'me' || statusOf(l, t) === 'travelling'),
        makeIncoming(meRef.current, t),
      ]);
    }, SPAWN_MS);
    return () => clearInterval(id);
  }, []);

  // Map.
  useEffect(() => {
    if (!mapEl.current) return;
    const map = new maplibregl.Map({
      container: mapEl.current,
      style: MAP_STYLE,
      center: [meRef.current.lng, meRef.current.lat],
      zoom: 1.6,
      attributionControl: { compact: true },
    });
    mapRef.current = map;
    map.on('load', () => {
      map.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'routes-pigeon',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 't'], 'pigeon'],
        paint: { 'line-color': '#3b3128', 'line-width': 1.6, 'line-dasharray': [2, 2] },
      });
      map.addLayer({
        id: 'routes-scroll',
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 't'], 'scroll'],
        paint: { 'line-color': '#2d6f86', 'line-width': 2.6 },
      });
      const arrow = windArrow();
      if (arrow && !map.hasImage('wind-arrow')) map.addImage('wind-arrow', arrow);
      map.addSource('wind', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
      map.addLayer({
        id: 'wind',
        type: 'symbol',
        source: 'wind',
        layout: {
          'icon-image': 'wind-arrow',
          'icon-rotate': ['get', 'dir'],
          'icon-rotation-alignment': 'map',
          'icon-size': ['get', 'size'],
          'icon-allow-overlap': true,
        },
        paint: { 'icon-opacity': 0.7 },
      });
      setMapReady(true);
    });
    return () => {
      map.remove();
      mapRef.current = null;
      markersRef.current.clear();
      homeMarkerRef.current = null;
      setMapReady(false);
    };
  }, []);

  // The map is hidden on the other pages, so it is measured again when Sky is shown.
  useEffect(() => {
    if (tab === 'sky') mapRef.current?.resize();
  }, [tab]);

  // Account. Signing in switches to live server data; signing out returns to the prototype.
  useEffect(() => {
    if (!BACKEND_ENABLED) return;
    // A failed Google sign-in returns here with the reason in the address bar. Show it once, then tidy the address.
    const oauthError = api.takeAuthError();
    if (oauthError) setNotice(`Sign-in did not work: ${oauthError}`);
    // In the Android app, the sign-in email's link opens the app and finishes sign-in here.
    void api.listenForAppSignIn((message) => {
      setSigningIn('idle');
      setNotice(`Sign-in did not work: ${message}. Send a new sign-in email and tap its link.`);
    });
    let cancelled = false;
    let off: (() => void) | undefined;
    api
      .onAuthChange((user) => {
        setAuthChecked(true);
        if (user) {
          setAccount({ id: user.id, name: (user.user_metadata?.full_name as string | undefined) || user.email || 'You' });
          return;
        }
        setAccount(null);
        setSigningIn('idle');
        setInbox([]);
        setChats({});
        claimedRef.current = new Set();
        ownBodiesRef.current = new Map();
        setLetters([]);
      })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else off = unsubscribe;
      })
      .catch(() => {
        setAuthChecked(true);
        setNotice('The backend is not reachable, so sign-in and live letters are unavailable right now.');
      });
    return () => {
      cancelled = true;
      off?.();
    };
  }, []);

  // While signed in: letters and inbox refresh every 15 seconds.
  useEffect(() => {
    if (!serverMode) return;
    void syncLetters();
    void syncInbox();
    const id = setInterval(() => void syncLetters(), 15000);
    return () => clearInterval(id);
  }, [serverMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // The profile keeps your pen name and region node only (never your exact position).
  useEffect(() => {
    if (!serverMode) return;
    const t = setTimeout(() => {
      api.saveProfile(penName.trim() || 'Anonymous', meRef.current.id).catch((e: Error) => {
        if (/postmaster/i.test(e.message)) setNotice('That pen name is reserved. Pick another one.');
      });
    }, 800);
    return () => clearTimeout(t);
  }, [serverMode, nodeId, penName]); // eslint-disable-line react-hooks/exhaustive-deps

  // Phone setup: status bar, back button (closes the open sheet first, then goes back a page), connection watch.
  const sheetOpenRef = useRef(false);
  sheetOpenRef.current = sheetOpen || guideStep !== null;
  useEffect(() => {
    void setupNative(() => {
      if (sheetOpenRef.current) {
        setSheetOpen(false);
        setGuideStep(null);
        return true;
      }
      if (window.location.pathname !== '/sky' && window.history.length > 1) {
        window.history.back();
        return true;
      }
      return false;
    });
    return watchOnline(setOnline);
  }, []);

  // Messages fade away on their own after a few seconds.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 6000);
    return () => clearTimeout(t);
  }, [notice]);


  // An open chat refreshes every 4 seconds.
  useEffect(() => {
    if (!serverMode || !chatFor) return;
    void loadChat(chatFor);
    const id = setInterval(() => void loadChat(chatFor), 4000);
    return () => clearInterval(id);
  }, [serverMode, chatFor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Home pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const ll: [number, number] = [me.lng, me.lat];
    if (!homeMarkerRef.current) {
      const el = document.createElement('div');
      el.className = 'home-pin';
      el.textContent = 'you';
      homeMarkerRef.current = new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map);
    } else {
      homeMarkerRef.current.setLngLat(ll);
    }
    map.flyTo({ center: ll, zoom: 2, duration: 900 });
  }, [nodeId, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- derived state ----
  const live = letters.filter((l) => statusOf(l, now) === 'travelling');
  const claimable = live.filter(
    (l) => l.owner === 'other' && !l.copiedByMe && haversineKm(me, positionOf(l, now)) <= RADIUS_KM,
  );
  const claimableIds = new Set(claimable.map((l) => l.id));
  const visible = showAll ? live : live.filter((l) => l.owner === 'me' || claimableIds.has(l.id));
  const selected = letters.find((l) => l.id === selectedId) ?? null;
  const mine = letters.filter((l) => l.owner === 'me').sort((a, b) => b.departAt - a.departAt);
  const visibleKey = visible.map((l) => l.id).join(',');
  const hasContent = compose === 'draw' ? !!drawing : draft.trim().length > 0;

  // When a new letter starts passing your region, say so (and buzz the phone).
  const seenNearbyRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = claimable.map((l) => l.id);
    if (seenNearbyRef.current === null) {
      seenNearbyRef.current = new Set(ids);
      return;
    }
    const fresh = claimable.filter((l) => !seenNearbyRef.current!.has(l.id));
    ids.forEach((id) => seenNearbyRef.current!.add(id));
    if (fresh.length === 0) return;
    const l = fresh[0];
    setArrival(`${icon(transportAt(l, nowRef.current))} A ${tname(transportAt(l, nowRef.current))} from ${l.originName} is passing ${me.name}!`);
    buzz('light');
  }, [claimable.map((l) => l.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!arrival) return;
    const t = setTimeout(() => setArrival(''), 5000);
    return () => clearTimeout(t);
  }, [arrival]);

  // Wind: fetched only when the overlay is switched on (cached for 30 minutes).
  useEffect(() => {
    if (!wind) return;
    const ctrl = new AbortController();
    fetchWind(ctrl.signal)
      .then(setWindPoints)
      .catch(() => {
        if (!ctrl.signal.aborted) setNotice('Wind data is not available right now.');
      });
    return () => ctrl.abort();
  }, [wind]);

  // Wind arrows point the way the air moves (the opposite of the bearing it blows from).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('wind') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const features = wind
      ? windPoints.map((p) => ({
          type: 'Feature' as const,
          properties: { dir: (p.fromDeg + 180) % 360, size: 0.45 + Math.min(p.speed, 60) / 60 * 0.75 },
          geometry: { type: 'Point' as const, coordinates: [normLng(p.lng), p.lat] },
        }))
      : [];
    src.setData({ type: 'FeatureCollection', features });
  }, [wind, windPoints, mapReady]);

  // Routes: one line per leg, pigeon legs dashed, sea legs solid.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const src = map.getSource('routes') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    const features = visible.flatMap((l) =>
      l.legs.map((leg) => ({
        type: 'Feature' as const,
        properties: { t: leg.transport },
        geometry: { type: 'LineString' as const, coordinates: legCoords(leg) },
      })),
    );
    src.setData({ type: 'FeatureCollection', features });
  }, [visibleKey, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Markers move every tick and switch icon when a pigeon hands over to a sea scroll.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const ids = new Set(visible.map((l) => l.id));
    for (const [id, entry] of markersRef.current) {
      if (!ids.has(id)) {
        entry.marker.remove();
        markersRef.current.delete(id);
      }
    }
    for (const l of visible) {
      const p = positionOf(l, now);
      const ll: [number, number] = [normLng(p.lng), p.lat];
      const tr = transportAt(l, now);
      let entry = markersRef.current.get(l.id);
      if (!entry) {
        const el = document.createElement('button');
        el.addEventListener('click', () => setSelectedId(l.id));
        entry = { marker: new maplibregl.Marker({ element: el }).setLngLat(ll).addTo(map), el, tr: '' };
        markersRef.current.set(l.id, entry);
      }
      // Pigeons flap between two frames; sea scrolls stay still.
      const frame = Math.floor(now / 300) % 2;
      const key = tr === 'pigeon' ? `pigeon${frame}` : 'scroll';
      if (entry.tr !== key) {
        entry.el.innerHTML = tr === 'pigeon' ? (frame ? PIGEON_SVG : PIGEON_UP_SVG) : SCROLL_SVG;
        entry.tr = key;
      }
      entry.el.className = 'marker ' + tr + (l.owner === 'me' ? ' mine' : '');
      entry.el.title = `${tname(tr)} · ${l.originName} → ${l.destName}`;
      entry.marker.setLngLat(ll);
    }
  }, [now, visibleKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- server sync (only with an account) ----
  async function syncLetters() {
    try {
      const rows = await api.listLetters();
      const nodeMap = new Map(NODES.map((n) => [n.id, n] as const));
      const fresh = rows
        .map((r) => rowToLetter(r, nodeMap, claimedRef.current))
        .filter((l): l is Letter => l !== null);
      // Your own letters come back without their text. Read it once per letter and keep it.
      const unread = fresh.filter((l) => l.owner === 'me' && !ownBodiesRef.current.has(l.id)).map((l) => l.id);
      if (unread.length > 0) {
        try {
          for (const b of await api.bodiesFor(unread)) {
            ownBodiesRef.current.set(b.letter_id, { text: b.body, drawing: b.drawing ?? undefined });
          }
        } catch {
          // Tried again on the next refresh.
        }
      }
      const withText = fresh.map((l) => {
        const own = l.owner === 'me' ? ownBodiesRef.current.get(l.id) : undefined;
        return own ? { ...l, text: own.text, drawing: own.drawing } : l;
      });
      const freshIds = new Set(withText.map((l) => l.id));
      // A letter just sent may be missing from a list fetched a moment earlier, so keep it for a minute.
      setLetters((ls) => [
        ...withText,
        ...ls.filter((l) => l.owner === 'me' && !freshIds.has(l.id) && Date.now() - l.departAt < 60_000),
      ]);
    } catch {
      setNotice('Could not refresh letters. Showing the last update.');
    }
  }

  async function syncInbox() {
    try {
      const rows = await api.fetchInbox();
      claimedRef.current = new Set(rows.map((r) => r.letter_id));
      setInbox(
        rows.map(
          (r): InboxItem => ({
            id: r.letter_id,
            text: r.body,
            fromOwner: 'other',
            fromName: r.sender_name,
            originId: r.origin_node,
            regionId: r.region_node ?? undefined,
            transport: r.transport,
            tripHours: r.trip_seconds / 3600,
            mode: r.mode,
            drawing: r.drawing ?? undefined,
            chain: r.chain,
          }),
        ),
      );
    } catch {
      setNotice('Could not load your inbox right now.');
    }
  }

  async function loadChat(id: string) {
    try {
      const rows = await api.listChat(id);
      setChats((c) => ({ ...c, [id]: rows.map((r): ChatMsg => ({ from: r.is_mine ? 'me' : 'them', text: r.body })) }));
    } catch {
      // Keep what is already on screen.
    }
  }

  // With an account a letter is saved on the server first; it only appears once the server accepts it.
  async function publish(l: Letter): Promise<Letter | null> {
    try {
      const id = await api.createLetter({
        originId: l.originId,
        destId: l.destId,
        legs: l.legs,
        departAt: l.departAt,
        arriveAt: l.arriveAt,
        body: l.text,
        drawing: l.drawing ?? null,
        chain: l.chain ?? 0,
      });
      return { ...l, id };
    } catch (e) {
      const reason = (e as Error).message as keyof typeof SEND_MESSAGES;
      setNotice(SEND_MESSAGES[reason] ?? SEND_MESSAGES.unknown);
      return null;
    }
  }

  // ---- actions ----
  function signIn() {
    api.signInWithGoogle().catch((e: Error) => setNotice(`Sign-in did not start: ${e.message}`));
  }

  function checkSignInCode(e: React.FormEvent) {
    e.preventDefault();
    const code = signInCode.replace(/\s/g, '');
    if (!/^\d{6,10}$/.test(code)) {
      setNotice('The code is the number in the sign-in email.');
      return;
    }
    setSigningIn('checking');
    api.verifyEmailCode(signInEmail.trim(), code).catch((err: Error) => {
      setSigningIn('sent');
      setNotice(
        /expired|invalid/i.test(err.message)
          ? 'That code is wrong or has expired. Check the newest email, or send a new one.'
          : `Sign-in did not work: ${err.message}`,
      );
    });
  }

  function sendSignInLink(e: React.FormEvent) {
    e.preventDefault();
    const email = signInEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setNotice('That does not look like an email address.');
      return;
    }
    setSigningIn('sending');
    api
      .signInWithEmail(email)
      .then(() => {
        setSignInCode('');
        setSigningIn('sent');
      })
      .catch((err: Error) => {
        setSigningIn('idle');
        setNotice(
          /rate limit|seconds/i.test(err.message)
            ? 'Too many sign-in emails just now. Wait a minute and try again.'
            : `The sign-in email could not be sent: ${err.message}`,
        );
      });
  }

  function locate() {
    if (!navigator.geolocation) {
      setNotice('This browser cannot share location. Pick your region from the box instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Only the nearest node is kept. The exact coordinates are dropped here.
        const { node } = nearestNode({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setNodeId(node.id);
        setLocating(false);
        setNotice(`Your region is now ${node.label}. Your exact position was not saved.`);
      },
      () => {
        setLocating(false);
        setNotice('Location was blocked. Pick your region from the box instead.');
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 },
    );
  }

  function chooseRegion(query: string) {
    setRegionQuery(query);
    const match = NODES.find((n) => n.label.toLowerCase() === query.trim().toLowerCase());
    if (match) setNodeId(match.id);
  }

  async function redeem(l: Letter, mode: 'kept' | 'copy') {
    if (needsSignIn) {
      setNotice(CLAIM_MESSAGES.not_signed_in);
      return;
    }
    if (serverMode) {
      const res = await api.claimLetter(l.id, mode, meRef.current.id);
      if (!res.ok) {
        setNotice(CLAIM_MESSAGES[res.reason]);
        void syncLetters();
        return;
      }
      claimedRef.current.add(l.id);
      buzz('success');
      await Promise.all([syncInbox(), syncLetters()]);
      setNotice(
        mode === 'kept'
          ? 'You kept the letter. You can now chat with the sender.'
          : 'You took a copy. The letter keeps travelling, and you can re-release yours.',
      );
      goTo('inbox');
      return;
    }
    const t = nowRef.current;
    const item: InboxItem = {
      id: uid(),
      text: l.text,
      fromOwner: l.owner,
      fromName: l.senderName,
      originId: l.originId,
      regionId: meRef.current.id,
      transport: transportAt(l, t),
      tripHours: (t - l.departAt) / H,
      mode,
      drawing: l.drawing,
      chain: l.chain ?? 0,
    };
    buzz('success');
    setInbox((i) => [item, ...i]);
    setLetters((ls) =>
      ls.map((x) => (x.id !== l.id ? x : mode === 'kept' ? { ...x, stoppedAt: t } : { ...x, copiedByMe: true })),
    );
    setNotice(
      mode === 'kept'
        ? `You kept the ${tname(item.transport)}. You can now chat with the sender.`
        : `You took a copy. The ${tname(item.transport)} keeps travelling, and you can re-release yours.`,
    );
    goTo('inbox');
  }

  function send(mode: Transport) {
    if (needsSignIn) {
      setNotice(SEND_MESSAGES.not_signed_in);
      return;
    }
    if (!hasContent) {
      setNotice(compose === 'draw' ? 'Draw something first.' : 'Write something first.');
      return;
    }
    const l = sendLetter({
      owner: 'me',
      senderName: 'You',
      text: compose === 'type' ? draft.trim() : '',
      drawing: compose === 'draw' ? drawing : undefined,
      origin: meRef.current,
      mode,
      departAt: nowRef.current,
    });
    if (!l) {
      setNotice('No route fits in 7 days from here. Try again, or change your region.');
      return;
    }
    const done = () => {
      setDraft('');
      setDrawing(undefined);
      setPadKey((k) => k + 1);
      goTo('sent');
      setLaunch({ how: mode, dest: l.destName });
      buzz('success');
      void remindOnArrival(l.id, l.destName, l.arriveAt, mode === 'pigeon' ? 'letter' : 'sea scroll');
      const handover = l.legs[0].transport === 'pigeon' && l.legs.some((g) => g.transport === 'scroll');
      setNotice(
        handover
          ? `The pigeon will carry it to the coast, then it becomes a sea scroll. Heading to ${l.destName}.`
          : `Sent by ${tname(mode)} toward ${l.destName}.`,
      );
    };
    if (serverMode) {
      void publish(l).then((saved) => {
        if (!saved) return;
        setLetters((ls) => [...ls, saved]);
        done();
      });
      return;
    }
    setLetters((ls) => [...ls, l]);
    done();
  }

  function rerelease(item: InboxItem, mode: Transport) {
    if (needsSignIn) {
      setNotice(SEND_MESSAGES.not_signed_in);
      return;
    }
    const l = sendLetter({
      owner: 'me',
      senderName: 'You',
      text: item.text,
      drawing: item.drawing,
      chain: item.chain + 1,
      origin: meRef.current,
      mode,
      departAt: nowRef.current,
    });
    if (!l) {
      setNotice('No route fits in 7 days from here. Try again.');
      return;
    }
    if (serverMode) {
      void publish(l).then((saved) => {
        if (!saved) return;
        setLetters((ls) => [...ls, saved]);
        goTo('sent');
        setNotice(`Re-released. It is heading to ${l.destName} for someone new to find.`);
      });
      return;
    }
    setLetters((ls) => [...ls, l]);
    goTo('sent');
    setNotice(`Re-released. It is heading to ${l.destName} for someone new to find.`);
  }

  function reportLetter(id: string) {
    const next = reports.includes(id) ? reports : [...reports, id];
    setReports(next);
    saveReports(next);
    if (serverMode) {
      api.reportLetter(id, 'Reported in the app').catch(() => undefined);
      setNotice('Thanks, reported. The report has been sent for review.');
      return;
    }
    setNotice('Thanks, reported. In this prototype reports are saved on this device only.');
  }

  function sendChat(id: string) {
    const text = chatText.trim();
    if (!text) return;
    if (needsSignIn) {
      setNotice('Sign in with Google to chat.');
      return;
    }
    if (serverMode) {
      setChatText('');
      api
        .sendChatMessage(id, text)
        .then(() => loadChat(id))
        .catch(() => setNotice('That message was not sent. A letter has to be kept before you can chat.'));
      return;
    }
    setChats((c) => ({ ...c, [id]: [...(c[id] ?? []), { from: 'me', text }] }));
    setChatText('');
    // The simulated sender answers a few seconds later, labelled as simulated.
    setTimeout(() => {
      setChats((c) => ({ ...c, [id]: [...(c[id] ?? []), { from: 'them', text: makeChatLine() }] }));
    }, 4000);
  }

  function regionOf(item: InboxItem) {
    return item.regionId !== undefined ? NODES[item.regionId] ?? meRef.current : meRef.current;
  }

  function sendReply(item: InboxItem, tr: Transport) {
    if (needsSignIn) {
      setNotice(REPLY_MESSAGES.not_signed_in);
      return;
    }
    const origin = NODES[item.originId];
    const from = regionOf(item);
    const legs = planLegs(from, origin, tr, true);
    if (!legs) return;
    const reply = buildLetter({
      owner: 'me',
      senderName: 'You',
      text: replyText.trim(),
      origin: from,
      dest: origin,
      legs,
      departAt: nowRef.current,
    });
    const done = () => {
      setReplyFor(null);
      setReplyText('');
      setReplyRoute(null);
      goTo('sent');
      setNotice(`Reply sent by ${tname(tr)}. It should take about ${fmtHours(totalHours(legs))}.`);
    };
    if (serverMode) {
      api
        .sendReply({
          inReplyTo: item.id,
          originId: from.id,
          destId: origin.id,
          legs: reply.legs,
          departAt: reply.departAt,
          arriveAt: reply.arriveAt,
          body: reply.text,
          drawing: null,
        })
        .then((id) => {
          setLetters((ls) => [...ls, { ...reply, id }]);
          done();
        })
        .catch((e: Error) => setNotice(REPLY_MESSAGES[e.message as api.ReplyReason] ?? REPLY_MESSAGES.unknown));
      return;
    }
    setLetters((ls) => [...ls, reply]);
    done();
  }

  // ---- render helpers ----
  const signInPrompt = (
    <div className="empty signin">
      <Scene />
      <p>Sign in to send letters, receive them, and keep or copy the ones that pass you.</p>
      {signingIn === 'sent' || signingIn === 'checking' ? (
        <>
          <p>
            A sign-in email is on its way to <strong>{signInEmail.trim()}</strong>.{' '}
            {IS_APP
              ? 'Open it on this phone and tap the link. It brings you back here, signed in.'
              : 'Open its link in this same browser.'}
          </p>
          {EMAIL_CODE && (
            <form className="signin-form" onSubmit={checkSignInCode}>
              <label>
                Or type the code from the email
                <input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  value={signInCode}
                  onChange={(e) => setSignInCode(e.target.value)}
                  placeholder="123456"
                />
              </label>
              <button type="submit" disabled={signingIn === 'checking'}>
                {signingIn === 'checking' ? 'Checking…' : 'Sign in'}
              </button>
            </form>
          )}
          <p className="meta">No email after a minute? Check spam, or send it again.</p>
          <button className="ghost" onClick={() => setSigningIn('idle')}>
            Use a different email or send again
          </button>
        </>
      ) : (
        <form className="signin-form" onSubmit={sendSignInLink}>
          <label>
            Your email
            <input
              type="email"
              autoComplete="email"
              required
              value={signInEmail}
              onChange={(e) => setSignInEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </label>
          <button type="submit" disabled={signingIn === 'sending'}>
            {signingIn === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
          </button>
        </form>
      )}
      {GOOGLE_SIGNIN && (
        <button className="ghost" onClick={signIn}>
          Sign in with Google
        </button>
      )}
      <p className="meta">Letters travel through the server. Nothing is kept on this device alone.</p>
    </div>
  );

  function renderReply(item: InboxItem) {
    const origin = NODES[item.originId];
    const from = regionOf(item);
    const windowH = item.tripHours / 3;
    const routes = (['pigeon', 'scroll'] as Transport[])
      .map((tr) => {
        const legs = planLegs(from, origin, tr, true);
        const hours = legs ? totalHours(legs) : null;
        return { tr, legs, hours, fits: hours !== null && hours <= windowH };
      })
      .filter((r) => r.legs !== null);
    const fitting = routes.filter((r) => r.fits).sort((a, b) => (a.hours ?? 0) - (b.hours ?? 0));
    const chosen = fitting.find((r) => r.tr === replyRoute) ?? fitting[0] ?? null;

    return (
      <div className="reply">
        <p className="meta">
          You have {fmtHours(windowH)} to reply (a third of the {fmtHours(item.tripHours)} it took to reach you).
        </p>
        <textarea
          rows={5}
          value={replyText}
          placeholder="Write your reply…"
          onChange={(e) => setReplyText(e.target.value)}
        />
        <div className="chips">
          {routes.map((r) => (
            <button
              key={r.tr}
              className={'chip' + (chosen?.tr === r.tr ? ' on' : '') + (r.fits ? '' : ' no')}
              disabled={!r.fits}
              onClick={() => setReplyRoute(r.tr)}
            >
              {icon(r.tr)} {tname(r.tr)} · {fmtHours(r.hours ?? 0)} {r.fits ? '✓' : '✗ too slow'}
            </button>
          ))}
        </div>
        {!me.coastal && <p className="meta">Sea scroll is only available from a coastal city.</p>}
        {fitting.length === 0 && (
          <p className="meta too-slow">
            No route fits this window. Try a faster letter, or a sender closer to you.
          </p>
        )}
        <div className="row">
          <button disabled={!chosen || !replyText.trim()} onClick={() => chosen && sendReply(item, chosen.tr)}>
            Send reply{chosen ? ` by ${tname(chosen.tr)}` : ''}
          </button>
        </div>
      </div>
    );
  }

  function renderChat(id: string) {
    const msgs = chats[id] ?? [];
    return (
      <div className="chat">
        <p className="who">
          {serverMode ? 'Chat with the other person' : 'Chat with the sender · simulated sender (prototype)'}
        </p>
        <div className="chat-log">
          {msgs.length === 0 && (
            <p className="meta">{serverMode ? 'Say hello.' : 'Say hello. Replies are simulated in this prototype.'}</p>
          )}
          {msgs.map((m, i) => (
            <p key={i} className={'bubble ' + (m.from === 'me' ? 'mine' : 'theirs')}>
              {m.text}
            </p>
          ))}
        </div>
        <div className="row">
          <input
            className="chat-input"
            value={chatText}
            placeholder="Type a message…"
            onChange={(e) => setChatText(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && sendChat(id)}
          />
          <button onClick={() => sendChat(id)} disabled={!chatText.trim()}>
            Send
          </button>
        </div>
      </div>
    );
  }

  const skyPage = (
    <>
      <h2>Passing {me.name}</h2>
      <label className="toggle">
        <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
        Show all letters in the air ({live.length})
      </label>
      {claimable.length === 0 && (
        <div className="empty">
          <Scene />
          <p>Nothing is passing {me.name} right now.</p>
          {BACKEND_ENABLED ? (
            <p className="meta">Letters appear here as real ones travel past you.</p>
          ) : (
            <p className="meta">
              A new letter is due in about{' '}
              {Math.max(0, Math.ceil((SPAWN_MS - (Date.now() - lastSpawnRef.current)) / 1000))}s.
            </p>
          )}
        </div>
      )}
      {claimable.map((l) => (
        <article className="card reveal" key={l.id}>
          <p className="who">
            {icon(transportAt(l, now))} {tname(transportAt(l, now))} from {l.originName} · {l.senderName}
            {(l.chain ?? 0) > 0 && ` · passed on ${l.chain}×`}
          </p>
          {l.drawing && <img className="letter-img" src={l.drawing} alt="Handwritten letter" />}
          {l.text && (
            <p className="letter">
              {l.text.slice(0, 160)}
              {l.text.length > 160 ? '…' : ''}
            </p>
          )}
          {serverMode && !l.text && !l.drawing && <p className="meta">Sealed. Keep or copy it to read it.</p>}
          <div className="row">
            <button onClick={() => redeem(l, 'kept')}>Keep it (stops its travel)</button>
            <button className="ghost" onClick={() => redeem(l, 'copy')}>
              Take a copy (it goes on)
            </button>
            <button className="ghost" onClick={() => reportLetter(l.id)} disabled={reports.includes(l.id)}>
              {reports.includes(l.id) ? 'Reported' : '⚑ Report'}
            </button>
          </div>
        </article>
      ))}

      <h2>{showAll ? 'All letters in the air' : 'Shown on the map'}</h2>
      {visible.length === 0 && <p>No letters to show.</p>}
      {visible.map((l) => (
        <button
          key={l.id}
          className={'ghost wide' + (selectedId === l.id ? ' on' : '')}
          onClick={() => setSelectedId(l.id)}
        >
          {icon(transportAt(l, now))} {l.owner === 'me' ? 'Yours' : serverMode ? 'Someone' : 'Simulated'} · {l.originName} →{' '}
          {l.destName} · {Math.round(progressOf(l, now) * 100)}%
        </button>
      ))}

      {selected && statusOf(selected, now) === 'travelling' && (
        <article className="card">
          <p className="who">
            {icon(transportAt(selected, now))} {tname(transportAt(selected, now))} ·{' '}
            {selected.owner === 'me' ? 'yours' : serverMode ? 'a stranger' : 'simulated sender'}
          </p>
          <p className="meta">
            {selected.originName} → {selected.destName}
          </p>
          <p className="meta">
            {selected.legs.length} leg{selected.legs.length > 1 ? 's' : ''} · about{' '}
            {Math.round(haversineKm(selected.origin, selected.dest))} km straight-line
          </p>
          <Ride pct={progressOf(selected, now) * 100} how={transportAt(selected, now)} />
          <p className="meta">Arrives in {fmtDuration(selected.arriveAt - now)}</p>
        </article>
      )}
    </>
  );

  const writePage = (
    <>
      <h2>Write a letter</h2>
      <div className="chips">
        <button className={'chip' + (compose === 'type' ? ' on' : '')} onClick={() => setCompose('type')}>
          ⌨️ Type
        </button>
        <button className={'chip' + (compose === 'draw' ? ' on' : '')} onClick={() => setCompose('draw')}>
          ✍️ Handwrite
        </button>
      </div>
      {compose === 'type' ? (
        <textarea rows={10} value={draft} placeholder="Dear stranger…" onChange={(e) => setDraft(e.target.value)} />
      ) : (
        <DrawPad key={padKey} onChange={setDrawing} />
      )}
      <div className="row">
        <button onClick={() => send('pigeon')} disabled={!hasContent}>
          🕊️ Tie to a pigeon
        </button>
        <button onClick={() => send('scroll')} disabled={!hasContent || !me.coastal}>
          📜 Set on a sea scroll
        </button>
      </div>
      {!me.coastal && (
        <p className="disabled-hint">
          Sea scrolls can only be set off from a coastal city. A pigeon will fly to the coast first and then hand over.
        </p>
      )}
      <p className="meta">
        Destinations are random. Trips last at most 7 days. Sea routes follow the water on a coarse grid. Speeds are fixed ranges, not live wind or currents.
      </p>
    </>
  );

  const inboxPage = (
    <>
      <h2>Inbox</h2>
      {inbox.length === 0 && (
        <div className="empty">
          <Scene />
          <p>No letters yet.</p>
          <p className="meta">When a letter passes {me.name}, keep or copy it from the Sky page and it lands here.</p>
          <button onClick={() => goTo('sky')}>🕊️ Look at the sky</button>
        </div>
      )}
      {inbox.map((item) => (
        <article className="card reveal" key={item.id}>
          <p className="who">
            {icon(item.transport)} {item.fromName} · from {NODES[item.originId].label}
            {item.chain > 0 && ` · passed on ${item.chain}×`}
          </p>
          {item.drawing && <img className="letter-img" src={item.drawing} alt="Handwritten letter" />}
          {item.text && <p className="letter bodytext">{item.text}</p>}
          <p className="meta">
            <Stamp hours={item.tripHours} label="took" /> · {item.mode === 'kept' ? 'kept' : 'copy'}
          </p>
          <div className="row">
            <button
              className="ghost"
              onClick={() => {
                setReplyFor(replyFor === item.id ? null : item.id);
                setReplyText('');
                setReplyRoute(null);
              }}
            >
              {replyFor === item.id ? 'Close reply' : 'Reply'}
            </button>
            {item.mode === 'kept' && (
              <button className="ghost" onClick={() => setChatFor(chatFor === item.id ? null : item.id)}>
                {chatFor === item.id ? 'Close chat' : '💬 Chat'}
              </button>
            )}
            <button className="ghost" onClick={() => rerelease(item, 'pigeon')}>
              🕊️ Re-release
            </button>
            {me.coastal && (
              <button className="ghost" onClick={() => rerelease(item, 'scroll')}>
                📜 Re-release by sea
              </button>
            )}
          </div>
          {replyFor === item.id && renderReply(item)}
          {chatFor === item.id && renderChat(item.id)}
        </article>
      ))}
    </>
  );

  const sentPage = (
    <>
      <h2>Sent</h2>
      {mine.length === 0 && (
        <div className="empty">
          <Scene />
          <p>You have not sent anything yet.</p>
          <p className="meta">Write to a stranger. A pigeon or a sea scroll carries it somewhere new.</p>
          <button onClick={() => goTo('write')}>✍️ Write a letter</button>
        </div>
      )}
      {mine.map((l) => {
        const st = statusOf(l, now);
        return (
          <article className="card" key={l.id}>
            <p className="who">
              {icon(transportAt(l, now))} {l.originName} → {l.destName}
              {(l.chain ?? 0) > 0 && ` · re-released ${l.chain}×`}
            </p>
            {l.drawing && <img className="letter-img" src={l.drawing} alt="Handwritten letter" />}
            {l.text && (
              <p className="letter">
                {l.text.slice(0, 120)}
                {l.text.length > 120 ? '…' : ''}
              </p>
            )}
            <Stamp hours={(l.arriveAt - l.departAt) / H} label="planned" />
            {st === 'travelling' && (
              <>
                <Ride pct={progressOf(l, now) * 100} how={transportAt(l, now)} />
                <p className="meta">Arrives in {fmtDuration(l.arriveAt - now)}</p>
              </>
            )}
            {st === 'arrived' && <p className="meta">Arrived at {l.destName}. Nobody has claimed it.</p>}
            {st === 'stopped' && <p className="meta">Someone kept this letter.</p>}
            {st === 'stopped' && serverMode && (
              <>
                <button className="ghost" onClick={() => setChatFor(chatFor === l.id ? null : l.id)}>
                  {chatFor === l.id ? 'Close chat' : '💬 Chat with the keeper'}
                </button>
                {chatFor === l.id && renderChat(l.id)}
              </>
            )}
          </article>
        );
      })}
    </>
  );

  const accountName = account?.name ?? '';
  return (
    <div className={'app page-' + tab + (IS_APP ? ' native' : '')}>
      <header className="top doodle">
        <div className="brand">
          <Logo height={44} />
          <div>
            <h1>Sea Scroll</h1>
            <p className="tag">letters on the wind and the waves</p>
          </div>
        </div>
        <button className="region-chip ghost" onClick={() => setSheetOpen((o) => !o)} aria-expanded={sheetOpen}>
          📍 {me.name} <span aria-hidden>{sheetOpen ? '▴' : '▾'}</span>
        </button>
        <div className="waves" aria-hidden />
      </header>

      {sheetOpen && (
        <section className="sheet doodle" aria-label="Your settings">
          <label>
            Your region
            <input
              className="region-input"
              list="node-list"
              value={regionQuery}
              onChange={(e) => chooseRegion(e.target.value)}
              placeholder="Search a city…"
            />
            <datalist id="node-list">
              {NODES.map((n) => (
                <option key={n.id} value={n.label} />
              ))}
            </datalist>
          </label>
          <button onClick={locate} disabled={locating}>
            {locating ? 'Finding you…' : '📍 Use my location'}
          </button>
          {serverMode && (
            <label>
              Your pen name (shown on your letters)
              <input
                className="region-input"
                value={penName}
                maxLength={40}
                placeholder="Anonymous"
                onChange={(e) => setPenName(e.target.value)}
              />
            </label>
          )}
          {DEV_TOOLS && (
            <label>
              Clock speed
              <select value={speed} disabled={serverMode} onChange={(e) => setSpeed(Number(e.target.value))}>
                {SPEED_STEPS.map((s) => (
                  <option key={s} value={s}>
                    {s === 1 ? 'real time' : `${s}×`}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="row between">
            {BACKEND_ENABLED && account ? (
              <>
                <span className="meta">Signed in as {accountName}</span>
                <button className="ghost" onClick={() => void api.signOut()}>
                  Sign out
                </button>
              </>
            ) : (
              <span className="meta">{BACKEND_ENABLED ? 'Not signed in' : 'Prototype: letters stay on this device'}</span>
            )}
          </div>
          <div className="row between">
            <button className="ghost" onClick={() => setGuideStep(0)}>
              ❓ How it works
            </button>
            <button onClick={() => setSheetOpen(false)}>Done</button>
          </div>
        </section>
      )}

      <nav className="pages" aria-label="Pages">
        {TABS.map(([key, label, emoji]) => (
          <NavLink key={key} to={`/${key}`} onClick={() => buzz('light')}>
            <span className="tab-icon" aria-hidden>
              {emoji}
            </span>
            <span className="tab-label">{label}</span>
            {key === 'sky' && claimable.length > 0 && <span className="badge">{claimable.length}</span>}
          </NavLink>
        ))}
      </nav>

      {!online && <p className="offline">You are offline. Letters will move again when you reconnect.</p>}

      <main className={'layout' + (tab === 'sky' ? '' : ' no-map')}>
        <section className="map-wrap doodle">
          <div ref={mapEl} className="map" />
          <div className="clouds" aria-hidden>
            <span>☁️</span>
            <span>☁️</span>
            <span>☁️</span>
          </div>
          <div className="clock">
            {new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · {visible.length} in the air
          </div>
          <label className="wind-toggle">
            <input type="checkbox" checked={wind} onChange={(e) => setWind(e.target.checked)} />
            Wind
          </label>
          <div className="legend">
            🕊️ pigeon · <span className="scroll-dot">📜 sea scroll</span> · 🟥 you
          </div>
        </section>

        <section className="panel doodle">
          {needsSignIn ? (
            authChecked ? (
              signInPrompt
            ) : (
              <p className="meta">Checking sign-in…</p>
            )
          ) : (
            <div className="page-anim" key={tab}>
              <Routes>
                <Route path="/" element={<Navigate to="/sky" replace />} />
                <Route path="/sky" element={skyPage} />
                <Route path="/write" element={writePage} />
                <Route path="/inbox" element={inboxPage} />
                <Route path="/sent" element={sentPage} />
                <Route path="*" element={<Navigate to="/sky" replace />} />
              </Routes>
            </div>
          )}
        </section>
      </main>

      <div className="toasts" aria-live="polite">
        {arrival && (
          <button className="toast arrival" onClick={() => { setArrival(''); goTo('sky'); }}>
            {arrival}
          </button>
        )}
        {notice && (
          <button className="toast" onClick={() => setNotice('')}>
            {notice}
          </button>
        )}
      </div>

      {launch && (
        <div className="launch" aria-live="polite">
          <div className="launch-sky">
            <span className={'launch-flyer ' + launch.how}>{launch.how === 'pigeon' ? '🕊️' : '📜'}</span>
          </div>
          <p>Off it goes to {launch.dest}!</p>
        </div>
      )}

      {guideStep !== null && (
        <div className="guide-backdrop" role="dialog" aria-modal="true" aria-label="How Sea Scroll works">
          <div className="guide doodle" key={guideStep}>
            <p className="guide-art">{GUIDE[guideStep].art}</p>
            <h2>{GUIDE[guideStep].title}</h2>
            <p>{GUIDE[guideStep].text}</p>
            <div className="dots" aria-hidden>
              {GUIDE.map((_, i) => (
                <span key={i} className={i === guideStep ? 'on' : ''} />
              ))}
            </div>
            <div className="row between">
              <button className="ghost" onClick={closeGuide}>
                Skip
              </button>
              <button
                onClick={() => (guideStep < GUIDE.length - 1 ? setGuideStep(guideStep + 1) : closeGuide())}
              >
                {guideStep < GUIDE.length - 1 ? 'Next' : 'Start writing'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
