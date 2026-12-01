<script>
/* ============================================================
   筆 NIHONGO PEN — app core
   ============================================================ */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad2 = n => String(n).padStart(2, '0');

const LS = {
  get(k, d) { try { const v = localStorage.getItem('nihongoPen.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('nihongoPen.' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('nihongoPen.' + k); } catch (e) {} }
};

let toastT;
function toast(msg, ms = 2600) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), ms);
}

/* ---------- theme ---------- */
const ICON = {
  moon: '<path d="M20.5 13.2A8.2 8.2 0 1 1 11 3.6a6.5 6.5 0 0 0 9.5 9.6z"/>',
  sun:  '<circle cx="12" cy="12" r="3.9"/><path d="M12 3v1.9M12 19.1V21M4.4 4.4l1.4 1.4M18.2 18.2l1.4 1.4M3 12h1.9M19.1 12H21M4.4 19.6l1.4-1.4M18.2 5.8l1.4-1.4"/>'
};
const themeHooks = [];
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  LS.set('theme', t);
  $('#themeIcon').innerHTML = t === 'dark' ? ICON.sun : ICON.moon;
  const meta = document.querySelector('meta[name="theme-color"]:not([media])');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0A0C11' : '#F1F3F7');
  $('#btnTheme').setAttribute('aria-label', t === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환');
  themeHooks.forEach(fn => { try { fn(t); } catch (e) {} });
}
const isDark = () => document.documentElement.dataset.theme === 'dark';
const INK_LIGHT = '#14161C';
/* 다크 모드에서 캔버스 배경이 어두우므로 잉크는 밝은 톤으로 그린다 */
const LIGHT_OF_DARK = { '#F2F4F8': '#14161C', '#A9B4FF': '#3A4BD8', '#FF9C86': '#D23F2E' };
const swatchColor = (b, dark) => (dark && b.dataset.dark ? b.dataset.dark : b.dataset.color);
const currentInk = () => (isDark() ? '#F2F4F8' : INK_LIGHT);
(function initTheme() {
  const saved = LS.get('theme', null);
  const sys = window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  setTheme(saved || sys);
})();

/* ============================================================
   CANVAS BOARD
   ============================================================ */
const board = {
  ink: $('#inkCanvas'), guide: $('#guideCanvas'),
  w: 0, h: 0, dpr: 1,
  strokes: [], hist: [[]], hi: 0,
  tool: 'pen', color: INK_LIGHT, width: 2.6, penOnly: false, guideStyle: 'dot',
  drawing: false, pointerId: null, cur: null, lastSample: null
};
const ictx = board.ink.getContext('2d', { desynchronized: true });
const gctx = board.guide.getContext('2d');

function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- sizing ---------- */
function resizeBoard() {
  const r = board.ink.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  board.w = r.width; board.h = r.height; board.dpr = dpr;
  [board.ink, board.guide].forEach(c => {
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
  });
  ictx.setTransform(dpr, 0, 0, dpr, 0, 0);
  gctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawGuide();
  renderAll();
}

/* ---------- guide paper ---------- */
function guideColors() {
  return isDark()
    ? { line: 'rgba(255,255,255,.075)', soft: 'rgba(255,255,255,.05)', dot: 'rgba(255,255,255,.17)', tick: 'rgba(140,139,255,.20)' }
    : { line: 'rgba(15,23,42,.075)', soft: 'rgba(15,23,42,.05)', dot: 'rgba(15,23,42,.18)', tick: 'rgba(79,70,229,.16)' };
}
function drawGuide() {
  const w = board.w, h = board.h;
  gctx.clearRect(0, 0, w, h);
  if (w < 2) return;
  const mode = board.guideStyle;
  const col = guideColors();

  if (mode === 'ruled') {
    const gap = Math.max(32, Math.min(46, h / 9));
    gctx.strokeStyle = col.line;
    gctx.lineWidth = 1;
    gctx.beginPath();
    for (let y = gap * 1.35; y < h - 8; y += gap) {
      const yy = Math.round(y) + 0.5;
      gctx.moveTo(30, yy); gctx.lineTo(w - 30, yy);
    }
    gctx.stroke();
  } else if (mode === 'genko') {
    const cell = Math.max(26, Math.min(46, Math.floor(Math.min((w - 88) / Math.max(1, Math.floor((w - 88) / 38)), (h - 96) / Math.max(1, Math.floor((h - 96) / 38))))));
    const cols = Math.max(2, Math.floor((w - 88) / cell)), rows = Math.max(2, Math.floor((h - 96) / cell));
    const ox = Math.round((w - cols * cell) / 2) + 0.5, oy = Math.round((h - rows * cell) / 2) + 0.5;
    gctx.strokeStyle = col.line;
    gctx.lineWidth = 1;
    gctx.beginPath();
    for (let i = 0; i <= cols; i++) { const x = Math.round(ox + i * cell) + 0.5; gctx.moveTo(x, oy); gctx.lineTo(x, oy + rows * cell); }
    for (let j = 0; j <= rows; j++) { const y = Math.round(oy + j * cell) + 0.5; gctx.moveTo(ox, y); gctx.lineTo(ox + cols * cell, y); }
    gctx.stroke();
    gctx.strokeStyle = col.tick;
    gctx.beginPath();
    const t = Math.max(2, cell * 0.14);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const x = ox + i * cell + cell / 2, y = oy + j * cell + cell / 2;
      gctx.moveTo(x - t, y); gctx.lineTo(x + t, y);
      gctx.moveTo(x, y - t); gctx.lineTo(x, y + t);
    }
    gctx.stroke();
  } else {
    /* dot grid — 기본 */
    const gap = 28;
    gctx.fillStyle = col.dot;
    for (let y = gap; y < h - 10; y += gap) {
      for (let x = gap; x < w - 10; x += gap) {
        gctx.beginPath();
        gctx.arc(x, y, 1, 0, Math.PI * 2);
        gctx.fill();
      }
    }
  }
}

/* ---------- stroke rendering ---------- */
function strokeSeg(ctx, a, b, width, color, eraser) {
  if (eraser) ctx.globalCompositeOperation = 'destination-out';
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const p = ((a.p ?? 0.5) + (b.p ?? 0.5)) / 2;
  ctx.lineWidth = Math.max(0.55, width * (0.48 + p * 1.1));
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
  if (eraser) ctx.globalCompositeOperation = 'source-over';
}
function dot(ctx, pt, width, color, eraser) {
  if (eraser) ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, Math.max(0.5, width * (0.48 + (pt.p ?? 0.5) * 1.1) / 2), 0, Math.PI * 2);
  ctx.fill();
  if (eraser) ctx.globalCompositeOperation = 'source-over';
}
function drawStroke(ctx, s, ink) {
  if (s.type === 'text') { drawHandwriting(ctx, s.text, board.w, board.h, s.seed, ink); return; }
  const pts = s.points || [];
  if (!pts.length) return;
  const eraser = s.tool === 'eraser';
  if (pts.length === 1) { dot(ctx, pts[0], s.width, s.color, eraser); return; }
  for (let i = 1; i < pts.length; i++) strokeSeg(ctx, pts[i - 1], pts[i], s.width, s.color, eraser);
}
function renderAll() {
  ictx.clearRect(0, 0, board.w, board.h);
  for (const s of board.strokes) drawStroke(ictx, s);
  updateHint();
}

/* ---------- handwriting stamp ---------- */
async function ensureFont(text) {
  if (!document.fonts) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('48px "Klee One"', text),
        document.fonts.load('600 48px "Klee One"', text)
      ]),
      new Promise(r => setTimeout(r, 1600))
    ]);
  } catch (e) {}
}
function splitLines(text) {
  const n = text.length;
  if (n <= 10) return 1;
  const mid = Math.ceil(n / 2);
  let cut = mid;
  for (let i = mid - 1; i <= mid + 3 && i < n; i++) {
    if ('、。，,.'.includes(text[i])) { cut = i + 1; break; }
  }
  return cut;
}
function drawHandwriting(ctx, text, W, H, seed, ink) {
  const rnd = mulberry32(seed || 7);
  const chars = Array.from(text);
  const n = chars.length;
  const cut = splitLines(text);
  const lines = cut === 1 ? [chars] : [chars.slice(0, cut), chars.slice(cut)];
  const per = Math.max(...lines.map(l => l.length));
  const maxW = W * 0.82, maxH = H * (lines.length > 1 ? 0.56 : 0.4);
  let fs = Math.min(56, maxW / (per * 1.06), maxH / (lines.length * 1.45));
  fs = Math.max(17, fs);
  const step = fs * 1.05;
  const lineH = fs * 1.62;

  ctx.save();
  ctx.fillStyle = ink || currentInk();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${fs}px "Klee One", "Zen Kurenaido", "Hiragino Maru Gothic ProN", serif`;

  const totalH = lines.length * lineH;
  const y0 = H / 2 - totalH / 2 + lineH / 2;

  lines.forEach((line, li) => {
    const lw = line.length * step;
    const x0 = W / 2 - lw / 2 + step / 2;
    const y = y0 + li * lineH;
    line.forEach((ch, i) => {
      const isPunct = '、。，,.'.includes(ch);
      const jx = (rnd() - 0.5) * fs * 0.05;
      const jy = (rnd() - 0.5) * fs * 0.06;
      const rot = (rnd() - 0.5) * 0.075;
      const sc = 1 + (rnd() - 0.5) * 0.035;
      ctx.save();
      ctx.translate(x0 + i * step + jx, y + jy + (isPunct ? fs * 0.07 : 0));
      ctx.rotate(rot);
      ctx.scale(sc, sc);
      ctx.globalAlpha = 0.8 + rnd() * 0.2;
      ctx.fillText(ch, 0, 0);
      ctx.globalAlpha = 0.13 + rnd() * 0.06;
      ctx.fillText(ch, 0.55, 0.4);
      ctx.restore();
    });
  });
  ctx.restore();
}

/* ---------- history (undo/redo) ---------- */
function snap() { return clone(board.strokes); }
function commit() {
  board.hist = board.hist.slice(0, board.hi + 1);
  board.hist.push(snap());
  if (board.hist.length > 60) { board.hist.shift(); }
  board.hi = board.hist.length - 1;
  syncUndoRedo();
}
function syncUndoRedo() {
  $('#btnUndo').disabled = board.hi <= 0;
  $('#btnRedo').disabled = board.hi >= board.hist.length - 1;
  updateHint();
}
function undo() { if (board.hi > 0) { board.hi--; board.strokes = clone(board.hist[board.hi]); board.lastSample = null; renderAll(); syncUndoRedo(); } }
function redo() { if (board.hi < board.hist.length - 1) { board.hi++; board.strokes = clone(board.hist[board.hi]); board.lastSample = null; renderAll(); syncUndoRedo(); } }
function clearAll() {
  if (!board.strokes.length) return;
  board.strokes = []; board.lastSample = null;
  commit(); renderAll();
  toast('종이를 비웠어요 · 실행 취소로 되돌릴 수 있어요');
}
function updateHint() {
  $('#sheetHint').classList.toggle('hide', board.strokes.length > 0);
  const gname = { dot: '도트 그리드', plain: '도트 그리드', ruled: '줄노트', genko: '원고지' }[board.guideStyle] || '도트 그리드';
  $('#sheetBadge').textContent = `${gname} · 펜 ${board.width.toFixed(1)}${board.tool === 'eraser' ? ' · 지우개' : ''}${board.penOnly ? ' · 펜 전용' : ''}`;
  const dot = $('#badgeDot');
  if (dot) {
    dot.style.background = board.tool === 'eraser' ? 'transparent' : board.color;
    dot.style.boxShadow = board.tool === 'eraser' ? 'inset 0 0 0 1px rgba(140,150,170,.6)' : 'inset 0 0 0 1px rgba(0,0,0,.15)';
  }
}

/* ---------- pointer input ---------- */
const pt = e => ({ x: e.offsetX, y: e.offsetY, p: e.pressure && e.pressure > 0 ? e.pressure : 0.5 });

board.ink.addEventListener('pointerdown', e => {
  if (board.penOnly && e.pointerType !== 'pen') return;
  if (e.button !== undefined && e.button > 0) return;
  e.preventDefault();
  if (e.pointerType === 'pen' && !board.penOnly && !LS.get('penOnlySaved', false)) {
    board.penOnly = true; LS.set('penOnly', true); $('#btnPenOnly').classList.add('on');
    $('#sheet').classList.add('pen-only');
    toast('애플펜슬을 인식했어요 · 손바닥은 무시됩니다');
  }
  board.lastSample = null;
  board.drawing = true;
  board.pointerId = e.pointerId;
  try { board.ink.setPointerCapture(e.pointerId); } catch (er) {}
  board.cur = {
    tool: board.tool === 'eraser' ? 'eraser' : 'pen',
    color: board.color,
    width: board.tool === 'eraser' ? board.width * 7 : board.width,
    points: [pt(e)]
  };
  board.strokes.push(board.cur);
  dot(ictx, board.cur.points[0], board.cur.width, board.cur.color, board.cur.tool === 'eraser');
  updateHint();
}, { passive: false });

board.ink.addEventListener('pointermove', e => {
  if (!board.drawing || e.pointerId !== board.pointerId || !board.cur) return;
  e.preventDefault();
  const evs = (e.getCoalescedEvents && e.getCoalescedEvents().length) ? e.getCoalescedEvents() : [e];
  for (const ev of evs) {
    const p = pt(ev);
    const prev = board.cur.points[board.cur.points.length - 1];
    if (Math.hypot(p.x - prev.x, p.y - prev.y) < 0.4) continue;
    board.cur.points.push(p);
    strokeSeg(ictx, prev, p, board.cur.width, board.cur.color, board.cur.tool === 'eraser');
  }
}, { passive: false });

function endStroke(e) {
  if (!board.drawing) return;
  board.drawing = false; board.pointerId = null; board.cur = null;
  commit();
  syncUndoRedo();
}
board.ink.addEventListener('pointerup', endStroke);
board.ink.addEventListener('pointercancel', endStroke);
board.ink.addEventListener('pointerleave', e => { if (board.drawing && e.pointerType === 'mouse' && e.buttons === 0) endStroke(e); });

/* ---------- toolbar ---------- */
$$('.wdot').forEach(b => b.addEventListener('click', () => {
  $$('.wdot').forEach(x => x.classList.remove('on'));
  b.classList.add('on');
  board.width = parseFloat(b.dataset.w);
  board.tool = 'pen'; $('#btnEraser').classList.remove('on');
  LS.set('width', board.width);
  updateHint();
}));
$$('.sw').forEach(b => b.addEventListener('click', () => {
  $$('.sw').forEach(x => x.classList.remove('on'));
  b.classList.add('on');
  board.color = swatchColor(b, isDark());
  board.tool = 'pen'; $('#btnEraser').classList.remove('on');
  LS.set('color', b.dataset.color);
  updateHint();
}));
$$('[data-guide]').forEach(b => b.addEventListener('click', () => {
  $$('[data-guide]').forEach(x => x.classList.remove('on'));
  b.classList.add('on');
  board.guideStyle = b.dataset.guide;
  LS.set('guide', board.guideStyle);
  drawGuide(); updateHint();
}));
$('#btnEraser').addEventListener('click', () => {
  board.tool = board.tool === 'eraser' ? 'pen' : 'eraser';
  $('#btnEraser').classList.toggle('on', board.tool === 'eraser');
  updateHint();
});
$('#btnUndo').addEventListener('click', undo);
$('#btnRedo').addEventListener('click', redo);
$('#btnClear').addEventListener('click', clearAll);
$('#btnPenOnly').addEventListener('click', () => {
  board.penOnly = !board.penOnly;
  LS.set('penOnly', board.penOnly); LS.set('penOnlySaved', true);
  $('#btnPenOnly').classList.toggle('on', board.penOnly);
  $('#sheet').classList.toggle('pen-only', board.penOnly);
  updateHint();
  toast(board.penOnly ? '펜 전용 모드 · 애플펜슬만 그려집니다' : '모든 입력 · 손가락으로도 그려집니다');
});

/* ============================================================
   ANALYSIS RENDERING
   ============================================================ */
const panelInner = $('#panelInner');
let current = null;
let busy = false;

function posMeta(key, label) {
  const m = POS[key] || POS.other;
  return { ko: m.ko || label || '기타', c: m.c };
}
function rubyHtml(pairs, fallback) {
  if (!Array.isArray(pairs) || !pairs.length) return esc(fallback || '');
  return pairs.map(([b, r]) => `<span class="w">${r ? `<ruby>${esc(b)}<rt>${esc(r)}</rt></ruby>` : esc(b)}</span>`).join('');
}
function fmtDate(ts) {
  const d = new Date(ts), now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일`;
}

function skeleton(label) {
  panelInner.innerHTML = `
    <div class="loading">
      <div class="stage"><span class="spin"></span><span id="loadLabel">${esc(label)}</span></div>
      <div class="sk block"></div>
      <div class="sk card"></div>
      <div class="sk card"></div>
      <div class="sk card"></div>
      <div class="sk h2"></div>
      <div class="sk h3"></div>
    </div>`;
}

function renderAnalysis(a, metaLabel) {
  current = a;
  const tokens = a.tokens || [];
  const points = a.points || [];
  const examples = a.examples || [];
  $('#panelMeta').innerHTML = `<span>${fmtDate(a.ts || Date.now())}</span><span class="sep"></span><span>${esc(metaLabel || '분석')}</span>`;

  const tokenHtml = tokens.map((t, i) => {
    const m = posMeta(t.pos, t.posKo);
    const sub = [
      t.d ? `기본형 <b>${esc(t.d)}</b>` : '',
      t.grammar ? esc(t.grammar) : '',
      t.meaning ? `<b>${esc(t.meaning)}</b>` : ''
    ].filter(Boolean).join(' · ');
    return `<button class="tok" data-tok="${i}" style="--c:${m.c};animation-delay:${Math.min(i * 24, 240)}ms" aria-label="${esc(t.s)} 발음 듣기">
      <span class="pos-dot" style="background:${m.c}" aria-hidden="true"></span>
      <span class="tok-main">
        <span class="tok-top">
          <span class="tok-s">${esc(t.s)}</span>
          <span class="tok-r">${esc(t.r && t.r !== t.s ? t.r : '')}</span>
          <span class="pos">${esc(m.ko)}</span>
        </span>
        ${sub ? `<span class="tok-sub">${sub}</span>` : ''}
        ${t.note ? `<span class="tok-note">${esc(t.note)}</span>` : ''}
      </span>
      <span class="tok-speak" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.6 8.8H3.4v6.4h3.2L11 19z"/></svg></span>
    </button>`;
  }).join('');

  panelInner.innerHTML = `
    <div class="hero">
      <div class="hero-top">
        <span class="eyebrow">인식된 문장</span>
        <div class="hero-actions">
          <button class="ghost-ico js-speak-sentence" aria-label="문장 발음 듣기" title="발음 듣기">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6.6 8.8H3.4v6.4h3.2L11 19z"/><path d="M15 8.6a4.7 4.7 0 0 1 0 6.8M17.8 6a8.3 8.3 0 0 1 0 12"/></svg>
          </button>
          <button class="ghost-ico js-copy-sentence" aria-label="문장 복사" title="복사">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.6"/><path d="M5.6 15H5a1.6 1.6 0 0 1-1.6-1.6v-8A1.6 1.6 0 0 1 5 3.8h8A1.6 1.6 0 0 1 14.6 5.4V6"/></svg>
          </button>
        </div>
      </div>
      <div class="sentence" lang="ja">${rubyHtml(a.ruby, a.text)}</div>
      ${a.romaji ? `<div class="romaji">${esc(a.romaji)}</div>` : ''}
      <div class="trans"><p>${esc(a.ko)}</p></div>
    </div>

    <div class="sec"><span class="eyebrow">단어 · 조사</span><span class="line"></span><span class="count">${tokens.length}</span></div>
    <div class="tok-list">${tokenHtml}</div>

    ${points.length ? `
    <div class="sec"><span class="eyebrow">핵심 문법</span><span class="line"></span><span class="count">${points.length}</span></div>
    <div class="points">
      ${points.map((p, i) => `<div class="point"><span class="num">${pad2(i + 1)}</span><div><h4>${esc(p.title)}</h4><p>${esc(p.body)}</p></div></div>`).join('')}
    </div>` : ''}

    ${examples.length ? `
    <div class="sec"><span class="eyebrow">유사 예문</span><span class="line"></span><span class="count">${examples.length}</span></div>
    <div class="ex">
      ${examples.map((e, i) => `<button class="ex-item" data-ex="${i}" aria-label="예문 발음 듣기">
        <span class="jp" lang="ja">${esc(e.jp)}</span>
        ${e.rd ? `<span class="rd" lang="ja">${esc(e.rd)}</span>` : ''}
        <span class="ko">${esc(e.ko)}</span>
      </button>`).join('')}
    </div>` : ''}

    <div class="result-actions">
      <button class="ra" id="btnFav"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round"><path d="m12 3.7 2.55 5.3 5.8.8-4.2 4 1 5.8L12 16.9l-5.15 2.7 1-5.8-4.2-4 5.8-.8z"/></svg>즐겨찾기</button>
      <button class="ra" id="btnCopy"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.6"/><path d="M5.6 15H5a1.6 1.6 0 0 1-1.6-1.6v-8A1.6 1.6 0 0 1 5 3.8h8A1.6 1.6 0 0 1 14.6 5.4V6"/></svg>복사</button>
      <button class="ra" id="btnSaveNote"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M6.2 4.2h8.3l3.3 3.3v12.3H6.2z"/><path d="M9.2 4.2v4.6h5.6V4.2M9.2 14.8h5.6"/></svg>노트</button>
    </div>
    <div class="meta-row bottom">
      ${a.reading ? `<span>${esc(a.reading)}</span><span class="sep"></span>` : ''}
      <span>${tokens.length}개 요소 · ${points.length}개 문법 포인트</span>
    </div>`;

  $$('.tok', panelInner).forEach(b => b.addEventListener('click', () => speak(tokens[+b.dataset.tok].s, b)));
  $('.js-speak-sentence', panelInner)?.addEventListener('click', e => speak(a.text, e.currentTarget));
  const copyAll = async () => {
    try { await navigator.clipboard.writeText(a.text + '\n' + a.ko); toast('문장을 복사했어요'); }
    catch (e) { toast('복사가 막혀 있어요 · 길게 눌러 선택해 주세요'); }
  };
  $('.js-copy-sentence', panelInner)?.addEventListener('click', copyAll);
  $$('.ex-item', panelInner).forEach(b => b.addEventListener('click', () => speak(examples[+b.dataset.ex].jp, b)));
  $('#btnFav').addEventListener('click', () => toggleFav());
  $('#btnCopy').addEventListener('click', copyAll);
  $('#btnSaveNote').addEventListener('click', () => { saveHistory(a, true); toast('복습 노트에 저장했어요'); });
  syncFav();
  panelInner.scrollTop = 0;
  $('#panelBody').scrollTop = 0;
}

/* ---------- speech ---------- */
let jaVoice = null;
function pickVoice() {
  if (!('speechSynthesis' in window)) return;
  const vs = speechSynthesis.getVoices();
  jaVoice = vs.find(v => /ja[-_]JP/i.test(v.lang) && /Kyoko|Otoya|Google/i.test(v.name))
         || vs.find(v => /^ja/i.test(v.lang)) || null;
}
if ('speechSynthesis' in window) {
  pickVoice();
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice);
  speechSynthesis.onvoiceschanged = pickVoice;
}
function speak(text, btn) {
  if (!('speechSynthesis' in window)) { toast('이 브라우저에서는 음성 재생을 지원하지 않아요'); return; }
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'ja-JP'; u.rate = 0.92; u.pitch = 1.0;
    if (jaVoice) u.voice = jaVoice;
    if (btn) { btn.classList.add('on'); u.onend = u.onerror = () => btn.classList.remove('on'); }
    speechSynthesis.speak(u);
  } catch (e) { toast('발음을 재생하지 못했어요'); }
}
$('#btnSpeakAll').addEventListener('click', () => { if (current) speak(current.text, $('#btnSpeakAll')); else toast('먼저 문장을 분석해 주세요'); });

/* ============================================================
   HISTORY
   ============================================================ */
function loadHistory() { const h = LS.get('history', []); return Array.isArray(h) ? h : []; }
function persistHistory(list) { LS.set('history', list.slice(0, 80)); renderHistory(); }
function saveHistory(a, force) {
  const list = loadHistory();
  const i = list.findIndex(x => x.text === a.text);
  const item = { id: i >= 0 ? list[i].id : 'n' + Date.now().toString(36), text: a.text, ko: a.ko, ts: Date.now(), fav: i >= 0 ? list[i].fav : false, data: a };
  if (i >= 0) list.splice(i, 1);
  if (i < 0 && !force && list.length >= 80) list.pop();
  list.unshift(item);
  persistHistory(list);
  return item;
}
function toggleFav() {
  if (!current) return;
  const list = loadHistory();
  const i = list.findIndex(x => x.text === current.text);
  if (i < 0) { const it = saveHistory(current); it.fav = true; const l = loadHistory(); l[0].fav = true; persistHistory(l); }
  else { list[i].fav = !list[i].fav; persistHistory(list); }
  syncFav();
  toast(loadHistory().find(x => x.text === current.text)?.fav ? '즐겨찾기에 담았어요' : '즐겨찾기를 해제했어요');
}
function syncFav() {
  if (!current) return;
  const it = loadHistory().find(x => x.text === current.text);
  const b = $('#btnFav');
  if (b) b.classList.toggle('on', !!it?.fav);
}
function renderHistory() {
  const list = loadHistory();
  $('#histCount').textContent = list.length ? `· ${list.length}문장` : '';
  const body = $('#drawerBody');
  if (!list.length) {
    body.innerHTML = '<div class="drawer-empty">아직 분석한 문장이 없어요.<br>샘플을 눌러 보거나 직접 써 보세요.</div>';
    return;
  }
  body.innerHTML = list.map(it => `
    <div class="h-item" data-id="${it.id}" role="button" tabindex="0">
      <div class="date">${fmtDate(it.ts)} · ${it.fav ? '★' : '문장'}</div>
      <div class="jp" lang="ja">${esc(it.text)}</div>
      <div class="ko">${esc(it.ko)}</div>
      <div class="ops">
        <button class="star ${it.fav ? 'on' : ''}" data-act="fav" aria-label="즐겨찾기">
          <svg viewBox="0 0 24 24" fill="${it.fav ? 'currentColor' : 'none'}" stroke="currentColor"><path d="m12 3.6 2.6 5.4 5.9.8-4.3 4.1 1.1 5.9-5.3-2.9-5.3 2.9 1.1-5.9L3.5 9.8l5.9-.8z" stroke-linejoin="round"/></svg>
        </button>
        <button class="del" data-act="del" aria-label="삭제">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 7h16M9.5 7V4.8A1.3 1.3 0 0 1 10.8 3.5h2.4a1.3 1.3 0 0 1 1.3 1.3V7" stroke-linejoin="round"/><path d="M6.5 7 7.4 19a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7" stroke-linejoin="round"/></svg>
        </button>
      </div>
    </div>`).join('');
}
$('#drawerBody').addEventListener('click', e => {
  const btn = e.target.closest('button[data-act]');
  const item = e.target.closest('.h-item');
  if (!item) return;
  const id = item.dataset.id;
  if (btn) {
    e.stopPropagation();
    const list = loadHistory().filter(x => x.id !== id);
    if (btn.dataset.act === 'del') { persistHistory(list); toast('노트에서 지웠어요'); }
    else {
      const all = loadHistory().map(x => x.id === id ? { ...x, fav: !x.fav } : x);
      persistHistory(all); syncFav();
    }
    return;
  }
  const it = loadHistory().find(x => x.id === id);
  if (it) { openFromHistory(it); closeDrawer(); }
});
async function openFromHistory(it) {
  const a = { ...it.data, ts: it.ts };
  await ensureFont(a.text);
  board.strokes = [{ type: 'text', text: a.text, seed: 4242 + a.text.length }];
  board.hist = [[]]; board.hi = 0; board.lastSample = null;
  renderAll(); commit();
  renderAnalysis(a, '복습 노트');
}

/* ---------- drawer ---------- */
function openDrawer() { renderHistory(); $('#drawer').classList.add('show'); $('#scrim').classList.add('show'); }
function closeDrawer() { $('#drawer').classList.remove('show'); $('#scrim').classList.remove('show'); }
$('#btnHistory').addEventListener('click', openDrawer);
$('#btnCloseDrawer').addEventListener('click', closeDrawer);
$('#scrim').addEventListener('click', closeDrawer);
$('#btnTheme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'));

/* ============================================================
   GEMINI
   ============================================================ */
const PROMPT = `너는 일본어 손글씨 학습 노트의 분석가다. 첨부된 이미지는 아이패드 애플펜슬로 직접 쓴 일본어 손글씨다.

[할 일]
1. 이미지에 적힌 일본어 문장을 정확히 읽는다. 글씨가 흐리거나 일부만 보이면 문맥상 가장 자연스러운 문장으로 복원한다.
2. 그 문장을 형태소 단위(단어·조사·조동사)로 나누고, 각 요소의 문법 정보를 한국어로 설명한다.
3. 아래 JSON 스키마에 맞는 JSON만 출력한다. 설명 문장이나 코드블록은 붙이지 않는다.

[규칙]
- ruby: 문장 순서대로 [{b: 표기 그대로, r: 후리가나(히라가나)}] 배열. 가나만 있는 부분은 r을 빼거나 빈 문자열.
- tokens: 최대 12개. surface는 문장에 나온 형태 그대로, dictionary는 사전형(동사·형용사는 기본형, 명사는 그대로), posKey는 noun/verb/adj/particle/auxiliary/adverb/modifier/other 중 하나, grammar는 활용 정보(예: "3그룹(する) · て형"), meaning은 짧은 한국어 뜻, note는 학습자에게 설명하듯 1~2문장.
- points: 핵심 문법 2~3개. title은 20자 이내, body는 왜 그런지까지 2~3문장.
- examples: 같은 문법이 쓰인 유사 예문 2개. jp(한자 포함), rd(전체 후리가나), ko(한국어 번역).
- translation: 자연스러운 한국어 번역. romanization: 헵번식 로마자(장음 표시 포함).
- 조사·활용의 오류가 보이면 original은 학습자가 쓴 그대로 두고, points에서 자연스러운 교정을 설명한다.`;

const SCHEMA = {
  type: 'object',
  properties: {
    original: { type: 'string' },
    reading: { type: 'string' },
    translation: { type: 'string' },
    romanization: { type: 'string' },
    ruby: { type: 'array', items: { type: 'object', properties: { b: { type: 'string' }, r: { type: 'string' } }, required: ['b'] } },
    tokens: {
      type: 'array', items: {
        type: 'object',
        properties: {
          surface: { type: 'string' }, ruby: { type: 'string' }, dictionary: { type: 'string' },
          pos: { type: 'string' }, posKey: { type: 'string', enum: ['noun', 'verb', 'adj', 'particle', 'auxiliary', 'adverb', 'modifier', 'other'] },
          grammar: { type: 'string' }, meaning: { type: 'string' }, note: { type: 'string' }
        }, required: ['surface', 'posKey', 'meaning']
      }
    },
    points: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, body: { type: 'string' } }, required: ['title', 'body'] } },
    examples: { type: 'array', items: { type: 'object', properties: { jp: { type: 'string' }, rd: { type: 'string' }, ko: { type: 'string' } }, required: ['jp', 'ko'] } }
  },
  required: ['original', 'translation', 'tokens']
};

const getKey = () => (LS.get('apiKey', '') || '').trim();

/* 모델: 2026-12-01부터 신규 키에서는 gemini-2.5-flash / 2.5-pro / 2.0-flash가 404 → 3.5 Flash-Lite로 자동 이전 */
const MODEL_DEFAULT = 'gemini-3.5-flash-lite';
const MODEL_LEGACY = ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];
function getModel() {
  const saved = LS.get('model', '') || '';
  if (!saved) return MODEL_DEFAULT;
  if (MODEL_LEGACY.includes(saved)) { LS.set('model', MODEL_DEFAULT); return MODEL_DEFAULT; }
  return saved;
}

function statusSync() {
  const k = getKey();
  const m = getModel();
  $('#statusPill').classList.toggle('live', !!k);
  $('#statusText').textContent = k
    ? (m.includes('pro') ? 'Gemini Pro' : m.includes('3.8') ? 'Gemini 3.8' : 'Gemini 연결됨')
    : '데모 모드';
}

function exportPNG() {
  /* 분석용 이미지는 항상 흰 종이 + 어두운 잉크로 합성한다(다크 모드에서도 인식 가능) */
  const maxW = 1200;
  const w = board.w || 1, h = board.h || 1;
  const scale = Math.min(1, maxW / w);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * scale));
  c.height = Math.max(1, Math.round(h * scale));
  const x = c.getContext('2d');
  x.fillStyle = '#FFFFFF';
  x.fillRect(0, 0, c.width, c.height);
  x.save();
  x.scale(scale, scale);
  for (const s of board.strokes) {
    if (s.type === 'text') { drawHandwriting(x, s.text, w, h, s.seed, INK_LIGHT); continue; }
    const pts = s.points || [];
    if (!pts.length) continue;
    const color = s.tool === 'eraser' ? '#FFFFFF' : (LIGHT_OF_DARK[s.color] || s.color);
    if (pts.length === 1) { dot(x, pts[0], s.width, color, false); continue; }
    for (let i = 1; i < pts.length; i++) strokeSeg(x, pts[i - 1], pts[i], s.width, color, false);
  }
  x.restore();
  return c.toDataURL('image/png');
}

async function callGemini(dataUrl, signal) {
  const key = getKey(), model = getModel();
  const b64 = dataUrl.split(',')[1];
  const gen = {
    responseMimeType: 'application/json',
    responseSchema: SCHEMA,
    maxOutputTokens: 8192
  };
  // Gemini 3 계열은 temperature가 폐기되어 무시됩니다(2.x 호환 옵션에서만 전송)
  if (model.startsWith('gemini-2.')) gen.temperature = 0.15;
  const body = {
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: 'image/png', data: b64 } },
        { text: PROMPT }
      ]
    }],
    generationConfig: gen,
    safetySettings: []
  };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = json?.error?.message || `HTTP ${res.status}`;
    const err = new Error(msg); err.status = res.status; throw err;
  }
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text = parts.map(p => p.text || '').join('').trim();
  if (!text) throw new Error('인식 결과가 비어 있어요. 조금 더 크게 써 보세요.');
  const clean = text.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  let data;
  try { data = JSON.parse(clean); }
  catch (e) {
    const s = clean.indexOf('{'), t = clean.lastIndexOf('}');
    if (s >= 0 && t > s) data = JSON.parse(clean.slice(s, t + 1));
    else throw new Error('결과를 해석하지 못했어요. 다시 시도해 주세요.');
  }
  return normalize(data);
}

function normalize(d) {
  const tokens = (d.tokens || []).map(t => ({
    s: t.surface || '', r: t.ruby || '', d: t.dictionary || t.surface || '',
    pos: POS[t.posKey] ? t.posKey : 'other', posKo: t.pos || '',
    grammar: t.grammar || '', meaning: t.meaning || '', note: t.note || ''
  }));
  const ruby = Array.isArray(d.ruby) && d.ruby.length
    ? d.ruby.map(x => [x.b || '', x.r || null])
    : [[d.original || '', null]];
  return {
    text: d.original || (d.ruby || []).map(x => x.b).join(''),
    reading: d.reading || '',
    romaji: d.romanization || '',
    ko: d.translation || '',
    ruby,
    tokens,
    points: d.points || [],
    examples: (d.examples || []).map(e => ({ jp: e.jp, rd: e.rd || '', ko: e.ko }))
  };
}

function errMessage(e) {
  if (e?.name === 'AbortError') return '시간이 너무 오래 걸려요. 잠시 뒤 다시 시도해 주세요.';
  const s = e?.status;
  if (s === 400) return '요청이 거절됐어요. API 키와 모델 이름을 확인해 주세요.';
  if (s === 403) return 'API 키 권한이 없어요. 키를 새로 만들어 다시 넣어 주세요.';
  if (s === 404) return '모델을 찾을 수 없어요. 설정의 모델에서 gemini-3.5-flash-lite(무료·빠름)를 골라 주세요.';
  if (s === 429) return '무료 사용량을 잠시 넘었어요. 1분 뒤 다시 시도해 주세요.';
  if (s >= 500) return 'Gemini 서버가 잠시 불안정해요. 조금 뒤 다시 시도해 주세요.';
  if (e instanceof TypeError) return '네트워크에 연결하지 못했어요. 연결을 확인해 주세요.';
  return e?.message || '분석에 실패했어요.';
}

function renderError(msg, canRetry = true) {
  $('#panelMeta').innerHTML = '';
  panelInner.innerHTML = `
    <div class="err-card">
      <div class="err-ico" aria-hidden="true">!</div>
      <h3>분석 중 문제가 생겼어요</h3>
      <p>${esc(msg)}</p>
      <div class="result-actions" style="margin-top:14px">
        ${canRetry ? '<button class="ra" id="errRetry">다시 시도</button>' : ''}
        <button class="ra" id="errSet">설정 열기</button>
      </div>
    </div>
    <div class="empty" style="padding-top:14px">
      <h3>이렇게 해 볼 수 있어요</h3>
      <div class="tips" style="margin-top:12px">
        <div class="tip"><span class="n">1</span><span>설정에서 키를 다시 확인하고 <b>연결 테스트</b>가 초록색으로 뜨는지 봐 주세요.</span></div>
        <div class="tip"><span class="n">2</span><span>무료 한도는 1분에 몇 번으로 제한돼요. 잠시 뒤 다시 시도해도 됩니다.</span></div>
        <div class="tip"><span class="n">3</span><span>키 없이도 <b>샘플 3종</b>의 분석은 그대로 볼 수 있어요.</span></div>
      </div>
    </div>`;
  $('#errRetry')?.addEventListener('click', () => runAnalyze());
  $('#errSet').addEventListener('click', openSettings);
}

async function runAnalyze() {
  if (busy) return;
  if (!board.strokes.length) { toast('먼저 종이에 일본어를 써 주세요'); board.ink.focus?.(); return; }
  const key = getKey();
  if (!key) {
    if (board.lastSample != null) { showSample(board.lastSample, { silent: true }); toast('API 키 없이 내장 분석을 보여 드려요'); }
    else { openSettings(); toast('API 키를 넣으면 내 손글씨를 인식해요'); }
    return;
  }
  busy = true;
  const btn = $('#btnAnalyze'), label = $('#analyzeLabel');
  btn.disabled = true;
  label.innerHTML = '<span class="spin"></span>';
  skeleton('손글씨를 읽는 중…');
  const stages = ['손글씨를 읽는 중…', '단어를 쪼개는 중…', '문법을 정리하는 중…'];
  let si = 0;
  const stageT = setInterval(() => { const el = $('#loadLabel'); if (el) el.textContent = stages[++si % stages.length]; }, 2600);
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), 75000);
  try {
    const data = await callGemini(exportPNG(), ctrl.signal);
    clearInterval(stageT); clearTimeout(to);
    renderAnalysis(data, getModel().replace('gemini-', 'Gemini '));
    saveHistory({ ...data, ts: Date.now() });
    busy = false; btn.disabled = false; label.textContent = '문법 분석하기';
  } catch (e) {
    clearInterval(stageT); clearTimeout(to);
    renderError(errMessage(e));
    busy = false; btn.disabled = false; label.textContent = '문법 분석하기';
  }
}
$('#btnAnalyze').addEventListener('click', runAnalyze);

/* ============================================================
   SAMPLES
   ============================================================ */
function toAnalysis(s) {
  return {
    text: s.text, reading: s.reading, romaji: s.romaji, ko: s.ko,
    ruby: s.ruby, tokens: s.tokens, points: s.points, examples: s.examples
  };
}
async function ensureFontsForSamples() {
  if (!document.fonts) return;
  try {
    await Promise.race([
      Promise.all(SAMPLES.map(s => document.fonts.load('48px "Klee One"', s.text))),
      new Promise(r => setTimeout(r, 2500))
    ]);
  } catch (e) {}
}
async function showSample(i, opts = {}) {
  const s = SAMPLES[i];
  if (!s) return;
  await ensureFont(s.text);
  board.strokes = [{ type: 'text', text: s.text, seed: 8123 + i * 977 }];
  board.hist = [[]]; board.hi = 0;
  board.lastSample = i;
  renderAll(); commit();
  const a = toAnalysis(s);
  renderAnalysis(a, '샘플 ' + pad2(i + 1) + ' · ' + SAMPLE_TAGS[i]);
  if (!opts.silent) { saveHistory(a); }
  $$('#sampleChips .chip').forEach((c, k) => c.classList.toggle('on', k === i));
  if (window.innerWidth <= 699) {
    setTimeout(() => {
      const panel = $('.panel');
      if (!panel) return;
      const y = panel.getBoundingClientRect().top + window.scrollY - 8;
      window.scrollTo({ top: y, behavior: 'smooth' });
    }, 140);
  }
}
$$('#sampleChips .chip').forEach(b => b.addEventListener('click', async () => {
  b.disabled = true;
  await showSample(+b.dataset.sample);
  b.disabled = false;
}));

/* ============================================================
   SETTINGS
   ============================================================ */
function openSettings() {
  $('#apiKey').value = getKey();
  $('#model').value = getModel();
  $('#testOut').className = 'test-out';
  $('#testOut').textContent = '';
  $('#modalWrap').classList.add('show');
  setTimeout(() => { if (!getKey()) $('#apiKey').focus(); }, 240);
}
function closeSettings() { $('#modalWrap').classList.remove('show'); }
$('#btnSettings').addEventListener('click', openSettings);
$('#btnCancel').addEventListener('click', closeSettings);
$('#modalWrap').addEventListener('click', e => { if (e.target === $('#modalWrap')) closeSettings(); });
$('#btnReveal').addEventListener('click', () => {
  const i = $('#apiKey');
  i.type = i.type === 'password' ? 'text' : 'password';
  $('#btnReveal').textContent = i.type === 'password' ? '보기' : '가리기';
});
$('#btnSave').addEventListener('click', () => {
  const k = $('#apiKey').value.trim();
  LS.set('apiKey', k);
  LS.set('model', $('#model').value);
  statusSync();
  closeSettings();
  toast(k ? '키를 저장했어요 · 이제 내 손글씨를 인식합니다' : '키를 비웠어요 · 샘플 데모로 동작합니다');
});
$('#model').addEventListener('change', () => { if ($('#modalWrap').classList.contains('show')) return; });
$('#apiKey').addEventListener('input', () => { $('#testOut').className = 'test-out'; });
async function testConnection() {
  const out = $('#testOut');
  const key = $('#apiKey').value.trim();
  const model = $('#model').value;
  if (!key) { out.className = 'test-out show err'; out.textContent = '키를 먼저 입력해 주세요.'; return; }
  out.className = 'test-out show'; out.textContent = '연결 확인 중…';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}?key=${encodeURIComponent(key)}`);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j?.error?.message || 'HTTP ' + r.status), { status: r.status });
    out.className = 'test-out show ok';
    out.textContent = `연결됐어요 · ${j.displayName || model}`;
  } catch (e) {
    out.className = 'test-out show err';
    const s = e?.status;
    if (s === 404) {
      out.textContent = `이 키로는 선택한 모델(${model})을 쓸 수 없어요 · 모델에서 gemini-3.5-flash-lite(무료·빠름) 또는 gemini-3.8-flash(고성능)를 골라 주세요.`;
    } else if (s === 400 || s === 403) {
      out.textContent = `${errMessage(e)} · AI Studio에서 키를 열고 Copy key로 AQ… 전체를 다시 넣어 주세요.`;
    } else {
      out.textContent = errMessage(e);
    }
  }
}
$('#model').addEventListener('change', testConnection);
$('#apiKey').addEventListener('blur', () => { if ($('#apiKey').value.trim().length > 20) testConnection(); });
$('#btnResetData').addEventListener('click', () => {
  if (!confirm('복습 노트에 저장된 분석 기록을 모두 지울까요? 되돌릴 수 없어요.')) return;
  LS.del('history');
  renderHistory();
  toast('분석 기록을 모두 지웠어요');
});

/* ============================================================
   KEYBOARD
   ============================================================ */
window.addEventListener('keydown', e => {
  const meta = e.metaKey || e.ctrlKey;
  if (meta && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if (meta && e.key === 'Enter') { e.preventDefault(); runAnalyze(); return; }
  if (e.key === 'Escape') { closeDrawer(); closeSettings(); return; }
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
  if (e.key === 'e' || e.key === 'E') { $('#btnEraser').click(); }
  if (e.key === '1' || e.key === '2' || e.key === '3') { $$('.wdot')[+e.key - 1].click(); }
});

/* ============================================================
   BOOT
   ============================================================ */
function restorePrefs() {
  const w = LS.get('width', 2.6);
  const c = LS.get('color', INK_LIGHT);
  let g = LS.get('guide', 'dot');
  if (g === 'plain') g = 'dot';
  const p = LS.get('penOnly', null);
  board.width = w;
  board.guideStyle = g;
  if (p !== null) { board.penOnly = !!p; }
  $$('.wdot').forEach(b => b.classList.toggle('on', parseFloat(b.dataset.w) === w));
  const sw = $$('.sw').find(b => b.dataset.color === c) || $$('.sw')[0];
  $$('.sw').forEach(b => {
    b.classList.toggle('on', b === sw);
    b.querySelector('i').style.background = swatchColor(b, isDark());
  });
  board.color = swatchColor(sw, isDark());
  $$('[data-guide]').forEach(b => b.classList.toggle('on', b.dataset.guide === g));
  $('#btnPenOnly').classList.toggle('on', board.penOnly);
  $('#sheet').classList.toggle('pen-only', board.penOnly);
}

(function boot() {
  restorePrefs();
  statusSync();
  renderHistory();
  updateHint();
  syncUndoRedo();
  resizeBoard();
  new ResizeObserver(() => resizeBoard()).observe($('#sheet'));
  ensureFontsForSamples().then(() => { if (board.strokes.length) renderAll(); });
  window.addEventListener('orientationchange', () => setTimeout(resizeBoard, 350));

  /* 테마가 바뀌면 종이·잉크·가이드를 함께 갱신 */
  themeHooks.push(t => {
    const dark = t === 'dark';
    /* 기존 획의 색도 명도에 맞춰 바꿔, 테마를 바꿔도 글씨가 보이게 한다 */
    const map = dark
      ? { '#14161C': '#F2F4F8', '#3A4BD8': '#A9B4FF', '#D23F2E': '#FF9C86', '#1C1C1E': '#F2F4F8', '#2A3C6B': '#A9B4FF', '#B0341F': '#FF9C86' }
      : { '#F2F4F8': '#14161C', '#A9B4FF': '#3A4BD8', '#FF9C86': '#D23F2E' };
    const remap = list => list.forEach(s => { if (s && s.color && map[s.color]) s.color = map[s.color]; });
    remap(board.strokes);
    board.hist.forEach(remap);
    $$('.sw').forEach(b => { b.querySelector('i').style.background = swatchColor(b, dark); });
    const on = $$('.sw').find(b => b.classList.contains('on'));
    if (on) board.color = swatchColor(on, dark);
    drawGuide();
    renderAll();
    updateHint();
  });

  /* ---- test hooks ---- */
  window.__np = {
    boardState: () => ({
      strokes: board.strokes.length, hist: board.hist.length, hi: board.hi,
      guide: board.guideStyle, penOnly: board.penOnly, tool: board.tool,
      width: board.width, color: board.color,
      inkPixels: (() => { try { const d = ictx.getImageData(0, 0, board.ink.width, board.ink.height).data; let n = 0; for (let i = 3; i < d.length; i += 40) if (d[i] > 8) n++; return n; } catch (e) { return -1; } })()
    }),
    history: loadHistory,
    current: () => current,
    showSample, runAnalyze, openSettings, closeSettings, openDrawer, closeDrawer,
    toast, resizeBoard, exportPNG
  };
})();
</script>
</body>
</html>
