const SUPABASE_URL = 'https://vxnbzbszpvxtudyzvenf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_xdxRt760MATR69nbjeKiLg_RU1raaGY';
const STORAGE_BUCKET = 'tesuri-images';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const EXPORT_SIZE = 1000;
const ZOOM_RANGE = { min: 1, max: 4 };

// つきかたを増やすときはここに追加
const ATTACH_VARIANTS = [
  { id: 1, label: 'つきかた 1' },
  { id: 2, label: 'つきかた 2' },
  { id: 3, label: 'つきかた 3' }
];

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
  state.selection = { bg: 1, shape: 1, attach: ATTACH_VARIANTS[0]?.id ?? 1 };
  updateSelectionPreview();
  openModal('modal-select');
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
    img.onerror = () => { img.onerror = null; img.src = fallbackImage(state.selection.bg, state.selection.shape, v.id); };
    btn.appendChild(img);
    btn.onclick = () => { state.selection.attach = v.id; updateSelectionPreview(); };
    strip.appendChild(btn);
  });
}

function updateSelectionPreview() {
  const { bg, shape, attach } = state.selection;
  const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
  setText('btn-cycle-bg', `背景 ${bg} ▶`);
  setText('btn-cycle-shape', `形 ${shape} ▶`);
  setText('btn-cycle-attach', `つき方 ${attach} ▶`);

  const img = document.getElementById('select-preview-img');
  if (img) {
    img.src = getSituationImageUrl(bg, shape, attach);
    img.onerror = () => { img.onerror = null; img.src = fallbackImage(bg, shape, attach); };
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
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, { x: e.clientX - r.left, y: e.clientY - r.top });
    clampPan(canvas); canvas.renderAll();
  }, { passive: false });
}

// ズーム/パンを退避して全体画角（EXPORT_SIZE）で書き出す
function exportFullCanvas(canvas) {
  const prevVpt = [...canvas.viewportTransform];
  canvas.setViewportTransform([1, 0, 0, 1, 0, 0]);
  const url = canvas.toDataURL({ format: 'png', multiplier: EXPORT_SIZE / canvas.getWidth() });
  canvas.setViewportTransform(prevVpt);
  return url;
}

function initDrawCanvas() {
  const size = document.getElementById('canvas-wrapper').clientWidth;
  fabricCanvas?.dispose();
  state.isPanZoomMode = false;

  fabricCanvas = new fabric.Canvas('draw-canvas', {
    width: size, height: size, isDrawingMode: true, selection: false, skipTargetFind: true
  });
  fabricCanvas.freeDrawingBrush.color = '#e63946';
  fabricCanvas.freeDrawingBrush.width = Math.max(4, Math.round(size * 0.012));
  fabricCanvas.on('path:created', ({ path }) => { path.selectable = path.evented = false; });

  const { bg, shape, attach } = state.selection;
  fabric.Image.fromURL(getSituationImageUrl(bg, shape, attach), (img) => {
    if (!img?.width) return;
    fabricCanvas.setBackgroundImage(img, fabricCanvas.renderAll.bind(fabricCanvas), {
      scaleX: size / img.width, scaleY: size / img.height
    });
  }, { crossOrigin: 'anonymous' });

  applyMode();
  const upper = fabricCanvas.upperCanvasEl;
  if (upper) bindPanZoom(fabricCanvas, upper);
}

// --- 一覧・投稿 ---
function renderPostList() {
  const grid = document.getElementById('post-grid');
  const bg = document.getElementById('filter-bg').value;
  const shape = document.getElementById('filter-shape').value;
  const attach = document.getElementById('filter-attach').value;

  const list = state.posts.filter((p) =>
    (!bg || String(p.background_id) === bg) &&
    (!shape || String(p.shape_id) === shape) &&
    (!attach || String(p.attachment_id) === attach)
  );

  grid.innerHTML = '';
  document.getElementById('empty-message').classList.toggle('hidden', list.length > 0);

  list.forEach((post) => {
    const div = document.createElement('div');
    div.className = 'post-thumb';
    div.innerHTML = `<img src="${post.image_url}" alt="投稿画像">`;
    div.onclick = () => {
      document.getElementById('detail-img').src = post.image_url;
      document.getElementById('detail-purpose').textContent = post.purpose;
      document.getElementById('detail-date').textContent = formatDate(post.created_at);
      document.getElementById('detail-nickname').textContent = post.nickname ? `by ${post.nickname}` : '';
      openModal('modal-detail');
    };
    grid.appendChild(div);
  });
}

async function submitPost(purpose) {
  if (state.isSubmitting) return;
  state.isSubmitting = true;
  const btn = document.getElementById('btn-submit-post');
  const orig = btn.textContent;
  btn.disabled = true; btn.textContent = '投稿中...';

  try {
    const fileName = `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
    const { error: upErr } = await supabaseClient.storage.from(STORAGE_BUCKET)
      .upload(fileName, dataUrlToBlob(state.tempCompletedImage), { contentType: 'image/png', cacheControl: '3600' });
    if (upErr) throw upErr;

    const { data: { publicUrl } } = supabaseClient.storage.from(STORAGE_BUCKET).getPublicUrl(fileName);
    const { data: rows, error: insErr } = await supabaseClient.from('posts').insert([{
      image_url: publicUrl, purpose, nickname: state.nickname,
      background_id: state.selection.bg, shape_id: state.selection.shape, attachment_id: state.selection.attach
    }]).select();
    if (insErr) throw insErr;

    if (rows?.[0]) state.posts.unshift(rows[0]); else await fetchPosts();
    ['filter-bg', 'filter-shape', 'filter-attach'].forEach((id) => { document.getElementById(id).value = ''; });
    renderPostList();
    showScreen('screen-list');
  } catch (err) {
    console.error('投稿エラー:', err);
    alert('投稿に失敗しました。');
    btn.disabled = false;
  } finally {
    btn.textContent = orig;
    state.isSubmitting = false;
  }
}

// --- イベント ---
function bindEvents() {
  const on = (id, ev, fn) => document.getElementById(id)?.addEventListener(ev, fn);

  ['filter-bg', 'filter-shape', 'filter-attach'].forEach((id) => on(id, 'change', renderPostList));
  on('btn-edit-nickname', 'click', () => openNicknameModal(false));
  on('btn-start-post', 'click', () => (state.nickname ? openSelectModal() : openNicknameModal(true)));

  on('input-nickname', 'input', (e) => {
    document.getElementById('btn-save-nickname').disabled = !e.target.value.trim();
  });
  on('btn-save-nickname', 'click', () => {
    const name = document.getElementById('input-nickname').value.trim();
    if (!name) return;
    state.nickname = name;
    localStorage.setItem('tesuri_nickname', name);
    updateNicknameUI();
    closeModal('modal-nickname');
    if (state.isFirstPostFlow) openSelectModal();
  });
  on('btn-cancel-nickname', 'click', () => closeModal('modal-nickname'));

  [
    ['btn-cycle-bg', 'bg', 3],
    ['btn-cycle-shape', 'shape', 3]
  ].forEach(([id, key, max]) => on(id, 'click', () => {
    state.selection[key] = (state.selection[key] % max) + 1;
    updateSelectionPreview();
  }));
  on('btn-cycle-attach', 'click', () => {
    const ids = ATTACH_VARIANTS.map((v) => v.id);
    state.selection.attach = ids[(ids.indexOf(state.selection.attach) + 1) % ids.length] ?? 1;
    updateSelectionPreview();
  });

  on('backdrop-select', 'click', () => closeModal('modal-select'));
  on('btn-start-draw', 'click', () => { closeModal('modal-select'); showScreen('screen-draw'); initDrawCanvas(); });
  on('btn-back-to-select', 'click', () => { showScreen('screen-list'); openSelectModal(); });
  on('btn-toggle-mode', 'click', () => { state.isPanZoomMode = !state.isPanZoomMode; applyMode(); });
  on('btn-clear-canvas', 'click', () => { fabricCanvas?.clear(); initDrawCanvas(); });

  on('btn-done-draw', 'click', () => {
    state.tempCompletedImage = exportFullCanvas(fabricCanvas);
    document.getElementById('completed-preview').src = state.tempCompletedImage;
    document.getElementById('input-purpose').value = '';
    document.getElementById('btn-submit-post').disabled = true;
    showScreen('screen-purpose');
  });
  on('btn-back-to-draw', 'click', () => showScreen('screen-draw'));

  on('input-purpose', 'input', (e) => {
    document.getElementById('btn-submit-post').disabled = !e.target.value.trim() || state.isSubmitting;
  });
  on('btn-submit-post', 'click', () => {
    const purpose = document.getElementById('input-purpose').value.trim();
    if (purpose) submitPost(purpose);
  });
  on('backdrop-detail', 'click', () => closeModal('modal-detail'));
}
