import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  motion,
  AnimatePresence,
  useMotionValue,
  useSpring,
  useTransform,
  animate,
} from 'framer-motion';
import {
  Compass,
  X,
  LayoutDashboard,
  MessageSquare,
  Users,
  BarChart3,
  ClipboardList,
  Share2,
  Search,
  PanelLeft,
  PanelLeftClose,
  RotateCw,
  ArrowRight,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

const ORB_POS_KEY = 'radial-orb-pos';
const ORB_DOCK_KEY = 'radial-orb-dock';
const VISIBLE_HALF_DEG = 44; // Shows 4 crisp, airy buttons across an ~88° arc
const FADE_END_DEG = 70; // Smoothly fades out past the visible arc edges

const WHEEL_PRIORITY_PATHS = [
  '/app/dashboard',
  '/app/conversations',
  '/app/contacts',
  '/app/analytics',
  '/app/telegram/form-bot',
  '/app/leads',
  '/app/deals',
  '/app/campaigns',
  '/app/broadcast',
  '/app/social-hub',
  '/app/agents',
  '/app/flow-builder',
  '/app/templates',
  '/app/settings',
];

const SHORT_LABELS = {
  'Live Inbox': 'Inbox',
  'Deals Pipeline': 'Deals',
  'Form Bot': 'Forms',
  'Social Hub': 'Social',
  'My AI Team': 'AI Team',
  'Chat Flows': 'Flows',
  'Auto-Replies': 'Replies',
  'Broadcasts': 'Broadcast',
};

const ICON_COLORS = {
  '/app/dashboard': 'text-orange-500',
  '/app/conversations': 'text-emerald-500',
  '/app/contacts': 'text-indigo-500',
  '/app/analytics': 'text-sky-500',
  '/app/telegram/form-bot': 'text-[#FF6A00]',
  '/app/leads': 'text-violet-500',
  '/app/deals': 'text-teal-500',
  '/app/campaigns': 'text-rose-500',
  '/app/broadcast': 'text-cyan-500',
  '/app/social-hub': 'text-pink-500',
  '/app/agents': 'text-fuchsia-500',
  '/app/flow-builder': 'text-lime-500',
  '/app/templates': 'text-amber-500',
  '/app/settings': 'text-slate-400',
};

function wrapAngleDeg(deg) {
  return ((((deg) % 360) + 540) % 360) - 180;
}

function getViewportSize() {
  if (typeof window === 'undefined') return { w: 1280, h: 720 };
  return { w: window.innerWidth, h: window.innerHeight };
}

function getBounds(vw, vh, isMobile) {
  const size = isMobile ? 48 : 56;
  const edgeX = isMobile ? 6 : 10; // Hugs screen edge cleanly like AssistiveTouch
  const topPad = 12;
  const bottomPad = isMobile ? 16 : 12; // Full screen bounce freedom without bottom bar
  return {
    size,
    minX: edgeX,
    maxX: Math.max(edgeX, vw - size - edgeX),
    minY: topPad,
    maxY: Math.max(topPad, vh - size - bottomPad),
  };
}

function clampOrbPos(pos, vw, vh, isMobile) {
  const b = getBounds(vw, vh, isMobile);
  return {
    x: Math.min(b.maxX, Math.max(b.minX, pos.x)),
    y: Math.min(b.maxY, Math.max(b.minY, pos.y)),
  };
}

function computeCarromPreview(ax, ay, dx, dy, length, bounds, size) {
  const half = size / 2;
  const minX = bounds.minX + half;
  const maxX = bounds.maxX + half;
  const minY = bounds.minY + half;
  const maxY = bounds.maxY + half;

  let tHit = Infinity;
  let hitAxis = null;
  if (dx > 0.001) {
    const t = (maxX - ax) / dx;
    if (t > 0 && t < tHit) { tHit = t; hitAxis = 'x'; }
  } else if (dx < -0.001) {
    const t = (minX - ax) / dx;
    if (t > 0 && t < tHit) { tHit = t; hitAxis = 'x'; }
  }
  if (dy > 0.001) {
    const t = (maxY - ay) / dy;
    if (t > 0 && t < tHit) { tHit = t; hitAxis = 'y'; }
  } else if (dy < -0.001) {
    const t = (minY - ay) / dy;
    if (t > 0 && t < tHit) { tHit = t; hitAxis = 'y'; }
  }

  if (tHit >= length || !hitAxis) {
    return {
      hasBounce: false,
      x1: ax,
      y1: ay,
      x2: ax + dx * length,
      y2: ay + dy * length,
      bx: 0,
      by: 0,
    };
  }

  const hx = ax + dx * tHit;
  const hy = ay + dy * tHit;
  const remain = Math.min(length - tHit, 220);
  const rdx = hitAxis === 'x' ? -dx : dx;
  const rdy = hitAxis === 'y' ? -dy : dy;
  return {
    hasBounce: true,
    x1: ax,
    y1: ay,
    x2: hx,
    y2: hy,
    bx: hx + rdx * remain,
    by: hy + rdy * remain,
  };
}

const SKIP_HIT_TAGS = new Set(['html', 'body', 'main', 'header', 'aside', 'nav', 'script', 'style']);
const PREFERRED_HIT_TAGS = new Set([
  'button',
  'a',
  'input',
  'select',
  'textarea',
  'article',
  'li',
  'tr',
  'h1',
  'h2',
  'h3',
  'img',
]);

function findCarromHitTarget(cx, cy, hubEl, vw, vh) {
  if (typeof document === 'undefined' || !document.elementsFromPoint) return null;
  const stack = document.elementsFromPoint(cx, cy);
  for (let i = 0; i < stack.length; i += 1) {
    let el = stack[i];
    if (!el || el.nodeType !== 1) continue;
    if (hubEl && (el === hubEl || hubEl.contains(el))) continue;
    if (el.getAttribute('aria-hidden') === 'true') continue;

    // Walk up out of SVG sub-shapes to hit the containing icon/button/card
    if (el instanceof SVGElement && el.tagName.toLowerCase() !== 'svg') {
      el = el.closest('button, a, [role="button"], svg') || el;
      if (hubEl && (el === hubEl || hubEl.contains(el))) continue;
    }

    const tag = el.tagName.toLowerCase();
    if (SKIP_HIT_TAGS.has(tag)) continue;

    const rect = el.getBoundingClientRect();
    if (rect.width < 22 || rect.height < 18) continue;
    // Skip giant page wrappers so only individual controls/cards shake
    if (rect.width > vw * 0.68 || rect.height > vh * 0.5) continue;

    const isPreferred =
      PREFERRED_HIT_TAGS.has(tag) || el.getAttribute('role') === 'button';
    if (isPreferred) return el;

    // Accept compact visible card-like boxes with border or opaque background
    const cs = window.getComputedStyle(el);
    const hasBg =
      cs.backgroundColor &&
      cs.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
      cs.backgroundColor !== 'transparent';
    const hasBorder =
      parseFloat(cs.borderTopWidth) > 0 || parseFloat(cs.borderLeftWidth) > 0;
    if (hasBg || hasBorder) return el;
  }
  return null;
}

const MAX_IMPACT_RINGS = 12;
let activeImpactRings = 0;

function isReducedMotionPreferred() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function probeCarromHitTargets(cx, cy, radius, vx, vy, hubEl, vw, vh) {
  const speed = Math.hypot(vx, vy);
  const nx = speed > 0.001 ? vx / speed : 1;
  const ny = speed > 0.001 ? vy / speed : 0;
  const px = -ny;
  const py = nx;
  const probeR = radius * 0.68;
  const points = [
    [cx + nx * probeR, cy + ny * probeR],
    [cx, cy],
    [cx + px * probeR, cy + py * probeR],
    [cx - px * probeR, cy - py * probeR],
    [cx - nx * probeR * 0.5, cy - ny * probeR * 0.5],
  ];
  for (let i = 0; i < points.length; i += 1) {
    const target = findCarromHitTarget(points[i][0], points[i][1], hubEl, vw, vh);
    if (target) return target;
  }
  return null;
}

function triggerCarromImpact(el, cx, cy, vx, vy, speed) {
  if (isReducedMotionPreferred()) return;
  if (typeof document === 'undefined' || !document.body) return;
  if (activeImpactRings + 3 > MAX_IMPACT_RINGS) return;

  // Cards, buttons, and icons stay 100% still — zero bounce/shake/rotate.
  // Spawn 3 smooth concentric pebble-on-water ripple rings at the touch point.
  const strength = Math.min(1, Math.max(0.45, speed / 1500));
  const ringConfigs = [
    { delay: 0, size: 30, endScale: 2.6 + 0.6 * strength, opacity: 0.65, width: 1.8, duration: 920 },
    { delay: 160, size: 30, endScale: 2.25 + 0.5 * strength, opacity: 0.45, width: 1.4, duration: 960 },
    { delay: 320, size: 30, endScale: 1.85 + 0.4 * strength, opacity: 0.3, width: 1.1, duration: 1000 },
  ];

  ringConfigs.forEach((cfg) => {
    activeImpactRings += 1;
    const ring = document.createElement('div');
    ring.setAttribute('aria-hidden', 'true');
    ring.style.position = 'fixed';
    ring.style.left = `${cx - cfg.size / 2}px`;
    ring.style.top = `${cy - cfg.size / 2}px`;
    ring.style.width = `${cfg.size}px`;
    ring.style.height = `${cfg.size}px`;
    ring.style.borderRadius = '9999px';
    ring.style.background = 'transparent';
    ring.style.border = `${cfg.width}px solid rgba(255, 106, 0, ${cfg.opacity})`;
    ring.style.pointerEvents = 'none';
    ring.style.zIndex = '49';
    ring.style.opacity = '0';
    ring.style.willChange = 'transform, opacity';
    document.body.appendChild(ring);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      activeImpactRings = Math.max(0, activeImpactRings - 1);
      ring.remove();
    };

    const ringAnim = ring.animate(
      [
        { transform: 'scale(0.35)', opacity: cfg.opacity },
        { transform: `scale(${(cfg.endScale * 0.55).toFixed(2)})`, opacity: cfg.opacity * 0.48 },
        { transform: `scale(${cfg.endScale.toFixed(2)})`, opacity: 0 },
      ],
      {
        duration: cfg.duration,
        delay: cfg.delay,
        easing: 'cubic-bezier(0.15, 0.75, 0.4, 1)',
        fill: 'none',
      }
    );
    ringAnim.onfinish = cleanup;
    ringAnim.oncancel = cleanup;
  });
}

function getDefaultOrbPos(vw, vh, isMobile) {
  const b = getBounds(vw, vh, isMobile);
  return { x: b.maxX, y: b.maxY };
}

function snapToSide(pos, vw, vh, isMobile) {
  const b = getBounds(vw, vh, isMobile);
  const centerX = pos.x + b.size / 2;
  return {
    x: centerX < vw / 2 ? b.minX : b.maxX,
    y: Math.min(b.maxY, Math.max(b.minY, pos.y)),
  };
}

function loadSavedOrbPos(vw, vh, isMobile) {
  try {
    const raw = localStorage.getItem(ORB_POS_KEY);
    if (!raw) return getDefaultOrbPos(vw, vh, isMobile);
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.x === 'number' &&
      typeof parsed?.y === 'number' &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y)
    ) {
      return snapToSide(clampOrbPos(parsed, vw, vh, isMobile), vw, vh, isMobile);
    }
  } catch {
    // Ignore storage errors
  }
  return getDefaultOrbPos(vw, vh, isMobile);
}

function RadialSatellite({
  item,
  index,
  slotStepDeg,
  isLooping,
  totalCount,
  arcCenterDeg,
  spinMotion,
  radius,
  isActive,
  isFocused,
  isDark,
  onSelect,
  didDragRef,
}) {
  const Icon = item.icon;
  const baseOffset = index * slotStepDeg;

  const computeRel = useCallback(
    (s) => {
      const raw = baseOffset + s;
      return isLooping ? wrapAngleDeg(raw) : raw;
    },
    [baseOffset, isLooping]
  );

  const x = useTransform(spinMotion, (s) => {
    const rel = computeRel(s);
    const rad = ((arcCenterDeg + rel) * Math.PI) / 180;
    return Math.cos(rad) * radius;
  });

  const y = useTransform(spinMotion, (s) => {
    const rel = computeRel(s);
    const rad = ((arcCenterDeg + rel) * Math.PI) / 180;
    return -Math.sin(rad) * radius;
  });

  const scale = useTransform(spinMotion, (s) => {
    const dist = Math.abs(computeRel(s));
    if (dist <= VISIBLE_HALF_DEG) {
      return 1.06 - (dist / VISIBLE_HALF_DEG) * 0.12;
    }
    const t = Math.min((dist - VISIBLE_HALF_DEG) / (FADE_END_DEG - VISIBLE_HALF_DEG), 1);
    return 0.94 - t * 0.42;
  });

  const opacity = useTransform(spinMotion, (s) => {
    const dist = Math.abs(computeRel(s));
    if (dist <= VISIBLE_HALF_DEG) return 1;
    if (dist >= FADE_END_DEG) return 0;
    return 1 - (dist - VISIBLE_HALF_DEG) / (FADE_END_DEG - VISIBLE_HALF_DEG);
  });

  const pointerEvents = useTransform(spinMotion, (s) =>
    Math.abs(computeRel(s)) <= VISIBLE_HALF_DEG + 6 ? 'auto' : 'none'
  );

  const zIndex = useTransform(spinMotion, (s) => {
    const dist = Math.abs(computeRel(s));
    return Math.max(1, Math.round(totalCount + 10 - dist / 10));
  });

  return (
    <motion.div
      style={{ x, y, scale, opacity, pointerEvents, zIndex }}
      className="absolute flex items-center justify-center"
    >
      <motion.button
        type="button"
        initial={{ scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.4, opacity: 0 }}
        transition={{ type: 'spring', stiffness: 420, damping: 26, delay: Math.min(index, 5) * 0.025 }}
        onClick={(e) => {
          if (didDragRef.current) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          onSelect(item);
        }}
        aria-label={item.label}
        title={item.fullLabel || item.label}
        className="group flex flex-col items-center justify-center focus:outline-none select-none touch-none"
      >
        <span
          className={`relative w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center border shadow-lg transition-all duration-150 group-hover:scale-110 group-active:scale-95 ${
            isFocused
              ? 'bg-gradient-to-br from-[#FF6A00] to-[#ff8533] border-[#FF6A00] text-white ring-4 ring-[#FF6A00]/35 shadow-xl shadow-[#FF6A00]/45 scale-110'
              : isActive
              ? isDark
                ? 'bg-[#1f2937] border-[#FF6A00]/75 text-[#FF6A00] shadow-black/50'
                : 'bg-orange-50 border-[#FF6A00]/75 text-[#FF6A00] shadow-slate-900/15'
              : isDark
              ? 'bg-[#111827] border-white/15 text-slate-100 hover:border-[#FF6A00]/60 shadow-black/50'
              : 'bg-white border-slate-200 text-slate-800 hover:border-[#FF6A00]/60 shadow-slate-900/15'
          }`}
        >
          <Icon
            size={isFocused ? 20 : 19}
            className={isFocused ? 'text-white' : isActive ? 'text-[#FF6A00]' : item.color}
            strokeWidth={isFocused ? 2.4 : 2.1}
          />
          {item.badge > 0 && (
            <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[11px] font-bold flex items-center justify-center tabular-nums shadow">
              {item.badge > 9 ? '9+' : item.badge}
            </span>
          )}
        </span>
        <span
          className={`mt-1.5 px-2 py-0.5 rounded-md text-[11px] font-semibold leading-none whitespace-nowrap shadow-sm border transition-all duration-150 flex items-center gap-1 ${
            isFocused
              ? 'bg-[#FF6A00] border-[#FF6A00] text-white shadow-md shadow-[#FF6A00]/30'
              : isDark
              ? 'bg-[#0f172a]/95 border-white/10 text-slate-200'
              : 'bg-white/95 border-slate-200 text-slate-700'
          }`}
        >
          {isActive && !isFocused && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#FF6A00] shrink-0" />
          )}
          <span>{item.label}</span>
        </span>
      </motion.button>
    </motion.div>
  );
}

/**
 * Floating Carrom-Bounce Radial Orb navigation launcher.
 * - Closed state: flick or drag the ball anywhere; it glides & bounces off screen
 *   edges like a carrom striker with squash-stretch impact, then magnetically snaps
 *   and sticks to the nearest left or right side (persisted in localStorage).
 * - Open state: spacious spinning wheel oriented toward viewport center; supports
 *   mouse-wheel scroll, circular touch/mouse drag spin, and arrow keys.
 */
function RadialNavOrb({
  currentPath,
  onNavigate,
  onPrefetch,
  onOpenSearch,
  unreadCount = 0,
  canSeeCustomers = true,
  canSeeFormBot = false,
  canSeeSocialHub = false,
  navItems = [],
  isDark = true,
  hidden = false,
  navStyle = 'sidebar',
  onToggleNavStyle,
}) {
  const [open, setOpen] = useState(false);
  const [hasSpun, setHasSpun] = useState(false);
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [strikerAim, setStrikerAim] = useState(null);
  const [viewport, setViewport] = useState(getViewportSize);
  const isMobile = viewport.w < 640;
  const orbSize = isMobile ? 48 : 56;

  const [dockMode, setDockMode] = useState(() => {
    try {
      const saved = localStorage.getItem(ORB_DOCK_KEY);
      return saved === 'top' || saved === 'bottom' ? saved : 'orb';
    } catch {
      return 'orb';
    }
  });
  const dockScrollRef = useRef(null);
  const dockDragRef = useRef({ active: false, startX: 0, startScroll: 0, moved: false });
  const [orbPos, setOrbPos] = useState(() => {
    const vp = getViewportSize();
    return loadSavedOrbPos(vp.w, vp.h, vp.w < 640);
  });

  // High-FPS motion values for carrom glide, wall bounce, and squash-and-stretch
  const orbX = useMotionValue(orbPos.x);
  const orbY = useMotionValue(orbPos.y);
  const squashX = useSpring(1, { stiffness: 520, damping: 18 });
  const squashY = useSpring(1, { stiffness: 520, damping: 18 });
  const orbRoll = useMotionValue(0);

  const hubRef = useRef(null);
  const rafRef = useRef(null);
  const armTimerRef = useRef(null);
  const snapAnimRef = useRef({ x: null, y: null });
  const wheelRafRef = useRef(null);
  const wheelDragRef = useRef({
    active: false,
    lastAngle: 0,
    cumAngle: 0,
    startX: 0,
    startY: 0,
    samples: [],
  });
  const orbDragRef = useRef({
    active: false,
    moved: false,
    slingshot: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    pullDx: 0,
    pullDy: 0,
    samples: [],
  });
  const didDragRef = useRef(false);
  const pendingSwipeSpinRef = useRef(0);
  const hitCooldownRef = useRef(new WeakMap());
  const homeSideRef = useRef(
    orbPos.x + orbSize / 2 < viewport.w / 2 ? 'left' : 'right'
  );
  const returnTimerRef = useRef(null);
  const openRef = useRef(false);
  const itemsRef = useRef([]);
  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;

  const spinTarget = useMotionValue(0);
  const spinSpring = useSpring(spinTarget, { stiffness: 300, damping: 32, mass: 0.5 });
  const ringRotate = useTransform(spinSpring, (s) => -s);

  const clearReturnTimer = useCallback(() => {
    if (returnTimerRef.current) {
      clearTimeout(returnTimerRef.current);
      returnTimerRef.current = null;
    }
  }, []);

  const stopPhysics = useCallback(() => {
    clearReturnTimer();
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (snapAnimRef.current.x) {
      snapAnimRef.current.x.stop();
      snapAnimRef.current.x = null;
    }
    if (snapAnimRef.current.y) {
      snapAnimRef.current.y.stop();
      snapAnimRef.current.y = null;
    }
  }, [clearReturnTimer]);

  const stopWheelPhysics = useCallback(() => {
    if (wheelRafRef.current) {
      cancelAnimationFrame(wheelRafRef.current);
      wheelRafRef.current = null;
    }
  }, []);

  const triggerBounceSquash = useCallback(
    (axis, impactSpeed = 550) => {
      if (isReducedMotionPreferred()) return;
      // Scale squish naturally with hit speed: deep on hard slams, delicate on soft taps
      const intensity = Math.min(1, Math.max(0.2, Math.abs(impactSpeed) / 950));
      const squish = 1 - 0.28 * intensity;
      const stretch = 1 + 0.3 * intensity;
      if (axis === 'x') {
        squashX.set(squish);
        squashY.set(stretch);
      } else {
        squashX.set(stretch);
        squashY.set(squish);
      }
      requestAnimationFrame(() => {
        squashX.set(1);
        squashY.set(1);
      });
    },
    [squashX, squashY]
  );

  const persistOrbPos = useCallback((pos) => {
    setOrbPos(pos);
    try {
      localStorage.setItem(ORB_POS_KEY, JSON.stringify(pos));
    } catch {
      // Ignore storage errors
    }
  }, []);

  const animateMagneticSnap = useCallback(
    (fromPos, initialVx = 0, initialVy = 0, forcedSide = null) => {
      clearReturnTimer();
      const vp = getViewportSize();
      const isMob = vp.w < 640;
      const b = getBounds(vp.w, vp.h, isMob);
      const target =
        forcedSide === 'left'
          ? { x: b.minX, y: Math.min(b.maxY, Math.max(b.minY, fromPos.y)) }
          : forcedSide === 'right'
          ? { x: b.maxX, y: Math.min(b.maxY, Math.max(b.minY, fromPos.y)) }
          : snapToSide(fromPos, vp.w, vp.h, isMob);

      const hitLeft = target.x < vp.w / 2;
      homeSideRef.current = hitLeft ? 'left' : 'right';

      let didKissWall = false;
      snapAnimRef.current.x = animate(orbX, target.x, {
        type: 'spring',
        stiffness: 290,
        damping: 14, // Lively rubbery bounce as it settles onto the side rail
        mass: 0.85,
        velocity: initialVx,
        onUpdate: (latest) => {
          // Single crisp squash when the ball first hits the side rail
          if (
            !didKissWall &&
            ((hitLeft && latest <= target.x + 1.5) || (!hitLeft && latest >= target.x - 1.5))
          ) {
            didKissWall = true;
            triggerBounceSquash('x', Math.max(280, Math.abs(initialVx)));
          }
        },
        onComplete: () => {
          snapAnimRef.current.x = null;
          animate(orbRoll, 0, { type: 'spring', stiffness: 180, damping: 20 });
          persistOrbPos({ x: target.x, y: orbY.get() });
        },
      });

      snapAnimRef.current.y = animate(orbY, target.y, {
        type: 'spring',
        stiffness: 260,
        damping: 19,
        velocity: initialVy,
        onComplete: () => {
          snapAnimRef.current.y = null;
          persistOrbPos({ x: orbX.get(), y: target.y });
        },
      });
    },
    [clearReturnTimer, orbX, orbY, orbRoll, triggerBounceSquash, persistOrbPos]
  );

  const isInMiddleZone = useCallback((x, vp) => {
    const b = getBounds(vp.w, vp.h, vp.w < 640);
    const centerX = x + b.size / 2;
    const edgeMargin = vp.w * 0.22; // Within 22% of an edge sticks immediately; middle rests first
    return centerX > edgeMargin && centerX < vp.w - edgeMargin;
  }, []);

  const scheduleReturnHome = useCallback(() => {
    clearReturnTimer();
    returnTimerRef.current = setTimeout(() => {
      returnTimerRef.current = null;
      if (openRef.current || orbDragRef.current.active) return;
      animateMagneticSnap({ x: orbX.get(), y: orbY.get() }, 0, 0, homeSideRef.current);
    }, 2400);
  }, [clearReturnTimer, animateMagneticSnap, orbX, orbY]);

  const persistDockMode = useCallback((mode) => {
    setDockMode(mode);
    try {
      localStorage.setItem(ORB_DOCK_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }, []);

  const dockToEdge = useCallback(
    (edge) => {
      stopPhysics();
      setOpen(false);
      setStrikerAim(null);
      persistDockMode(edge);
    },
    [stopPhysics, persistDockMode]
  );

  const undockToOrb = useCallback(
    (fromEdge) => {
      stopPhysics();
      const vp = getViewportSize();
      const mobile = vp.w < 640;
      const b = getBounds(vp.w, vp.h, mobile);
      const nextY = fromEdge === 'top' ? Math.max(b.minY + 12, 24) : Math.max(b.minY, b.maxY - 24);
      const nextPos = { x: b.maxX, y: nextY };
      homeSideRef.current = 'right';
      orbX.set(nextPos.x);
      orbY.set(nextPos.y);
      orbRoll.set(0);
      setOrbPos(nextPos);
      persistOrbPos(nextPos);
      persistDockMode('orb');
    },
    [stopPhysics, orbX, orbY, orbRoll, persistOrbPos, persistDockMode]
  );

  const settleAtPosition = useCallback(
    (pos, vx = 0, vy = 0, allowEdgeDock = true) => {
      const vp = getViewportSize();
      const mobile = vp.w < 640;
      const b = getBounds(vp.w, vp.h, mobile);
      const clamped = clampOrbPos(pos, vp.w, vp.h, mobile);

      if (allowEdgeDock && clamped.y <= b.minY + 10) {
        dockToEdge('top');
        return;
      }
      if (allowEdgeDock && clamped.y >= b.maxY - 10) {
        dockToEdge('bottom');
        return;
      }

      if (isInMiddleZone(clamped.x, vp)) {
        // Rest visibly in the middle for a moment, then float back to the side it came from
        setOrbPos(clamped);
        animate(orbRoll, 0, { type: 'spring', stiffness: 180, damping: 20 });
        scheduleReturnHome();
        return;
      }
      animateMagneticSnap(clamped, vx, vy);
    },
    [isInMiddleZone, orbRoll, scheduleReturnHome, animateMagneticSnap, dockToEdge]
  );

  const runCarromThrow = useCallback(
    (vxInit, vyInit, options = {}) => {
      const allowEdgeDock = options.allowEdgeDock !== false;
      stopPhysics();
      const vp = getViewportSize();
      const bounds = getBounds(vp.w, vp.h, vp.w < 640);

      let x = orbX.get();
      let y = orbY.get();
      const flickBoost = 1.18; // Effortless energetic toss feel
      let vx = vxInit * flickBoost;
      let vy = vyInit * flickBoost;
      // Clamp by total speed vector magnitude so shallow diagonal shots stay exact on the aim line
      const maxSpeed = 3200;
      const rawSpeed = Math.hypot(vx, vy);
      if (rawSpeed > maxSpeed) {
        const k = maxSpeed / rawSpeed;
        vx *= k;
        vy *= k;
      }
      const initialSpeed = Math.hypot(vx, vy);

      // Gentle drop or reduced-motion: settle cleanly without long wall bouncing
      if (initialSpeed < 95 || isReducedMotionPreferred()) {
        settleAtPosition({ x, y }, vx * 0.4, vy * 0.4, allowEdgeDock);
        return;
      }

      const restitution = 0.86; // High-energy real ball bounce
      const frictionRate = 1.05; // Long, free glide before slowing down
      const startTime = performance.now();
      let lastTime = startTime;
      let lastProbeTime = 0;
      let bounces = 0;

      const step = (now) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        const elapsed = (now - startTime) / 1000;

        // Smooth air/tabletop drag so the ball glides freely across multiple walls
        const drag = Math.exp(-frictionRate * dt);
        vx *= drag;
        vy *= drag;

        x += vx * dt;
        y += vy * dt;

        // Subtle rolling spin matching horizontal travel while airborne
        orbRoll.set(orbRoll.get() + (vx * dt) * 1.1);

        // Elastic bounce on left/right edges
        if (x <= bounds.minX) {
          const hitV = Math.abs(vx);
          x = bounds.minX;
          vx = hitV * restitution;
          bounces += 1;
          triggerBounceSquash('x', hitV);
        } else if (x >= bounds.maxX) {
          const hitV = Math.abs(vx);
          x = bounds.maxX;
          vx = -hitV * restitution;
          bounces += 1;
          triggerBounceSquash('x', hitV);
        }

        // Hit top/bottom edge: dock into horizontal bar ONLY for direct drag/flicks, never for Carrom shots
        if (y <= bounds.minY) {
          const hitV = Math.abs(vy);
          if (allowEdgeDock && (hitV >= 420 || hitV > Math.abs(vx) * 0.55)) {
            rafRef.current = null;
            dockToEdge('top');
            return;
          }
          y = bounds.minY;
          vy = hitV * restitution;
          bounces += 1;
          triggerBounceSquash('y', hitV);
        } else if (y >= bounds.maxY) {
          const hitV = Math.abs(vy);
          if (allowEdgeDock && (hitV >= 420 || hitV > Math.abs(vx) * 0.55)) {
            rafRef.current = null;
            dockToEdge('bottom');
            return;
          }
          y = bounds.maxY;
          vy = -hitV * restitution;
          bounces += 1;
          triggerBounceSquash('y', hitV);
        }

        orbX.set(x);
        orbY.set(y);

        const speed = Math.hypot(vx, vy);

        // Spawn gentle water-wave rings over UI cards/buttons struck along the path (no knock/bounce)
        if (speed > 320 && now - lastProbeTime > 34) {
          lastProbeTime = now;
          const half = bounds.size / 2;
          const cx = x + half;
          const cy = y + half;
          const target = probeCarromHitTargets(cx, cy, half, vx, vy, hubRef.current, vp.w, vp.h);
          if (target) {
            const lastHit = hitCooldownRef.current.get(target) || 0;
            if (now - lastHit > 420) {
              hitCooldownRef.current.set(target, now);
              triggerCarromImpact(target, cx, cy, vx, vy, speed);
            }
          }
        }

        // Let the ball bounce freely up to ~3.2s / 10 wall hits before resting/snapping
        if (speed < 190 || elapsed > 3.2 || bounces >= 10) {
          rafRef.current = null;
          settleAtPosition({ x, y }, vx, vy, allowEdgeDock);
          return;
        }

        rafRef.current = requestAnimationFrame(step);
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [stopPhysics, orbX, orbY, orbRoll, triggerBounceSquash, settleAtPosition, dockToEdge]
  );

  // Keep orb snapped cleanly to its side rail when window resizes or rotates
  useEffect(() => {
    const onResize = () => {
      stopPhysics();
      const vp = getViewportSize();
      setViewport(vp);
      const next = snapToSide(
        { x: orbX.get(), y: orbY.get() },
        vp.w,
        vp.h,
        vp.w < 640
      );
      orbX.set(next.x);
      orbY.set(next.y);
      persistOrbPos(next);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      stopPhysics();
    };
  }, [stopPhysics, orbX, orbY, persistOrbPos]);

  // Dynamically orient the spinning arc toward open screen center so items never clip
  const orbCenterX = orbPos.x + orbSize / 2;
  const orbCenterY = orbPos.y + orbSize / 2;
  const isLeftHalf = orbCenterX < viewport.w / 2;
  const isTopHalf = orbCenterY < viewport.h / 2;

  const arcCenterDeg = useMemo(() => {
    const dx = viewport.w / 2 - orbCenterX;
    const dy = -(viewport.h / 2 - orbCenterY);
    if (Math.hypot(dx, dy) < 40) return 137;
    return (Math.atan2(dy, dx) * 180) / Math.PI;
  }, [viewport.w, viewport.h, orbCenterX, orbCenterY]);

  const items = useMemo(() => {
    const list = [];
    const seen = new Set();

    const addItem = (entry) => {
      if (entry.to && seen.has(entry.to)) return;
      if (entry.to) seen.add(entry.to);
      list.push(entry);
    };

    if (Array.isArray(navItems) && navItems.length > 0) {
      const byPath = new Map(navItems.map((n) => [n.to, n]));
      WHEEL_PRIORITY_PATHS.forEach((path) => {
        const match = byPath.get(path);
        if (!match) return;
        addItem({
          id: path,
          label: SHORT_LABELS[match.label] || match.label,
          fullLabel: match.displayLabel || match.label,
          to: match.to,
          icon: match.icon,
          color: ICON_COLORS[path] || 'text-[#FF6A00]',
          badge: path === '/app/conversations' ? unreadCount : 0,
        });
      });
    } else {
      addItem({ id: 'home', label: 'Home', to: '/app/dashboard', icon: LayoutDashboard, color: 'text-orange-500' });
      addItem({ id: 'inbox', label: 'Inbox', to: '/app/conversations', icon: MessageSquare, color: 'text-emerald-500', badge: unreadCount });
      if (canSeeCustomers) {
        addItem({ id: 'customers', label: 'Customers', to: '/app/contacts', icon: Users, color: 'text-indigo-500' });
      }
      addItem({ id: 'analytics', label: 'Analytics', to: '/app/analytics', icon: BarChart3, color: 'text-sky-500' });
      if (canSeeFormBot) {
        addItem({ id: 'form-bot', label: 'Forms', to: '/app/telegram/form-bot', icon: ClipboardList, color: 'text-[#FF6A00]' });
      } else if (canSeeSocialHub) {
        addItem({ id: 'social', label: 'Social', to: '/app/social-hub', icon: Share2, color: 'text-pink-500' });
      }
    }

    const maxPageItems = onOpenSearch ? 11 : 12;
    const finalItems = list.slice(0, maxPageItems);

    if (typeof onOpenSearch === 'function') {
      finalItems.push({
        id: 'search',
        label: 'Search',
        fullLabel: 'Search (⌘K)',
        action: onOpenSearch,
        icon: Search,
        color: 'text-amber-500',
      });
    }

    return finalItems;
  }, [navItems, canSeeCustomers, canSeeFormBot, canSeeSocialHub, unreadCount, onOpenSearch]);

  itemsRef.current = items;
  const isLooping = items.length >= 10;
  const slotStepDeg = isLooping ? 360 / items.length : 32;
  const radius = isMobile ? 150 : 196;

  const clampSpin = useCallback(
    (next) => {
      if (isLooping) return next;
      const minSpin = -((items.length - 1) * slotStepDeg - 28);
      const maxSpin = 28;
      return Math.min(maxSpin, Math.max(minSpin, next));
    },
    [isLooping, items.length, slotStepDeg]
  );

  const runWheelSpinCoast = useCallback(
    (omegaInit, options = {}) => {
      stopWheelPhysics();
      const boost = options.boost ?? 1.25; // Crisp flick momentum so swiping feels like a free flywheel
      const friction = options.friction ?? 1.6; // Long, silky free-spin coast before gently settling
      let omega = Math.max(-950, Math.min(950, omegaInit * boost));
      if (Math.abs(omega) < 35) return;

      let lastTime = performance.now();
      const minBound = -((items.length - 1) * slotStepDeg - 28);
      const maxBound = 28;

      const tick = (now) => {
        const dt = Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;
        omega *= Math.exp(-friction * dt);

        const rawNext = spinTarget.get() + omega * dt;
        if (!isLooping && (rawNext <= minBound || rawNext >= maxBound)) {
          const clamped = Math.min(maxBound, Math.max(minBound, rawNext));
          spinTarget.set(clamped);
          // Playful soft bounce off the ends when fewer than 10 items are visible
          omega = -omega * 0.28;
          if (Math.abs(omega) < 40) {
            wheelRafRef.current = null;
            const snappedEnd = clampSpin(Math.round(spinTarget.get() / slotStepDeg) * slotStepDeg);
            spinTarget.set(snappedEnd);
            return;
          }
        } else {
          spinTarget.set(rawNext);
        }

        if (Math.abs(omega) < 12) {
          wheelRafRef.current = null;
          // Gently lock the nearest slot dead-center under the active highlight marker
          const snapped = clampSpin(Math.round(spinTarget.get() / slotStepDeg) * slotStepDeg);
          spinTarget.set(snapped);
          return;
        }
        wheelRafRef.current = requestAnimationFrame(tick);
      };

      wheelRafRef.current = requestAnimationFrame(tick);
    },
    [stopWheelPhysics, items.length, slotStepDeg, isLooping, spinTarget, clampSpin]
  );

  // Track which radial slot is currently centered under the dial pointer while spinning
  useEffect(() => {
    if (!open || items.length === 0) return undefined;
    const findClosest = (s) => {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < items.length; i += 1) {
        const raw = i * slotStepDeg + s;
        const dist = Math.abs(isLooping ? wrapAngleDeg(raw) : raw);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    };
    setFocusedIndex(findClosest(spinSpring.get()));
    const unsub = spinSpring.on('change', (latest) => {
      const next = findClosest(latest);
      setFocusedIndex((prev) => {
        if (prev !== next) {
          if (typeof navigator !== 'undefined' && navigator.vibrate) {
            navigator.vibrate(5);
          }
          return next;
        }
        return prev;
      });
    });
    return () => unsub();
  }, [open, items.length, slotStepDeg, isLooping, spinSpring]);

  useEffect(() => {
    openRef.current = open;
    if (open) {
      clearReturnTimer();
      // Start centered on the current active route when present, otherwise a sensible first slot
      const currentItems = itemsRef.current;
      const activePath = currentPathRef.current;
      const matchedIdx = currentItems.findIndex(
        (it) => it.to && (activePath === it.to || activePath.startsWith(`${it.to}/`))
      );
      const initialSlot =
        matchedIdx >= 0 ? matchedIdx : Math.min(1, Math.max(0, currentItems.length - 1));
      const initial = clampSpin(-initialSlot * slotStepDeg);
      spinTarget.set(initial);
      spinSpring.jump(initial);
      setFocusedIndex(initialSlot);
      setHasSpun(false);
      if (pendingSwipeSpinRef.current !== 0) {
        const swipeOmega = pendingSwipeSpinRef.current;
        pendingSwipeSpinRef.current = 0;
        setHasSpun(true);
        // Gentle short reveal glide on swipe-open so it settles quickly without overspinning
        runWheelSpinCoast(swipeOmega, { boost: 1, friction: 3.6 });
      }
    } else {
      stopWheelPhysics();
      const vp = getViewportSize();
      if (isInMiddleZone(orbX.get(), vp)) {
        scheduleReturnHome();
      }
    }
    return () => {
      stopWheelPhysics();
    };
  }, [
    open,
    slotStepDeg,
    clampSpin,
    spinTarget,
    spinSpring,
    runWheelSpinCoast,
    stopWheelPhysics,
    clearReturnTimer,
    isInMiddleZone,
    orbX,
    scheduleReturnHome,
  ]);

  const nudgeSpin = useCallback(
    (deltaDeg) => {
      stopWheelPhysics();
      setHasSpun(true);
      spinTarget.set(clampSpin(spinTarget.get() + deltaDeg));
    },
    [stopWheelPhysics, clampSpin, spinTarget]
  );

  // Right-to-left swipe anywhere on screen opens the spinning radial navigation wheel
  useEffect(() => {
    if (hidden || open) return undefined;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let valid = false;

    const isEditableOrScrollableX = (target) => {
      let el = target;
      while (el && el !== document.body && el !== document.documentElement) {
        const tag = el.tagName?.toLowerCase();
        if (tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable) {
          return true;
        }
        if (el.scrollWidth > el.clientWidth + 6) {
          const ox = window.getComputedStyle(el).overflowX;
          if (ox === 'auto' || ox === 'scroll') return true;
        }
        el = el.parentElement;
      }
      return false;
    };

    const onTouchStart = (e) => {
      if (e.touches.length !== 1) {
        valid = false;
        return;
      }
      const target = e.target;
      // Let dragging/flicking the orb itself run ball physics instead of triggering swipe-open
      if (hubRef.current && hubRef.current.contains(target)) {
        valid = false;
        return;
      }
      const t = e.touches[0];
      // Leave the outermost 20px clear so Android/iOS system back gestures don't conflict
      if (t.clientX >= window.innerWidth - 20) {
        valid = false;
        return;
      }
      const fromRightEdge = t.clientX >= window.innerWidth - 56;
      if (!fromRightEdge && isEditableOrScrollableX(target)) {
        valid = false;
        return;
      }
      startX = t.clientX;
      startY = t.clientY;
      startTime = performance.now();
      valid = true;
    };

    const onTouchCancel = () => {
      valid = false;
    };

    const onTouchEnd = (e) => {
      if (!valid || !e.changedTouches.length) return;
      valid = false;
      const t = e.changedTouches[0];
      const dx = startX - t.clientX; // positive = right-to-left swipe
      const dy = Math.abs(t.clientY - startY);
      const elapsed = Math.max(80, performance.now() - startTime);
      if (dx >= 68 && dx > dy * 1.5 && elapsed <= 650) {
        stopPhysics();
        // Gentle initial reveal spin so the wheel opens cleanly without whipping past items
        const swipeSpeed = dx / (elapsed / 1000);
        pendingSwipeSpinRef.current = Math.min(130, Math.max(60, swipeSpeed * 0.14));
        setOrbPos({ x: orbX.get(), y: orbY.get() });
        setOpen(true);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [hidden, open, stopPhysics, orbX, orbY]);

  // Left-to-right swipe anywhere on screen closes the open radial navigation wheel
  useEffect(() => {
    if (hidden || !open) return undefined;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let maxAbsDy = 0;
    let valid = false;

    const onTouchStart = (e) => {
      if (e.touches.length !== 1) {
        valid = false;
        return;
      }
      const t = e.touches[0];
      // Leave the outermost left 20px clear so Android/iOS system back gestures don't conflict
      if (t.clientX <= 20) {
        valid = false;
        return;
      }
      startX = t.clientX;
      startY = t.clientY;
      startTime = performance.now();
      maxAbsDy = 0;
      valid = true;
    };

    const onTouchMove = (e) => {
      if (!valid) return;
      if (e.touches.length !== 1) {
        valid = false;
        return;
      }
      const absDy = Math.abs(e.touches[0].clientY - startY);
      if (absDy > maxAbsDy) maxAbsDy = absDy;
    };

    const onTouchCancel = () => {
      valid = false;
    };

    const onTouchEnd = (e) => {
      if (!valid || !e.changedTouches.length) return;
      valid = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - startX; // positive = left-to-right swipe
      const dy = Math.abs(t.clientY - startY);
      const elapsed = Math.max(80, performance.now() - startTime);
      // Mirror swipe-open thresholds and reject curved arc drags so wheel spinning stays intact
      if (dx >= 68 && dx > dy * 1.5 && dx > maxAbsDy * 1.35 && elapsed <= 650) {
        wheelDragRef.current.active = false;
        wheelDragRef.current.samples = [];
        pendingSwipeSpinRef.current = 0;
        didDragRef.current = true;
        stopWheelPhysics();
        setOpen(false);
        setTimeout(() => {
          didDragRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchCancel, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [hidden, open, stopWheelPhysics]);

  // Close automatically when navigating to a new route
  useEffect(() => {
    setOpen(false);
  }, [currentPath]);

  // Dragging, flicking, or hold-to-pullback Carrom Striker launch on the closed orb
  const handleOrbPointerDown = useCallback(
    (e) => {
      if (open) return;
      stopPhysics();
      if (armTimerRef.current) {
        clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
      didDragRef.current = false;
      const now = performance.now();
      const ox = orbX.get();
      const oy = orbY.get();
      orbDragRef.current = {
        active: true,
        moved: false,
        slingshot: false,
        startX: e.clientX,
        startY: e.clientY,
        originX: ox,
        originY: oy,
        pullDx: 0,
        pullDy: 0,
        samples: [{ x: e.clientX, y: e.clientY, t: now }],
      };

      // Hold ~280ms without dragging to arm Carrom Striker slingshot mode (avoids firing on normal drags)
      armTimerRef.current = setTimeout(() => {
        const drag = orbDragRef.current;
        if (!drag.active || drag.moved) return;
        drag.slingshot = true;
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(16);
        }
        const half = (window.innerWidth < 640 ? 48 : 56) / 2;
        setStrikerAim({
          anchorX: ox + half,
          anchorY: oy + half,
          curX: ox + half,
          curY: oy + half,
          pullDist: 0,
          power: 0,
          dirX: 0,
          dirY: 0,
        });
      }, 280);
    },
    [open, stopPhysics, orbX, orbY]
  );

  useEffect(() => {
    const MAX_PULL = 140;

    const onMove = (e) => {
      const drag = orbDragRef.current;
      if (!drag.active) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      const rawDist = Math.hypot(dx, dy);

      if (drag.slingshot) {
        // Elastic Carrom Striker pullback anchored at original ball position
        const clampedDist = Math.min(MAX_PULL, rawDist);
        const scale = rawDist > 0.001 ? clampedDist / rawDist : 0;
        const pdx = dx * scale;
        const pdy = dy * scale;
        drag.pullDx = pdx;
        drag.pullDy = pdy;

        if (rawDist > 8) {
          drag.moved = true;
          didDragRef.current = true;
        }

        const vp = getViewportSize();
        const isMob = vp.w < 640;
        const size = isMob ? 48 : 56;
        const half = size / 2;
        // Let the striker pull comfortably within the screen edges
        const visualX = Math.max(2, Math.min(vp.w - size - 2, drag.originX + pdx));
        const visualY = Math.max(2, Math.min(vp.h - size - 2, drag.originY + pdy));
        orbX.set(visualX);
        orbY.set(visualY);

        const power = Math.min(1, clampedDist / MAX_PULL);
        setStrikerAim({
          anchorX: drag.originX + half,
          anchorY: drag.originY + half,
          curX: visualX + half,
          curY: visualY + half,
          pullDist: clampedDist,
          power,
          dirX: clampedDist > 0.001 ? -pdx / clampedDist : 0,
          dirY: clampedDist > 0.001 ? -pdy / clampedDist : 0,
        });
        return;
      }

      if (!drag.moved && rawDist > 5) {
        drag.moved = true;
        didDragRef.current = true;
        if (armTimerRef.current) {
          clearTimeout(armTimerRef.current);
          armTimerRef.current = null;
        }
      }
      if (drag.moved) {
        const vp = getViewportSize();
        const clamped = clampOrbPos(
          { x: drag.originX + dx, y: drag.originY + dy },
          vp.w,
          vp.h,
          vp.w < 640
        );
        orbX.set(clamped.x);
        orbY.set(clamped.y);

        const now = performance.now();
        drag.samples.push({ x: e.clientX, y: e.clientY, t: now });
        // Keep last ~160ms so delayed releases after a long drag still capture full toss momentum
        while (drag.samples.length > 2 && now - drag.samples[0].t > 160) {
          drag.samples.shift();
        }
      }
    };

    const onUp = () => {
      const drag = orbDragRef.current;
      if (!drag.active) return;
      if (armTimerRef.current) {
        clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
      const wasMoved = drag.moved;
      const wasSlingshot = drag.slingshot;
      const originX = drag.originX;
      const originY = drag.originY;
      const pdx = drag.pullDx;
      const pdy = drag.pullDy;
      const samples = drag.samples;
      drag.active = false;
      drag.moved = false;
      drag.slingshot = false;
      drag.pullDx = 0;
      drag.pullDy = 0;
      drag.samples = [];

      if (wasSlingshot) {
        setStrikerAim(null);
        const pullDist = Math.hypot(pdx, pdy);
        if (pullDist >= 16) {
          // BOOM: fire the ball straight in the opposite direction like a carrom striker!
          const launchSpeed = Math.min(3400, Math.max(750, pullDist * 27));
          const vx = (-pdx / pullDist) * launchSpeed;
          const vy = (-pdy / pullDist) * launchSpeed;
          triggerBounceSquash(Math.abs(vx) >= Math.abs(vy) ? 'x' : 'y', launchSpeed * 0.5);
          // Carrom slingshot shot always stays a bouncing ball (never docks into top/bottom bar)
          runCarromThrow(vx, vy, { allowEdgeDock: false });
        } else {
          // Cancelled small pull: spring cleanly back to anchor so the orb never stays stuck off-edge
          settleAtPosition({ x: originX, y: originY }, 0, 0, false);
        }
        setTimeout(() => {
          didDragRef.current = false;
        }, 0);
        return;
      }

      if (wasMoved) {
        let vx = 0;
        let vy = 0;
        if (samples.length >= 2) {
          // Pick the strongest recent segment so a tiny pause right before lift doesn't kill the bounce
          let bestSpeed = 0;
          for (let i = 0; i < samples.length - 1; i += 1) {
            const a = samples[i];
            const b = samples[samples.length - 1];
            const dt = (b.t - a.t) / 1000;
            if (dt > 0.01) {
              const svx = (b.x - a.x) / dt;
              const svy = (b.y - a.y) / dt;
              const sp = Math.hypot(svx, svy);
              if (sp > bestSpeed) {
                bestSpeed = sp;
                vx = svx;
                vy = svy;
              }
            }
          }
        }
        runCarromThrow(vx, vy, { allowEdgeDock: true });
        setTimeout(() => {
          didDragRef.current = false;
        }, 0);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      if (armTimerRef.current) {
        clearTimeout(armTimerRef.current);
        armTimerRef.current = null;
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [orbX, orbY, runCarromThrow, triggerBounceSquash, settleAtPosition]);

  // Keyboard: Escape closes, arrows spin smoothly one slot at a time, Enter opens highlighted item
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setOpen(false);
      } else if (e.key === 'Enter') {
        const active = items[focusedIndex];
        if (active) {
          e.preventDefault();
          setOpen(false);
          if (active.action) active.action();
          else if (active.to) onNavigate(active.to);
        }
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeSpin(-slotStepDeg);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeSpin(slotStepDeg);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, nudgeSpin, slotStepDeg, items, focusedIndex, onNavigate]);

  // Non-passive wheel listener while open so scrolling gives the wheel silky free-spin momentum
  useEffect(() => {
    if (!open) return undefined;
    const onWheel = (e) => {
      e.preventDefault();
      const rawDelta = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      const clamped = Math.max(-90, Math.min(90, rawDelta));
      setHasSpun(true);
      runWheelSpinCoast(clamped * 5.2);
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, [open, runWheelSpinCoast]);

  const getPointerAngle = useCallback((clientX, clientY) => {
    const el = hubRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(-(clientY - cy), clientX - cx) * 180) / Math.PI;
  }, []);

  const handleWheelPointerDown = useCallback(
    (e) => {
      if (!open) return;
      stopWheelPhysics();
      didDragRef.current = false;
      const now = performance.now();
      wheelDragRef.current = {
        active: true,
        lastAngle: getPointerAngle(e.clientX, e.clientY),
        cumAngle: 0,
        startX: e.clientX,
        startY: e.clientY,
        samples: [{ a: 0, t: now }],
      };
    },
    [open, stopWheelPhysics, getPointerAngle]
  );

  // Track active wheel drag globally on window and coast freely on release
  useEffect(() => {
    if (!open) return undefined;
    const onMove = (e) => {
      const drag = wheelDragRef.current;
      if (!drag.active) return;
      const dist = Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY);
      if (dist > 8) {
        didDragRef.current = true;
      }
      const angle = getPointerAngle(e.clientX, e.clientY);
      let delta = angle - drag.lastAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      drag.lastAngle = angle;

      // Prevent jitter when pointer passes very close to the orb hub center
      const hubEl = hubRef.current;
      if (hubEl) {
        const rect = hubEl.getBoundingClientRect();
        const r = Math.hypot(
          e.clientX - (rect.left + rect.width / 2),
          e.clientY - (rect.top + rect.height / 2)
        );
        if (r < 52) {
          delta = Math.max(-28, Math.min(28, delta));
        }
      }

      if (Math.abs(delta) > 0.15) {
        setHasSpun(true);
        drag.cumAngle += delta;
        spinTarget.set(clampSpin(spinTarget.get() + delta));

        const now = performance.now();
        drag.samples.push({ a: drag.cumAngle, t: now });
        // Keep last ~160ms so swiping releases with true flywheel momentum
        while (drag.samples.length > 2 && now - drag.samples[0].t > 160) {
          drag.samples.shift();
        }
      }
    };
    const onUp = () => {
      const drag = wheelDragRef.current;
      if (!drag.active) return;
      const samples = drag.samples;
      drag.active = false;
      drag.samples = [];

      if (samples.length >= 2) {
        // Pick the strongest recent angular segment so a slight lift pause still spins freely
        let bestOmega = 0;
        const last = samples[samples.length - 1];
        for (let i = 0; i < samples.length - 1; i += 1) {
          const first = samples[i];
          const dt = (last.t - first.t) / 1000;
          if (dt > 0.01) {
            const omega = (last.a - first.a) / dt;
            if (Math.abs(omega) > Math.abs(bestOmega)) {
              bestOmega = omega;
            }
          }
        }
        runWheelSpinCoast(bestOmega);
      }

      setTimeout(() => {
        didDragRef.current = false;
      }, 0);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [open, getPointerAngle, clampSpin, spinTarget, runWheelSpinCoast]);

  const handleSelectItem = useCallback(
    (item) => {
      stopWheelPhysics();
      setOpen(false);
      if (item.action) {
        item.action();
      } else if (item.to) {
        onNavigate(item.to);
      }
    },
    [onNavigate, stopWheelPhysics]
  );

  // Non-passive horizontal wheel scrolling when docked as top/bottom bar
  useEffect(() => {
    if (dockMode !== 'top' && dockMode !== 'bottom') return undefined;
    const el = dockScrollRef.current;
    if (!el) return undefined;
    const onDockWheel = (e) => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onDockWheel, { passive: false });
    return () => el.removeEventListener('wheel', onDockWheel);
  }, [dockMode]);

  if (hidden) return null;

  // Docked Top or Bottom Free-Scrolling Horizontal Navigation Bar
  if (dockMode === 'top' || dockMode === 'bottom') {
    const isTopDock = dockMode === 'top';
    const handleDockPointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const el = dockScrollRef.current;
      if (!el) return;
      dockDragRef.current = {
        active: true,
        startX: e.clientX,
        startScroll: el.scrollLeft,
        moved: false,
      };
    };
    const handleDockPointerMove = (e) => {
      if (!dockDragRef.current.active || !dockScrollRef.current) return;
      const dx = e.clientX - dockDragRef.current.startX;
      if (Math.abs(dx) > 5) dockDragRef.current.moved = true;
      dockScrollRef.current.scrollLeft = dockDragRef.current.startScroll - dx;
    };
    const handleDockPointerEnd = () => {
      const wasMoved = dockDragRef.current.moved;
      dockDragRef.current.active = false;
      if (wasMoved) {
        setTimeout(() => {
          dockDragRef.current.moved = false;
        }, 40);
      }
    };

    return (
      <div
        className={`fixed inset-x-0 ${
          isTopDock ? 'top-2.5 sm:top-3' : 'bottom-2.5 sm:bottom-3'
        } z-50 px-2 flex justify-center pointer-events-none`}
      >
        <motion.nav
          key={`docked-nav-${dockMode}`}
          initial={{ opacity: 0, y: isTopDock ? -24 : 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ type: 'spring', stiffness: 360, damping: 28 }}
          aria-label="Quick horizontal navigation bar"
          className={`pointer-events-auto w-fit max-w-full flex items-center gap-1.5 px-2 py-1.5 rounded-2xl border shadow-2xl sm:backdrop-blur-md ${
            isDark
              ? 'bg-[#0b101e]/95 border-white/15 shadow-black/50'
              : 'bg-white/95 border-slate-200 shadow-slate-900/15'
          }`}
        >
          <div
            ref={dockScrollRef}
            onPointerDown={handleDockPointerDown}
            onPointerMove={handleDockPointerMove}
            onPointerUp={handleDockPointerEnd}
            onPointerCancel={handleDockPointerEnd}
            onPointerLeave={handleDockPointerEnd}
            className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto touch-pan-x select-none cursor-grab active:cursor-grabbing [scrollbar-width:none] [&::-webkit-scrollbar]:hidden px-0.5"
          >
            {items.map((item) => {
              const Icon = item.icon;
              const isActive = item.to
                ? currentPath === item.to || currentPath.startsWith(`${item.to}/`)
                : false;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => item.to && onPrefetch?.(item.to)}
                  onTouchStart={() => item.to && onPrefetch?.(item.to)}
                  onClick={() => {
                    if (dockDragRef.current.moved) return;
                    handleSelectItem(item);
                  }}
                  title={item.fullLabel || item.label}
                  className={`relative shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-[#FF6A00] text-white shadow-sm shadow-[#FF6A00]/40'
                      : isDark
                      ? 'text-slate-200 hover:bg-white/10'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon
                    size={15}
                    className={isActive ? 'text-white shrink-0' : `${item.color || 'text-[#FF6A00]'} shrink-0`}
                  />
                  <span>{item.label}</span>
                  {item.badge > 0 && (
                    <span
                      className={`ml-0.5 px-1.5 py-0.5 text-[10px] leading-none rounded-full font-bold ${
                        isActive ? 'bg-white text-[#FF6A00]' : 'bg-rose-500 text-white'
                      }`}
                    >
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div
            className={`flex items-center gap-1 pl-1.5 border-l shrink-0 ${
              isDark ? 'border-white/10' : 'border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => dockToEdge(isTopDock ? 'bottom' : 'top')}
              aria-label={isTopDock ? 'Move bar to bottom' : 'Move bar to top'}
              title={isTopDock ? 'Move bar to bottom' : 'Move bar to top'}
              className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
                isDark
                  ? 'text-slate-300 hover:bg-white/10'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {isTopDock ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
            </button>
            <button
              type="button"
              onClick={() => undockToOrb(dockMode)}
              aria-label="Restore floating orb"
              title="Restore floating ball"
              className="w-8 h-8 rounded-full bg-gradient-to-br from-[#FF6A00] to-[#ff8533] text-white flex items-center justify-center shadow-md shadow-[#FF6A00]/35 hover:brightness-110 transition"
            >
              <Compass size={16} strokeWidth={2.2} />
            </button>
          </div>
        </motion.nav>
      </div>
    );
  }

  const ringSize = radius * 2 + 24;
  const aimBounds = getBounds(viewport.w, viewport.h, isMobile);
  const aimPreview =
    strikerAim && strikerAim.pullDist >= 14
      ? computeCarromPreview(
          strikerAim.anchorX,
          strikerAim.anchorY,
          strikerAim.dirX,
          strikerAim.dirY,
          160 + strikerAim.power * 340,
          aimBounds,
          orbSize
        )
      : null;
  const aimColor = !strikerAim
    ? '#FF6A00'
    : strikerAim.power > 0.72
    ? '#ef4444'
    : strikerAim.power > 0.4
    ? '#f59e0b'
    : '#FF6A00';

  return (
    <>
      {/* Carrom Striker Slingshot Aim Overlay (elastic band + 1-bounce dotted bank-shot preview) */}
      <AnimatePresence>
        {strikerAim && (
          <motion.svg
            key="carrom-aim-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="fixed inset-0 w-full h-full z-40 pointer-events-none"
            aria-hidden="true"
          >
            {/* Forward dotted bank-shot trajectory */}
            {aimPreview && (
              <>
                <line
                  x1={aimPreview.x1}
                  y1={aimPreview.y1}
                  x2={aimPreview.x2}
                  y2={aimPreview.y2}
                  stroke={aimColor}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="4 10"
                  opacity="0.9"
                />
                {aimPreview.hasBounce ? (
                  <>
                    <circle cx={aimPreview.x2} cy={aimPreview.y2} r="5" fill={aimColor} opacity="0.85" />
                    <line
                      x1={aimPreview.x2}
                      y1={aimPreview.y2}
                      x2={aimPreview.bx}
                      y2={aimPreview.by}
                      stroke={aimColor}
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray="3 10"
                      opacity="0.6"
                    />
                    <circle cx={aimPreview.bx} cy={aimPreview.by} r="4" fill={aimColor} opacity="0.65" />
                  </>
                ) : (
                  <circle cx={aimPreview.x2} cy={aimPreview.y2} r="5" fill={aimColor} opacity="0.85" />
                )}
              </>
            )}

            {/* Elastic band pulled from baseline ring to striker */}
            <line
              x1={strikerAim.anchorX}
              y1={strikerAim.anchorY}
              x2={strikerAim.curX}
              y2={strikerAim.curY}
              stroke={aimColor}
              strokeWidth={2 + strikerAim.power * 3.5}
              strokeLinecap="round"
              opacity="0.8"
            />

            {/* Carrom baseline anchor ring */}
            <circle
              cx={strikerAim.anchorX}
              cy={strikerAim.anchorY}
              r={orbSize / 2 + 5}
              fill={isDark ? 'rgba(15,23,42,0.35)' : 'rgba(255,255,255,0.45)'}
              stroke={aimColor}
              strokeWidth="2.5"
              strokeDasharray="6 6"
            />
          </motion.svg>
        )}
      </AnimatePresence>

      {/* Interactive scrim captures wheel + circular drag gestures when open */}
      <AnimatePresence>
        {open && (
          <motion.div
            key="radial-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onPointerDown={handleWheelPointerDown}
            onClick={() => {
              if (didDragRef.current) return;
              const activeItem = items[focusedIndex];
              if (activeItem) {
                handleSelectItem(activeItem);
              } else {
                setOpen(false);
              }
            }}
            title={items[focusedIndex] ? `Tap anywhere to open ${items[focusedIndex].fullLabel || items[focusedIndex].label}` : undefined}
            className="fixed inset-0 z-40 bg-black/30 backdrop-blur-[2px] touch-none cursor-pointer"
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* GPU-accelerated floating anchor driven by carrom physics motion values */}
      <motion.div
        ref={hubRef}
        onPointerDown={handleWheelPointerDown}
        style={{ x: orbX, y: orbY, width: orbSize, height: orbSize }}
        className="fixed left-0 top-0 z-50 flex items-center justify-center will-change-transform"
      >
        {/* Subtle rotating orbit ring track behind satellites + stationary active selector dot */}
        <AnimatePresence>
          {open && (
            <motion.svg
              key="radial-orbit-ring"
              width={ringSize}
              height={ringSize}
              viewBox={`0 0 ${ringSize} ${ringSize}`}
              initial={{ opacity: 0, scale: 0.65 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.65 }}
              transition={{ duration: 0.22 }}
              style={{ rotate: ringRotate }}
              className="pointer-events-none absolute"
              aria-hidden="true"
            >
              <circle
                cx={ringSize / 2}
                cy={ringSize / 2}
                r={radius}
                fill="none"
                stroke={isDark ? 'rgba(255,255,255,0.16)' : 'rgba(15,23,42,0.14)'}
                strokeWidth="1.5"
                strokeDasharray="6 10"
              />
            </motion.svg>
          )}
        </AnimatePresence>

        {/* Stationary glowing marker showing the active slot position on the arc */}
        <AnimatePresence>
          {open && (() => {
            const ptrRad = (arcCenterDeg * Math.PI) / 180;
            const px = Math.cos(ptrRad) * (radius - 38);
            const py = -Math.sin(ptrRad) * (radius - 38);
            return (
              <motion.span
                key="radial-active-pointer"
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.5 }}
                transition={{ duration: 0.16 }}
                style={{ x: px, y: py }}
                className="pointer-events-none absolute z-10 w-2.5 h-2.5 rounded-full bg-[#FF6A00] ring-4 ring-[#FF6A00]/25 shadow-md shadow-[#FF6A00]/50"
                aria-hidden="true"
              />
            );
          })()}
        </AnimatePresence>

        {/* Tappable active-item redirect chip on the open side facing screen center */}
        <AnimatePresence>
          {open && items[focusedIndex] && (() => {
            const activeItem = items[focusedIndex];
            const ActiveIcon = activeItem.icon;
            return (
              <motion.button
                type="button"
                key="radial-active-chip"
                initial={{ opacity: 0, scale: 0.85 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.85 }}
                transition={{ duration: 0.16 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectItem(activeItem);
                }}
                className={`absolute ${
                  isLeftHalf ? 'left-14 sm:left-16' : 'right-14 sm:right-16'
                } ${
                  isTopHalf ? 'top-1.5 sm:top-2' : 'bottom-1.5 sm:bottom-2'
                } z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-full border text-xs font-semibold whitespace-nowrap shadow-lg transition-transform active:scale-95 ${
                  isDark
                    ? 'bg-[#111827]/95 border-[#FF6A00]/50 text-slate-100 hover:bg-[#1f2937]'
                    : 'bg-white/95 border-[#FF6A00]/50 text-slate-800 hover:bg-orange-50'
                }`}
                title={`Go to ${activeItem.fullLabel || activeItem.label}`}
                aria-label={`Go to ${activeItem.label}`}
              >
                <ActiveIcon size={13} className="text-[#FF6A00] shrink-0" />
                <span>{activeItem.label}</span>
                {hasSpun ? (
                  <ArrowRight size={12} className="text-[#FF6A00] shrink-0" />
                ) : (
                  <RotateCw size={11} className="text-[#FF6A00]/80 shrink-0" />
                )}
              </motion.button>
            );
          })()}
        </AnimatePresence>

        {/* Desktop nav-style switch placed safely on the open vertical/horizontal side */}
        <AnimatePresence>
          {open && onToggleNavStyle && (
            <motion.button
              type="button"
              key="nav-style-toggle"
              initial={{ opacity: 0, scale: 0.8, y: isTopHalf ? -6 : 6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.8, y: isTopHalf ? -6 : 6 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28, delay: 0.05 }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                onToggleNavStyle();
                setOpen(false);
              }}
              className={`hidden lg:flex absolute ${isTopHalf ? '-bottom-14' : '-top-14'} ${
                isLeftHalf ? 'left-0' : 'right-0'
              } items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold whitespace-nowrap shadow-lg transition-colors ${
                isDark
                  ? 'bg-[#111827] border-white/15 text-slate-200 hover:border-[#FF6A00]/60'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-[#FF6A00]/60'
              }`}
              title={navStyle === 'radial' ? 'Show Sidebar' : 'Orb-Only Mode'}
            >
              {navStyle === 'radial' ? (
                <PanelLeft size={14} className="text-[#FF6A00]" />
              ) : (
                <PanelLeftClose size={14} className="text-[#FF6A00]" />
              )}
              <span>{navStyle === 'radial' ? 'Show Sidebar' : 'Hide Sidebar'}</span>
            </motion.button>
          )}
        </AnimatePresence>

        {/* Spacious Spinning Radial Wheel Satellites */}
        <AnimatePresence>
          {open &&
            items.map((item, index) => {
              const isActive = item.to
                ? currentPath === item.to || currentPath.startsWith(`${item.to}/`)
                : false;

              return (
                <RadialSatellite
                  key={item.id}
                  item={item}
                  index={index}
                  slotStepDeg={slotStepDeg}
                  isLooping={isLooping}
                  totalCount={items.length}
                  arcCenterDeg={arcCenterDeg}
                  spinMotion={spinSpring}
                  radius={radius}
                  isActive={isActive}
                  isFocused={index === focusedIndex}
                  isDark={isDark}
                  onSelect={handleSelectItem}
                  didDragRef={didDragRef}
                />
              );
            })}
        </AnimatePresence>

        {/* Main Floating & Carrom-Bounce Orb Trigger */}
        <motion.div
          style={{ scaleX: squashX, scaleY: squashY }}
          className="relative z-20 w-full h-full"
        >
          <motion.button
            type="button"
            whileTap={{ scale: 0.9 }}
            onPointerDown={(e) => {
              e.stopPropagation();
              handleOrbPointerDown(e);
            }}
            onClick={() => {
              if (didDragRef.current) return;
              stopPhysics();
              setOrbPos({ x: orbX.get(), y: orbY.get() });
              setOpen((prev) => !prev);
            }}
            aria-label={
              open
                ? 'Close quick navigation orb'
                : 'Open quick navigation orb (drag to flick, hold and pull to shoot carrom)'
            }
            aria-expanded={open}
            title={
              open
                ? 'Close radial menu'
                : 'Quick radial menu — flick to bounce, hold & pull for carrom shot'
            }
            className={`relative w-full h-full rounded-full flex items-center justify-center text-white shadow-lg transition-all select-none touch-none focus:outline-none focus:ring-2 focus:ring-[#FF6A00]/50 focus:ring-offset-2 ${
              isDark ? 'focus:ring-offset-[#0b101e]' : 'focus:ring-offset-slate-50'
            } ${
              open
                ? 'bg-slate-900 dark:bg-slate-800 border border-white/20 shadow-black/40 cursor-pointer'
                : strikerAim
                ? 'bg-gradient-to-br from-[#FF6A00] to-[#ef4444] ring-4 ring-[#FF6A00]/45 shadow-[#FF6A00]/55 scale-105 cursor-grabbing'
                : 'bg-gradient-to-br from-[#FF6A00] to-[#ff8533] hover:from-[#ff781a] hover:to-[#ff944d] shadow-[#FF6A00]/35 cursor-grab active:cursor-grabbing'
            }`}
          >
            {!open && unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-[#0b101e]" />
            )}
            <motion.span
              style={{ rotate: orbRoll }}
              className="flex items-center justify-center"
            >
              <motion.span
                animate={{ rotate: open ? 90 : 0 }}
                transition={{ duration: 0.18 }}
                className="flex items-center justify-center"
              >
                {open ? <X size={22} /> : <Compass size={22} strokeWidth={2.2} />}
              </motion.span>
            </motion.span>
          </motion.button>
        </motion.div>
      </motion.div>
    </>
  );
}

export default React.memo(RadialNavOrb);
