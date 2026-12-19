const SUPABASE_URL = 'https://vxnbzbszpvxtudyzvenf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_xdxRt760MATR69nbjeKiLg_RU1raaGY';
const STORAGE_BUCKET = 'tesuri-images';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const EXPORT_SIZE = 1000;
const ZOOM_RANGE = { min: 1, max: 4 };

const BG_VARIANTS = [
  { id: 1, label: '環境 1' },
  { id: 2, label: '環境 2' },
  { id: 3, label: '環境 3' }
];

const SHAPE_VARIANTS = [
  { id: 1, label: '短め' },
  { id: 2, label: '中くらい' },
  { id: 3, label: '長め' }
];

// 横スクロール確認用に8件（増やすときはここを変更）
const ATTACH_VARIANTS = Array.from({ length: 8 }, (_, i) => ({
  id: i + 1,
  label: `つきかた ${i + 1}`
}));

// 実在する画像だけ登録（未登録は仮画像へ逃がして404を防ぐ）
const AVAILABLE_IMAGES = new Set([
  'images/bg1_shape1_attach1.png',
  'images/bg2_shape1_attach1.png'
]);

const state = {
  nickname: localStorage.getItem('tesuri_nickname') || '',
  isFirstPostFlow: false,
  selection: { bg: 1, shape: 1, attach: 1 },
  tempCompletedImage: '',
  posts: [],
  isSubmitting: false,
  isPanZoomMode: false
};

let fabricCanvas = null;

// --- 画像ヘルパー ---
function fallbackImage(bg, shape, attach) {
  const c = document.createElement('canvas');
  c.width = c.height = 600;
  const ctx = c.getContext('2d');
  ctx.fillStyle = ['#eef6f0', '#eef2f8', '#fdf5ec'][(bg - 1) % 3];
  ctx.fillRect(0, 0, 600, 600);
  ctx.fillStyle = '#666';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`仮: 背景${bg} / 形${shape} / つき方${attach}`, 24, 44);
  return c.toDataURL('image/png');
}

function getSituationImageUrl(bg, shape, attach) {
  const path = `images/bg${bg}_shape${shape}_attach${attach}.png`;
  return AVAILABLE_IMAGES.has(path) ? path : fallbackImage(bg, shape, attach);
}

const dataUrlToBlob = (url) => {
  const [meta, b64] = url.split(',');
  const mime = meta.match(/:(.*?);/)[1];
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  return new Blob([bytes], { type: mime });
};

const formatDate = (iso) => {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// --- 初期化・取得 ---
document.addEventListener('DOMContentLoaded', async () => {
  updateNicknameUI();
  bindEvents();
  await fetchPosts();
});

async function fetchPosts() {
  const { data, error } = await supabaseClient
    .from('posts').select('*').order('created_at', { ascending: false });
  if (error) return console.error('取得失敗:', error);
  state.posts = data || [];
  renderPostList();
}

// --- 画面・モーダル ---
const showScreen = (id) => {
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  document.getElementById(id).classList.add('active');
  scrollTo(0, 0);
};
const openModal = (id) => document.getElementById(id).classList.remove('hidden');
const closeModal = (id) => document.getElementById(id).classList.add('hidden');

// --- ニックネーム・選択 ---
function updateNicknameUI() {
  const el = document.getElementById('btn-edit-nickname');
  if (el) el.textContent = state.nickname || '未設定';
}

function openNicknameModal(afterSelect) {
  state.isFirstPostFlow = afterSelect;
  const input = document.getElementById('input-nickname');
  input.value = state.nickname;
  document.getElementById('btn-save-nickname').disabled = !input.value.trim();
  openModal('modal-nickname');
  input.focus();
}

function openSelectModal() {
  state.selection = {
    bg: BG_VARIANTS[0]?.id ?? 1,
    shape: SHAPE_VARIANTS[0]?.id ?? 1,
    attach: ATTACH_VARIANTS[0]?.id ?? 1
  };
  updateSelectionPreview();
  openModal('modal-select');
}

function renderPills(containerId, items, key) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = '';

  items.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `pill-btn${state.selection[key] === item.id ? ' is-selected' : ''}`;
    btn.textContent = item.label;
    btn.onclick = () => {
      state.selection[key] = item.id;
      updateSelectionPreview();
    };
    el.appendChild(btn);
  });
}

function renderAttachStrip() {
  const strip = document.getElementById('attach-strip');
  if (!strip) return;
  strip.innerHTML = '';

  ATTACH_VARIANTS.forEach((v) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `attach-card${v.id === state.selection.attach ? ' is-selected' : ''}`;
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = v.label;
    img.src = getSituationImageUrl(state.selection.bg, state.selection.shape, v.id);
    img.onerror = () => {
      img.onerror = null;
      img.src = fallbackImage(state.selection.bg, state.selection.shape, v.id);
    };
    btn.appendChild(img);
    btn.onclick = () => {
      state.selection.attach = v.id;
      updateSelectionPreview();
    };
    strip.appendChild(btn);
  });
}

function updateSelectionPreview() {
  renderPills('bg-pills', BG_VARIANTS, 'bg');
  renderPills('shape-pills', SHAPE_VARIANTS, 'shape');

  const { bg, shape, attach } = state.selection;
  const setText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setText('btn-cycle-bg', `背景 ${bg} ▶`);
  setText('btn-cycle-shape', `形 ${shape} ▶`);
  setText('btn-cycle-attach', `つき方 ${attach} ▶`);

  const img = document.getElementById('select-preview-img');
  if (img) {
    img.src = getSituationImageUrl(bg, shape, attach);
    img.onerror = () => {
      img.onerror = null;
      img.src = fallbackImage(bg, shape, attach);
    };
  }
  renderAttachStrip();
}

// --- 描画・ズーム/パン ---
function applyMode() {
  const btn = document.getElementById('btn-toggle-mode');
  if (btn) btn.textContent = state.isPanZoomMode ? '描くモードに戻る' : '動かす（拡大・移動）';
  if (!fabricCanvas) return;
  fabricCanvas.isDrawingMode = !state.isPanZoomMode;
  fabricCanvas.selection = false;
  fabricCanvas.skipTargetFind = true;
  fabricCanvas.discardActiveObject();
  fabricCanvas.requestRenderAll();
}

function clampPan(canvas) {
  const z = canvas.getZoom();
  const vpt = canvas.viewportTransform;
  const size = canvas.getWidth();
  const scaled = size * z;
  const clampAxis = (i) => {
    vpt[i] = scaled <= size ? (size - scaled) / 2 : Math.min(0, Math.max(size - scaled, vpt[i]));
  };
  clampAxis(4);
  clampAxis(5);
}

function bindPanZoom(canvas, el) {
  const dist = (a, b) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const mid = (a, b, r) => ({ x: (a.clientX + b.clientX) / 2 - r.left, y: (a.clientY + b.clientY) / 2 - r.top });
  let drag = null, pinch = null;

  const zoomAt = (factor, pt) => {
    const next = Math.min(ZOOM_RANGE.max, Math.max(ZOOM_RANGE.min, canvas.getZoom() * factor));
    canvas.zoomToPoint(new fabric.Point(pt.x, pt.y), next);
  };

  el.addEventListener('touchstart', (e) => {
    if (!state.isPanZoomMode) return;
    const r = el.getBoundingClientRect();
    if (e.touches.length === 2) {
      drag = null;
      pinch = { d: dist(e.touches[0], e.touches[1]), m: mid(e.touches[0], e.touches[1], r) };
    } else if (e.touches.length === 1) {
      pinch = null;
      drag = { x: e.touches[0].clientX - r.left, y: e.touches[0].clientY - r.top };
    }
  }, { passive: true });

  el.addEventListener('touchmove', (e) => {
    if (!state.isPanZoomMode) return;
    const r = el.getBoundingClientRect();
    if (e.touches.length === 2 && pinch) {
      e.preventDefault();
      const d = dist(e.touches[0], e.touches[1]);
      const m = mid(e.touches[0], e.touches[1], r);
      zoomAt(d / pinch.d, m);
      canvas.relativePan(new fabric.Point(m.x - pinch.m.x, m.y - pinch.m.y));
      clampPan(canvas); canvas.renderAll();
      pinch = { d, m };
    } else if (e.touches.length === 1 && drag) {
      e.preventDefault();
      const cur = { x: e.touches[0].clientX - r.left, y: e.touches[0].clientY - r.top };
      canvas.relativePan(new fabric.Point(cur.x - drag.x, cur.y - drag.y));
      clampPan(canvas); canvas.renderAll();
      drag = cur;
    }
  }, { passive: false });

  const endTouch = () => { drag = null; pinch = null; };
  el.addEventListener('touchend', endTouch, { passive: true });
  el.addEventListener('touchcancel', endTouch, { passive: true });

  el.addEventListener('wheel', (e) => {
    if (!state.isPanZoomMode) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    zoomAt
