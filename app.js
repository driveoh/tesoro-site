// ==========================================
// Supabase 設定（ご自身の値に書き換えてください）
// ==========================================
const SUPABASE_URL = 'https://vxnbzbszpvxtudyzvenf.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_xdxRt760MATR69nbjeKiLg_RU1raaGY';
const STORAGE_BUCKET = 'tesuri-images';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

// ==========================================
// 出力解像度・ズーム設定
// ==========================================
const EXPORT_SIZE = 1000;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

// ==========================================
// 状態管理
// ==========================================
const state = {
  nickname: localStorage.getItem('tesuri_nickname') || '',
  isFirstPostFlow: false,
  selection: {
    bg: 1,
    shape: 1,
    attach: 1
  },
  tempCompletedImage: '',
  posts: [],
  isSubmitting: false,
  isPanZoomMode: false
};

let fabricCanvas = null;

// ==========================================
// 仮画像の生成ヘルパー（本番では images/bgX_shapeY_attachZ.png に差し替え）
// ==========================================
function getSituationImageUrl(bg, shape, attach) {
  if (bg === 1 && shape === 1 && attach === 1) {
    return 'images/bg1_shape1_attach1.png';
  }
  if (bg === 2 && shape === 1 && attach === 1) {
    return 'images/bg2_shape1_attach1.png';
  }

  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 600;
  const ctx = canvas.getContext('2d');

  const bgColors = ['#eef6f0', '#eef2f8', '#fdf5ec'];
  ctx.fillStyle = bgColors[bg - 1];
  ctx.fillRect(0, 0, 600, 600);

  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 600; i += 60) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 600); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(600, i); ctx.stroke();
  }

  ctx.strokeStyle = '#666666';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  ctx.beginPath();
  const offsetY = attach === 1 ? 380 : attach === 2 ? 280 : 180;
  if (shape === 1) {
    ctx.moveTo(150, offsetY);
    ctx.lineTo(450, offsetY);
  } else if (shape === 2) {
    ctx.moveTo(150, offsetY + 40);
    ctx.quadraticCurveTo(300, offsetY - 80, 450, offsetY + 40);
  } else {
    ctx.moveTo(150, offsetY);
    ctx.bezierCurveTo(225, offsetY - 70, 375, offsetY + 70, 450, offsetY);
  }
  ctx.stroke();

  ctx.fillStyle = '#888888';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText(`仮素材: 背景${bg} / 形${shape} / つき方${attach}`, 24, 44);

  return canvas.toDataURL('image/png');
}

// Data URL（base64）を Blob に変換してStorageへアップロードしやすくする
function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)[1];
  const binary = atob(parts[1]);
  const len = binary.length;
  const u8arr = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    u8arr[i] = binary.charCodeAt(i);
  }
  return new Blob([u8arr], { type: mime });
}

function formatDate(isoString) {
  const d = new Date(isoString);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// ==========================================
// 初期化処理
// ==========================================
document.addEventListener('DOMContentLoaded', async () => {
  updateNicknameUI();
  setupEventListeners();
  await fetchPostsFromSupabase();
});

// Supabaseから投稿一覧を取得（新着順）
async function fetchPostsFromSupabase() {
  const { data, error } = await supabaseClient
    .from('posts')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    console.error('投稿の取得に失敗しました:', error);
    return;
  }

  state.posts = data || [];
  renderPostList();
}

// ==========================================
// 画面遷移・モーダル制御
// ==========================================
function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(el => el.classList.remove('active'));
  document.getElementById(screenId).classList.add('active');
  window.scrollTo(0, 0);
}

function openModal(modalId) {
  document.getElementById(modalId).classList.remove('hidden');
}

function closeModal(modalId) {
  document.getElementById(modalId).classList.add('hidden');
}

// ==========================================
// ニックネーム管理
// ==========================================
function updateNicknameUI() {
  const badge = document.getElementById('btn-edit-nickname');
  badge.textContent = state.nickname ? state.nickname : '未設定';
}

function openNicknameModal(proceedToSelectAfter) {
  state.isFirstPostFlow = proceedToSelectAfter;
  const input = document.getElementById('input-nickname');
  const saveBtn = document.getElementById('btn-save-nickname');
  input.value = state.nickname;
  saveBtn.disabled = input.value.trim().length === 0;
  openModal('modal-nickname');
  input.focus();
}

// ==========================================
// 背景・手すり選択モーダル
// ==========================================
function openSelectModal() {
  state.selection = { bg: 1, shape: 1, attach: 1 };
  updateSelectionPreview();
  openModal('modal-select');
}

function updateSelectionPreview() {
  const { bg, shape, attach } = state.selection;
  document.getElementById('btn-cycle-bg').textContent = `背景 ${bg} ▶`;
  document.getElementById('btn-cycle-shape').textContent = `形 ${shape} ▶`;
  document.getElementById('btn-cycle-attach').textContent = `つき方 ${attach} ▶`;
  document.getElementById('select-preview-img').src = getSituationImageUrl(bg, shape, attach);
}

// ==========================================
// 「描く / 動かす」モード切替
// ==========================================
function updateModeUI() {
  const btn = document.getElementById('btn-toggle-mode');
  if (btn) {
    btn.textContent = state.isPanZoomMode ? '描くモードに戻る' : '動かす（拡大・移動）';
    btn.setAttribute('aria-pressed', String(state.isPanZoomMode));
  }

  if (fabricCanvas) {
    fabricCanvas.isDrawingMode = !state.isPanZoomMode;
    fabricCanvas.selection = false;
    fabricCanvas.skipTargetFind = true;
    fabricCanvas.discardActiveObject();
    fabricCanvas.requestRenderAll();
  }
}

function setPanZoomMode(enablePanZoom) {
  state.isPanZoomMode = enablePanZoom;
  updateModeUI();
}

// ==========================================
// ビューポート制限
// ==========================================
function clampViewportTransform(canvas) {
  const zoom = canvas.getZoom();
  const vpt = canvas.viewportTransform;
  const width = canvas.getWidth();
  const height = canvas.getHeight();
  const scaledW = width * zoom;
  const scaledH = height * zoom;

  if (scaledW <= width) {
    vpt[4] = (width - scaledW) / 2;
  } else {
    vpt[4] = Math.min(0, Math.max(width - scaledW, vpt[4]));
  }

  if (scaledH <= height) {
    vpt[5] = (height - scaledH) / 2;
  } else {
    vpt[5] = Math.min(0, Math.max(height - scaledH, vpt[5]));
  }
}

// ==========================================
// 「動かすモード」時のパン＆ピンチズーム設定
// ==========================================
function setupPanZoomHandlers(canvas, upperEl) {
  let isDragging = false;
  let lastPoint = null;
  let isPinching = false;
  let lastPinchDist = 0;
  let lastPinchMid = null;

  function getTouchDistance(t1, t2) {
    return Math.hypot(t1.clientX - t2.clientX, t1.clientY - t2.clientY);
  }

  function getMidpoint(t1, t2, rect) {
    return {
      x: (t1.clientX + t2.clientX) / 2 - rect.left,
      y: (t1.clientY + t2.clientY) / 2 - rect.top
    };
  }

  upperEl.addEventListener('touchstart', (e) => {
    if (!state.isPanZoomMode) return;

    const rect = upperEl.getBoundingClientRect();

    if (e.touches.length === 2) {
      isPinching = true;
      isDragging = false;
      lastPinchDist = getTouchDistance(e.touches[0], e.touches[1]);
      lastPinchMid = getMidpoint(e.touches[0], e.touches[1], rect);
    } else if (e.touches.length === 1) {
      isPinching = false;
      isDragging = true;
      lastPoint = {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top
      };
    }
  }, { passive: true });

  upperEl.addEventListener('touchmove', (e) => {
    if (!state.isPanZoomMode) return;

    const rect = upperEl.getBoundingClientRect();

    if (e.touches.length === 2) {
      e.preventDefault();
      isPinching = true;
      isDragging = false;

      const dist = getTouchDistance(e.touches[0], e.touches[1]);
      const mid = getMidpoint(e.touches[0], e.touches[1], rect);

      if (lastPinchDist > 0 && lastPinchMid) {
        const scaleFactor = dist / lastPinchDist;
        const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, canvas.getZoom() * scaleFactor));
        canvas.zoomToPoint(new fabric.Point(mid.x, mid.y), nextZoom);

        const dx = mid.x - lastPinchMid.x;
        const dy = mid.y - lastPinchMid.y;
        canvas.relativePan(new fabric.Point(dx, dy));

        clampViewportTransform(canvas);
        canvas.renderAll();
      }

      lastPinchDist = dist;
      lastPinchMid = mid;
    } else if (e.touches.length === 1 && isDragging && lastPoint) {
      e.preventDefault();

      const currentPoint = {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top
      };

      const dx = currentPoint.x - lastPoint.x;
      const dy = currentPoint.y - lastPoint.y;
      canvas.relativePan(new fabric.Point(dx, dy));
      clampViewportTransform(canvas);
      canvas.renderAll();

      lastPoint = currentPoint;
    }
  }, { passive: false });

  function handleTouchEnd(e) {
    if (!state.isPanZoomMode) return;

    if (e.touches.length === 0) {
      isDragging = false;
      isPinching = false;
      lastPoint = null;
      lastPinchDist = 0;
      lastPinchMid = null;
    } else if (e.touches.length === 1) {
      isPinching = false;
      lastPinchDist = 0;
      lastPinchMid = null;
      const rect = upperEl.getBoundingClientRect();
      isDragging = true;
      lastPoint = {
        x: e.touches[0].clientX - rect.left,
        y: e.touches[0].clientY - rect.top
      };
    }
  }

  upperEl.addEventListener('touchend', handleTouchEnd, { passive: true });
  upperEl.addEventListener('touchcancel', handleTouchEnd, { passive: true });

  // PCでのホイール拡大縮小にも対応
  upperEl.addEventListener('wheel', (e) => {
    if (!state.isPanZoomMode) return;
    e.preventDefault();

    const rect = upperEl.getBoundingClientRect();
    const point = new fabric.Point(e.clientX - rect.left, e.clientY - rect.top);
    const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, canvas.getZoom() * factor));

    canvas.zoomToPoint(point, nextZoom);
    clampViewportTransform(canvas);
    canvas.renderAll();
  }, { passive: false });
}

// ==========================================
// 現在見えている見た目そのままを EXPORT_SIZE (1000x1000) で書き出し
// ==========================================
function exportCurrentViewportAsDataUrl(canvas) {
  const displaySize = canvas.getWidth();
  const ratio = EXPORT_SIZE / displaySize;
  const vpt = canvas.viewportTransform || [1, 0, 0, 1, 0, 0];

  const outCanvas = document.createElement('canvas');
  outCanvas.width = EXPORT_SIZE;
  outCanvas.height = EXPORT_SIZE;
  const ctx = outCanvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, EXPORT_SIZE, EXPORT_SIZE);

  // 現在のビューポート変換 [a, b, c, d, e, f] を EXPORT_SIZE にスケーリングして適用
  ctx.save();
  ctx.transform(
    vpt[0] * ratio,
    vpt[1] * ratio,
    vpt[2] * ratio,
    vpt[3] * ratio,
    vpt[4] * ratio,
    vpt[5] * ratio
  );

  // 1. 背景画像を描画
  const bgImg = canvas.backgroundImage;
  if (bgImg && bgImg._element) {
    const scaleX = bgImg.scaleX || 1;
    const scaleY = bgImg.scaleY || 1;
    const left = bgImg.left || 0;
    const top = bgImg.top || 0;
    ctx.drawImage(
      bgImg._element,
      left,
      top,
      (bgImg.width || bgImg._element.width) * scaleX,
      (bgImg.height || bgImg._element.height) * scaleY
    );
  }

  // 2. 描いた線（パス）を描画
  canvas.getObjects().forEach((obj) => {
    if (obj.type === 'path' && Array.isArray(obj.path)) {
      ctx.save();
      const matrix = obj.calcTransformMatrix();
      ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);

      const pathOffsetX = obj.pathOffset ? obj.pathOffset.x : 0;
      const pathOffsetY = obj.pathOffset ? obj.pathOffset.y : 0;
      ctx.translate(-pathOffsetX, -pathOffsetY);

      ctx.beginPath();
      obj.path.forEach((cmd) => {
        const type = cmd[0];
        if (type === 'M') {
          ctx.moveTo(cmd[1], cmd[2]);
        } else if (type === 'L') {
          ctx.lineTo(cmd[1], cmd[2]);
        } else if (type === 'Q') {
          ctx.quadraticCurveTo(cmd[1], cmd[2], cmd[3], cmd[4]);
        } else if (type === 'C') {
          ctx.bezierCurveTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]);
        } else if (type === 'Z') {
          ctx.closePath();
        }
      });

      ctx.strokeStyle = obj.stroke || '#e63946';
      ctx.lineWidth = obj.strokeWidth || 4;
      ctx.lineCap = obj.strokeLineCap || 'round';
      ctx.lineJoin = obj.strokeLineJoin || 'round';
      ctx.stroke();
      ctx.restore();
    }
  });

  ctx.restore();

  return outCanvas.toDataURL('image/png');
}

// ==========================================
// Fabric.js 描画キャンバスの初期化
// ==========================================
function initDrawCanvas() {
  const wrapper = document.getElementById('canvas-wrapper');
  const size = wrapper.clientWidth;

  if (fabricCanvas) {
    fabricCanvas.dispose();
  }

  state.isPanZoomMode = false;

  fabricCanvas = new fabric.Canvas('draw-canvas', {
    width: size,
    height: size,
    isDrawingMode: true,
    selection: false,
    skipTargetFind: true
  });

  fabricCanvas.freeDrawingBrush.color = '#e63946';
  fabricCanvas.freeDrawingBrush.width = Math.max(4, Math.round(size * 0.012));

  fabricCanvas.on('path:created', (opt) => {
    if (opt && opt.path) {
      opt.path.selectable = false;
      opt.path.evented = false;
    }
  });

  const { bg, shape, attach } = state.selection;
  const imgUrl = getSituationImageUrl(bg, shape, attach);

  fabric.Image.fromURL(imgUrl, (img) => {
    if (!img || !img.width || !img.height) return;
    fabricCanvas.setBackgroundImage(img, fabricCanvas.renderAll.bind(fabricCanvas), {
      scaleX: size / img.width,
      scaleY: size / img.height
    });
  }, { crossOrigin: 'anonymous' });

  updateModeUI();

  const upperEl = fabricCanvas.upperCanvasEl || document.querySelector('#canvas-wrapper .upper-canvas');
  if (upperEl) {
    setupPanZoomHandlers(fabricCanvas, upperEl);
  }
}

function clearDrawingObjects() {
  if (!fabricCanvas) return;
  fabricCanvas.getObjects().forEach((obj) => {
    fabricCanvas.remove(obj);
  });
  fabricCanvas.renderAll();
}

// ==========================================
// 投稿一覧表示 & 絞り込み
// ==========================================
function renderPostList() {
  const grid = document.getElementById('post-grid');
  const emptyMsg = document.getElementById('empty-message');
  const filterBg = document.getElementById('filter-bg').value;
  const filterShape = document.getElementById('filter-shape').value;
  const filterAttach = document.getElementById('filter-attach').value;

  const filtered = state.posts.filter((post) => {
    if (filterBg && String(post.background_id) !== filterBg) return false;
    if (filterShape && String(post.shape_id) !== filterShape) return false;
    if (filterAttach && String(post.attachment_id) !== filterAttach) return false;
    return true;
  });

  grid.innerHTML = '';

  if (filtered.length === 0) {
    emptyMsg.classList.remove('hidden');
    return;
  }

  emptyMsg.classList.add('hidden');

  filtered.forEach((post) => {
    const item = document.createElement('div');
    item.className = 'post-thumb';
    const img = document.createElement('img');
    img.src = post.image_url;
    img.alt = '投稿画像';
    item.appendChild(img);

    item.addEventListener('click', () => openDetailModal(post));
    grid.appendChild(item);
  });
}

function openDetailModal(post) {
  document.getElementById('detail-img').src = post.image_url;
  document.getElementById('detail-purpose').textContent = post.purpose;
  document.getElementById('detail-date').textContent = formatDate(post.created_at);
  document.getElementById('detail-nickname').textContent = post.nickname ? `by ${post.nickname}` : '';
  openModal('modal-detail');
}

// ==========================================
// Supabaseへの投稿処理
// ==========================================
async function submitPostToSupabase(purposeText) {
  if (state.isSubmitting) return;
  state.isSubmitting = true;

  const submitBtn = document.getElementById('btn-submit-post');
  const originalLabel = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = '投稿中...';

  try {
    // 1. 完成画像をPNG BlobにしてStorageへアップロード
    const blob = dataUrlToBlob(state.tempCompletedImage);
    const fileName = `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;

    const { error: uploadError } = await supabaseClient.storage
      .from(STORAGE_BUCKET)
      .upload(fileName, blob, {
        contentType: 'image/png',
        cacheControl: '3600',
        upsert: false
      });

    if (uploadError) throw uploadError;

    // 2. 公開URLを取得
    const { data: publicUrlData } = supabaseClient.storage
      .from(STORAGE_BUCKET)
      .getPublicUrl(fileName);

    const imageUrl = publicUrlData.publicUrl;

    // 3. postsテーブルへレコード挿入
    const { data: insertedRows, error: insertError } = await supabaseClient
      .from('posts')
      .insert([
        {
          image_url: imageUrl,
          purpose: purposeText,
          nickname: state.nickname,
          background_id: state.selection.bg,
          shape_id: state.selection.shape,
          attachment_id: state.selection.attach
        }
      ])
      .select();

    if (insertError) throw insertError;

    // 4. 一覧の先頭に追加して画面を戻す
    if (insertedRows && insertedRows[0]) {
      state.posts.unshift(insertedRows[0]);
    } else {
      await fetchPostsFromSupabase();
    }

    document.getElementById('filter-bg').value = '';
    document.getElementById('filter-shape').value = '';
    document.getElementById('filter-attach').value = '';

    renderPostList();
    showScreen('screen-list');
  } catch (err) {
    console.error('投稿エラー:', err);
    alert('投稿に失敗しました。通信状況やSupabaseの設定を確認してください。');
    submitBtn.disabled = false;
  } finally {
    submitBtn.textContent = originalLabel;
    state.isSubmitting = false;
  }
}

// ==========================================
// イベントリスナー登録
// ==========================================
function setupEventListeners() {
  ['filter-bg', 'filter-shape', 'filter-attach'].forEach((id) => {
    document.getElementById(id).addEventListener('change', renderPostList);
  });

  document.getElementById('btn-edit-nickname').addEventListener('click', () => {
    openNicknameModal(false);
  });

  document.getElementById('btn-start-post').addEventListener('click', () => {
    if (!state.nickname) {
      openNicknameModal(true);
    } else {
      openSelectModal();
    }
  });

  const nicknameInput = document.getElementById('input-nickname');
  const saveNicknameBtn = document.getElementById('btn-save-nickname');
  nicknameInput.addEventListener('input', () => {
    saveNicknameBtn.disabled = nicknameInput.value.trim().length === 0;
  });

  saveNicknameBtn.addEventListener('click', () => {
    const name = nicknameInput.value.trim();
    if (!name) return;
    state.nickname = name;
    localStorage.setItem('tesuri_nickname', name);
    updateNicknameUI();
    closeModal('modal-nickname');

    if (state.isFirstPostFlow) {
      openSelectModal();
    }
  });

  document.getElementById('btn-cancel-nickname').addEventListener('click', () => {
    closeModal('modal-nickname');
  });

  document.getElementById('btn-cycle-bg').addEventListener('click', () => {
    state.selection.bg = (state.selection.bg % 3) + 1;
    updateSelectionPreview();
  });
  document.getElementById('btn-cycle-shape').addEventListener('click', () => {
    state.selection.shape = (state.selection.shape % 3) + 1;
    updateSelectionPreview();
  });
  document.getElementById('btn-cycle-attach').addEventListener('click', () => {
    state.selection.attach = (state.selection.attach % 3) + 1;
    updateSelectionPreview();
  });

  document.getElementById('backdrop-select').addEventListener('click', () => {
    closeModal('modal-select');
  });

  document.getElementById('btn-start-draw').addEventListener('click', () => {
    closeModal('modal-select');
    showScreen('screen-draw');
    initDrawCanvas();
  });

  document.getElementById('btn-back-to-select').addEventListener('click', () => {
    showScreen('screen-list');
    openSelectModal();
  });

  const toggleModeBtn = document.getElementById('btn-toggle-mode');
  if (toggleModeBtn) {
    toggleModeBtn.addEventListener('click', () => {
      setPanZoomMode(!state.isPanZoomMode);
    });
  }

  document.getElementById('btn-clear-canvas').addEventListener('click', () => {
    clearDrawingObjects();
  });

  document.getElementById('btn-done-draw').addEventListener('click', () => {
    state.tempCompletedImage = exportCurrentViewportAsDataUrl(fabricCanvas);
    document.getElementById('completed-preview').src = state.tempCompletedImage;

    const purposeInput = document.getElementById('input-purpose');
    purposeInput.value = '';
    document.getElementById('btn-submit-post').disabled = true;

    showScreen('screen-purpose');
  });

  document.getElementById('btn-back-to-draw').addEventListener('click', () => {
    showScreen('screen-draw');
  });

  const purposeInput = document.getElementById('input-purpose');
  const submitPostBtn = document.getElementById('btn-submit-post');
  purposeInput.addEventListener('input', () => {
    submitPostBtn.disabled = purposeInput.value.trim().length === 0 || state.isSubmitting;
  });

  submitPostBtn.addEventListener('click', () => {
    const purposeText = purposeInput.value.trim();
    if (!purposeText) return;
    submitPostToSupabase(purposeText);
  });

  document.getElementById('backdrop-detail').addEventListener('click', () => {
    closeModal('modal-detail');
  });
}
