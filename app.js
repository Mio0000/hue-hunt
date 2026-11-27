// HUE HUNT — 撮る → 正方形にトリミング → 図鑑カード画像／まとめ画像を生成
// 外部APIなし・サーバーなし。データはすべて端末内のIndexedDBに保存。
// デザイン：Y2K無彩色 × 35mmライトテーブル（有彩色は今日のテーマカラーと写真だけ）
import { MONO, ymd, drawReceipt, drawPureGrid, autoTint, calmHex } from './share.js';

const PHOTO_SIZE = 1080; // 保存する正方形写真の一辺(px)
const FONT = '"Hiragino Maru Gothic ProN", "Hiragino Sans", "Noto Sans JP", "Yu Gothic", sans-serif';
// Webフォント（IBM Plex Mono / Instrument Serif）を読み込んでからCanvasに描く
const fontsReady = (document.fonts
  ? Promise.all([
      document.fonts.load(`600 20px "IBM Plex Mono"`),
      document.fonts.load(`700 20px "IBM Plex Mono"`),
      document.fonts.load(`400 20px "IBM Plex Mono"`),
      document.fonts.load(`40px "Instrument Serif"`),
    ])
  : Promise.resolve()
).catch(() => {});

const FRAMES = [
  { id: 'cheki', label: 'CHEKI' },
  { id: 'retro', label: 'RETRO CAM' },
];

const FILTERS = [
  { id: 'none', label: 'NONE' },
  { id: 'retro', label: 'RETRO' },
  { id: 'film', label: 'FILM' },
  { id: 'mono', label: 'B&W' },
];

// ワンカラー・ウォーク用の色（h:0-360, s,l:0-1）
// test: ど真ん中のその色 / near: その周りの「〜っぽい色」（近い色は NEAR_WEIGHT の重みで数える）
const COLORS = [
  { id: 'red', label: '赤', en: 'RED', hex: '#e53935', test: (h, s, l) => s > 0.35 && l > 0.2 && l < 0.75 && (h >= 345 || h < 12), near: (h, s, l) => s > 0.2 && l > 0.1 && l < 0.85 && (h >= 330 || h < 22) }, // 朱色・えんじ・ワインレッド・ピンク寄りの赤
  { id: 'orange', label: 'オレンジ', en: 'ORANGE', hex: '#fb8c00', test: (h, s, l) => s > 0.55 && l > 0.42 && l < 0.8 && h >= 12 && h < 40, near: (h, s, l) => s > 0.3 && l > 0.2 && l < 0.85 && h >= 5 && h < 50 }, // 朱色・山吹寄り
  { id: 'yellow', label: '黄', en: 'YELLOW', hex: '#fdd835', test: (h, s, l) => s > 0.4 && l > 0.3 && l < 0.88 && h >= 40 && h < 68, near: (h, s, l) => s > 0.28 && l > 0.25 && l < 0.92 && h >= 35 && h < 80 }, // 山吹・黄緑寄り・クリーム
  { id: 'green', label: '緑', en: 'GREEN', hex: '#43a047', test: (h, s, l) => s > 0.22 && l > 0.15 && l < 0.82 && h >= 68 && h < 165, near: (h, s, l) => s > 0.14 && l > 0.08 && l < 0.88 && h >= 58 && h < 180 }, // 黄緑・深緑・青緑
  { id: 'blue', label: '青', en: 'BLUE', hex: '#1e88e5', test: (h, s, l) => s > 0.3 && l > 0.15 && l < 0.85 && h >= 165 && h < 255, near: (h, s, l) => s > 0.16 && l > 0.08 && l < 0.9 && h >= 155 && h < 270 }, // 水色・紺・青紫寄り
  { id: 'purple', label: '紫', en: 'PURPLE', hex: '#8e24aa', test: (h, s, l) => s > 0.22 && l > 0.15 && l < 0.88 && h >= 255 && h < 295, near: (h, s, l) => s > 0.14 && l > 0.08 && l < 0.85 && h >= 240 && h < 318 }, // 藤色・青紫・赤紫
  { id: 'pink', label: 'ピンク', en: 'PINK', hex: '#f06292', test: (h, s, l) => s > 0.3 && ((h >= 295 && h < 345 && l > 0.3) || ((h >= 345 || h < 12) && l >= 0.75 && l < 0.93)), near: (h, s, l) => s > 0.18 && l > 0.45 && (h >= 280 || h < 20) }, // 桜色・サーモン寄り・薄紫寄り
  { id: 'brown', label: '茶', en: 'BROWN', hex: '#8d6e63', test: (h, s, l) => h >= 8 && h < 50 && ((s > 0.15 && s < 0.75 && l > 0.1 && l < 0.55) || (s > 0.15 && s < 0.55 && l >= 0.55 && l < 0.85)), near: (h, s, l) => s > 0.12 && l > 0.06 && l < 0.55 && (h >= 350 || h < 55) }, // こげ茶・赤茶・レンガ・キャメル・ベージュ
  { id: 'white', label: '白', en: 'WHITE', hex: '#f7f5f0', test: (h, s, l) => l > 0.85 && s < 0.35, near: (h, s, l) => l > 0.74 && s < 0.4 }, // 生成り・薄いグレー
  { id: 'black', label: '黒', en: 'BLACK', hex: '#222222', test: (h, s, l) => l < 0.14, near: (h, s, l) => l < 0.22 }, // こげ茶・紺に近い暗い色
  { id: 'mono', label: 'モノ', en: 'MONO', hex: '#9A9CA1', test: (h, s, l) => s < 0.1 && l > 0.1 && l < 0.92, near: (h, s, l) => s < 0.2 }, // 白・グレー・黒（無彩色）
];
// 「今日のテーマカラー」に選べる9色（虹の順＋茶・モノ）。白・黒は昔のデータ表示用に残している
const TARGET_IDS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'mono'];
const TARGETS = TARGET_IDS.map((id) => COLORS.find((c) => c.id === id));
const NEAR_WEIGHT = 0.6;
const colorOf = (id) => COLORS.find((c) => c.id === id);
// 写真に占める割合がこれ以上なら「発見！」（白黒は背景にも出やすいので厳しめ）
const hitLine = (id) => (id === 'mono' ? 0.3 : id === 'white' || id === 'black' ? 0.2 : 0.08);
// AUTO（色を決めない）：9色のうち、判定ラインに対していちばん強く出ている色に振り分ける
function autoPick(a) {
  let best = TARGETS[0], bs = -1;
  for (const c of TARGETS) { const v = a.ratios[c.id].score / hitLine(c.id); if (v > bs) { bs = v; best = c; } }
  return best;
}

// ---------- IndexedDB ----------
const dbReady = new Promise((resolve, reject) => {
  const req = indexedDB.open('sanpo-zukan', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('entries', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function dbRun(mode, fn) {
  const db = await dbReady;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('entries', mode);
    const req = fn(tx.objectStore('entries'));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
  });
}
const getAll = () => dbRun('readonly', (s) => s.getAll());
const putEntry = (e) => dbRun('readwrite', (s) => s.put(e));
const deleteEntry = (id) => dbRun('readwrite', (s) => s.delete(id));

// ---------- 画像 ----------
async function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode(); // EXIFの向きはブラウザが補正済み
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// 中央を1:1で切り抜いて描く（object-fit: cover と同じ）。zoom > 1 ならさらに中央を切り抜く（デジタルズーム）
function drawCover(ctx, img, x, y, size, zoom = 1) {
  const w = img.naturalWidth || img.videoWidth || img.width, h = img.naturalHeight || img.videoHeight || img.height;
  const side = Math.min(w, h) / Math.max(1, zoom);
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, x, y, size, size);
}

// 写真にフィルターをかけたキャンバスを返す
function filteredPhoto(img, size, filter) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  drawCover(ctx, img, 0, 0, size);
  if (!filter || filter === 'none') return c;
  const data = ctx.getImageData(0, 0, size, size);
  const px = data.data;
  const clamp = (v) => (v < 0 ? 0 : v > 255 ? 255 : v);
  const curve = (v, k) => 255 / (1 + Math.exp(-k * (v / 255 - 0.5))); // S字カーブ
  for (let i = 0; i < px.length; i += 4) {
    let r = px[i], g = px[i + 1], b = px[i + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    if (filter === 'retro') {
      // 色あせ＋セピア寄り＋黒浮き＋粒子
      const sr = l * 1.07 + 18, sg = l * 0.95 + 8, sb = l * 0.78;
      r = r * 0.45 + sr * 0.55; g = g * 0.45 + sg * 0.55; b = b * 0.45 + sb * 0.55;
      r = r * 0.82 + 34; g = g * 0.82 + 28; b = b * 0.8 + 22;
      const n = (Math.random() - 0.5) * 26;
      r += n; g += n; b += n;
    } else if (filter === 'film') {
      // コントラスト強め・影は青緑、ハイライトは暖色・彩度ちょい上げ
      const sat = 1.12;
      r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
      const t = l / 255;
      r += (t - 0.5) * 22; b -= (t - 0.5) * 26; g += (0.5 - t) * 6;
      const n = (Math.random() - 0.5) * 12;
      r += n; g += n; b += n;
    } else if (filter === 'mono') {
      const n = (Math.random() - 0.5) * 18;
      r = g = b = l + n;
    }
    if (filter === 'film' || filter === 'mono') {
      const k = filter === 'mono' ? 5.5 : 4.5;
      const f = (v) => ((curve(clamp(v), k) - curve(0, k)) / (curve(255, k) - curve(0, k))) * 255;
      r = f(r); g = f(g); b = f(b);
    }
    px[i] = clamp(r); px[i + 1] = clamp(g); px[i + 2] = clamp(b);
  }
  ctx.putImageData(data, 0, 0);
  if (filter === 'retro') {
    // 光漏れっぽいにじみ
    const gl = ctx.createLinearGradient(0, 0, size, size * 0.4);
    gl.addColorStop(0, 'rgba(255,120,40,0.28)'); gl.addColorStop(0.35, 'rgba(255,120,40,0)');
    ctx.fillStyle = gl; ctx.fillRect(0, 0, size, size);
  }
  return c;
}

// 各色が写真の何割を占めるか（中央寄りの画素を重めに数える）
function analyzeColors(img, zoom = 1) {
  const N = 64;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  drawCover(ctx, img, 0, 0, N, zoom);
  const px = ctx.getImageData(0, 0, N, N).data;
  const core = Object.fromEntries(COLORS.map((k) => [k.id, 0]));
  const near = Object.fromEntries(COLORS.map((k) => [k.id, 0]));
  const rgb = Object.fromEntries(COLORS.map((k) => [k.id, [0, 0, 0, 0]])); // その色っぽい画素の平均色（HEX表示用）
  const buckets = new Map(); // 写真全体の代表色
  let total = 0;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
      const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
      let h = 0;
      if (d) h = max === r ? 60 * (((g - b) / d) % 6) : max === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
      if (h < 0) h += 360;
      const dx = (x + 0.5) / N - 0.5, dy = (y + 0.5) / N - 0.5;
      const w = 1.5 - Math.min(1, Math.hypot(dx, dy) * 1.6); // 中央 1.5 〜 端 0.5
      total += w;
      const R = px[i], G = px[i + 1], B = px[i + 2];
      for (const k of COLORS) {
        const hitCore = k.test(h, s, l);
        if (hitCore) core[k.id] += w;
        else if (k.near(h, s, l)) near[k.id] += w;
        else continue;
        const a = rgb[k.id]; a[0] += R; a[1] += G; a[2] += B; a[3]++;
      }
      const key = ((R >> 5) << 6) | ((G >> 5) << 3) | (B >> 5);
      const bk = buckets.get(key) || [0, 0, 0, 0, 0]; // R合計, G合計, B合計, 重み, 画素数
      bk[0] += R; bk[1] += G; bk[2] += B; bk[3] += w; bk[4]++;
      buckets.set(key, bk);
    }
  }
  const r2 = (v) => Math.round((v / total) * 100) / 100;
  // ratios: { red: { core: 0.15, near: 0.12, score: 0.22 }, ... }
  const ratios = Object.fromEntries(
    COLORS.map((k) => [k.id, { core: r2(core[k.id]), near: r2(near[k.id]), score: r2(core[k.id] + near[k.id] * NEAR_WEIGHT) }])
  );
  const hexes = Object.fromEntries(COLORS.filter((k) => rgb[k.id][3] >= 8).map((k) => {
    const a = rgb[k.id];
    return [k.id, toHex(a[0] / a[3], a[1] / a[3], a[2] / a[3])];
  }));
  // 写真全体から、はっきり違う3色を多い順に（インスペクタの EXTRACTED 3-CHIP）
  const sorted = [...buckets.values()].sort((a, b) => b[3] - a[3]).map((bk) => [bk[0] / bk[4], bk[1] / bk[4], bk[2] / bk[4]]);
  const chips = [];
  for (const c of sorted) {
    if (chips.every((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2]) >= 52)) chips.push(c);
    if (chips.length === 3) break;
  }
  for (const c of sorted) { if (chips.length >= 3) break; if (!chips.includes(c)) chips.push(c); }
  const palette = chips.map((c) => toHex(...c));
  return { ratios, hexes, palette, dominant: palette[0] || '#808080' };
}
const toHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

const toBlob = (canvas, type = 'image/jpeg', q = 0.9) => new Promise((r) => canvas.toBlob(r, type, q));

// 撮った写真 → 正方形JPEG
async function squareCrop(file) {
  const img = await loadImage(file);
  const analysis = analyzeColors(img);
  const size = Math.min(PHOTO_SIZE, img.naturalWidth, img.naturalHeight);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  drawCover(c.getContext('2d'), img, 0, 0, size);
  return { blob: await toBlob(c, 'image/jpeg', 0.88), ...analysis };
}

// 表示名：昔のデータや読み込んだデータのタイトル → メモの1行目 → 撮影日時
function displayName(e) {
  if (e.title) return e.title;
  const memo = (e.memo || '').split('\n')[0].trim();
  if (memo) return memo.length > 20 ? memo.slice(0, 20) + '…' : memo;
  const d = new Date(e.createdAt);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// ---------- カード画像（コラ画像）生成 ----------
const pad2 = (n) => String(n).padStart(2, '0');
const noLabel = (n) => '#' + String(n).padStart(3, '0');

// 1行に収まらなければ「…」で切る
function fitLine(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}
// 日本語向けに1文字ずつ折り返す（最大 maxLines 行）
function wrapLines(ctx, text, maxW, maxLines) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of para) {
      if (ctx.measureText(line + ch).width > maxW) { lines.push(line); line = ch; }
      else line += ch;
    }
    lines.push(line);
  }
  if (lines.length > maxLines) {
    const cut = lines.slice(0, maxLines);
    cut[maxLines - 1] = fitLine(ctx, cut[maxLines - 1] + '……', maxW);
    return cut;
  }
  return lines;
}

async function renderCard(entry, no, frame, filter) {
  await fontsReady;
  const W = 1080, P = 64, S = W - P * 2, H = 1420;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const retro = frame === 'retro';
  const col = retro
    ? { bg: '#1e1c1a', ink: '#f3ede2', sub: '#a49a8b', accent: '#ff9a3c', line: '#3a3530' }
    : { bg: '#fbf8f1', ink: '#2b2620', sub: '#8a7f70', accent: '#d9622b', line: '#e4dbc9' };

  // 台紙
  ctx.fillStyle = col.bg;
  ctx.fillRect(0, 0, W, H);
  if (retro) {
    // カメラボディ風の細いライン
    ctx.strokeStyle = col.line; ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, W - 40, H - 40);
  } else {
    // 紙の質感（うっすらノイズ）
    for (let i = 0; i < 2500; i++) {
      ctx.fillStyle = `rgba(120,100,70,${Math.random() * 0.05})`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }
  }

  // 写真
  const img = await loadImage(entry.image);
  ctx.save();
  if (retro) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(P, P, S, S, 18); else ctx.rect(P, P, S, S);
    ctx.clip();
  }
  ctx.drawImage(filteredPhoto(img, S, filter), P, P);
  if (retro) {
    // 周辺減光
    const g = ctx.createRadialGradient(W / 2, P + S / 2, S * 0.3, W / 2, P + S / 2, S * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = g; ctx.fillRect(P, P, S, S);
    // 暖色かぶり
    ctx.fillStyle = 'rgba(255,170,80,0.08)'; ctx.fillRect(P, P, S, S);
  }
  ctx.restore();
  if (!retro) { ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 2; ctx.strokeRect(P, P, S, S); }

  const d = new Date(entry.createdAt);
  // レトロ: 写真右下にオレンジの日付スタンプ
  if (retro) {
    const stamp = `'${String(d.getFullYear()).slice(2)} ${pad2(d.getMonth() + 1)} ${pad2(d.getDate())}`;
    ctx.font = `bold 52px ${MONO}`;
    ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(255,90,0,0.9)'; ctx.shadowBlur = 14;
    ctx.fillStyle = '#ff8a1e';
    ctx.fillText(stamp, P + S - 34, P + S - 34);
    ctx.shadowBlur = 0;
  }

  // テキスト部
  const x = P + 8, right = W - P - 8, maxW = right - x;
  let y = P + S + 78;
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = col.accent;
  ctx.font = `bold 46px ${MONO}`;
  ctx.fillText(noLabel(no), x, y);
  const ec = colorOf(entry.color);
  if (ec) {
    const bx = x + ctx.measureText(noLabel(no)).width + 34, by = y - 16;
    ctx.beginPath(); ctx.arc(bx, by, 17, 0, Math.PI * 2);
    ctx.fillStyle = ec.hex; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = retro ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.15)'; ctx.stroke();
    ctx.fillStyle = col.sub;
    ctx.font = `bold 36px ${FONT}`;
    ctx.fillText(ec.label, bx + 30, y - 3);
  }

  const dateText = `${d.getFullYear()}.${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = col.sub;
  ctx.font = `30px ${FONT}`;
  ctx.fillText(dateText, right, y - 4);

  ctx.textAlign = 'left';
  if (entry.title) {
    // 旧データ（タイトルあり）はタイトル＋メモ
    y += 82;
    ctx.fillStyle = col.ink;
    ctx.font = `bold 60px ${FONT}`;
    ctx.fillText(fitLine(ctx, entry.title, maxW), x, y);
    if (entry.memo) {
      y += 64;
      ctx.fillStyle = col.sub;
      ctx.font = `34px ${FONT}`;
      for (const line of wrapLines(ctx, entry.memo, maxW, 3)) { ctx.fillText(line, x, y); y += 50; }
    }
  } else if (entry.memo) {
    // メモが主役
    y += 76;
    ctx.fillStyle = col.ink;
    ctx.font = `bold 42px ${FONT}`;
    for (const line of wrapLines(ctx, entry.memo, maxW, 4)) { ctx.fillText(line, x, y); y += 58; }
  }

  // フッター
  ctx.fillStyle = col.sub;
  ctx.globalAlpha = 0.7;
  ctx.font = `bold 24px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillText('HUE HUNT', right, H - 48);
  ctx.globalAlpha = 1;

  return toBlob(c, 'image/jpeg', 0.92);
}

// ---------- 小物 ----------
const $ = (id) => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
};
const fmtDateTime = (t) =>
  new Date(t).toLocaleString('ja-JP', { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit' });
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2));
const mapUrl = ({ lat, lng }) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

let toastTimer;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 2400);
}

// ---------- 状態 ----------
let entries = []; // 撮った順（古い順）＝図鑑番号順
const thumbUrls = new Map(); // id -> objectURL
const numberOf = (entry) => entries.indexOf(entry) + 1;
const itemNo = (n) => '#' + pad2(n); // レシートの品番（#01, #02…）
const matchPct = (e) => (e.colorRatio == null ? null : Math.round(e.colorRatio * 100));
const hhmm = (t) => { const d = new Date(t); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const NEUTRAL = '#8E939C';
const entryHex = (e) => e.hex || (colorOf(e.color) ? colorOf(e.color).hex : NEUTRAL);

function thumbUrl(entry) {
  if (!thumbUrls.has(entry.id)) thumbUrls.set(entry.id, URL.createObjectURL(entry.image));
  return thumbUrls.get(entry.id);
}

// ---------- 今日の色（ワンカラー・ウォーク） ----------
const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
function todayColor() {
  try {
    const v = JSON.parse(store.get('sanpo-today') || 'null');
    return v && v.day === dayKey() ? colorOf(v.color) || null : null;
  } catch { return null; }
}
function setTodayColor(id) {
  store.set('sanpo-today', JSON.stringify({ day: dayKey(), color: id }));
  renderAll();
}
const todayHits = (c) => entries.filter((e) => e.color === c.id && dayKey(e.createdAt) === dayKey()).length;
const todayShots = () => entries.filter((e) => dayKey(e.createdAt) === dayKey()).length;

function renderToday() {
  const c = todayColor();
  // UIで唯一の有彩色＝今日の色（LEDなど極小アクセントだけに使う）
  document.documentElement.style.setProperty('--target', c ? c.hex : NEUTRAL);
  // 上部は最小限のステータスだけ：● RED · 04/09
  $('cam-status').innerHTML = `<span class="led${c ? '' : ' multi'}"></span><b>${c ? c.en : 'AUTO'}</b> · ${c ? `${pad2(todayHits(c))}/${pad2(todayShots())}` : pad2(todayShots())}`;
  renderCamColors();
}

// 今日の色の選択肢（9色＋「決めない」）。決めない＝カメラでは AUTO（自動で振り分け）、OUTPUT では ALL（全部）
const colorItems = (auto) => [...TARGETS.map((c) => ({ id: c.id, en: c.en, dot: `<span class="dot" style="--c:${c.hex}"></span>` })),
  { id: null, en: auto ? 'AUTO' : 'ALL', dot: '<span class="dot multi"></span>' }];
const curColorId = () => { const c = todayColor(); return c ? c.id : null; };
function renderCamColors() {
  const cur = curColorId();
  $('cam-colors').replaceChildren(...colorItems(true).map((it) => {
    const b = el('button', 'cpill mono');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(cur === it.id));
    b.setAttribute('aria-label', it.en);
    b.title = it.en;
    b.innerHTML = it.dot;
    b.onclick = () => pickColor(it.id);
    return b;
  }));
}
function pickColor(id) {
  if (curColorId() === id) return;
  tick(1180);
  pure.order = null; swapSel = null;
  setTodayColor(id);
  const c = colorOf(id);
  toast(c ? `TARGET ${c.en} — 今日は「${c.label}」だけを探そう` : screen === 'camera' ? 'AUTO — 撮った写真をいちばん近い色に振り分けます' : 'ALL — すべての色を表示');
}

// ---------- 共通の小物 ----------
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// メモがなければ「RED FIND」のような名前（日時は別の列に出すので重ねない）
const shortName = (e) => e.title || (colorOf(e.color) ? `${colorOf(e.color).en} FIND` : 'NO COLOR'); // 色なしの旧データは詳細で色を選び直せる
const memoLine = (e) => (e.memo || '').split('\n')[0].trim();
const penColor = (e) => (colorOf(e.color) || todayColor() || { hex: '#E03131' }).hex;
// テーマカラーのペンで描く手描きの丸囲み（★ベストショット）
const penSvg = (color) =>
  `<svg class="pen" viewBox="0 0 110 110" aria-hidden="true"><path d="M18,22 C35,5 88,6 98,28 C108,52 100,92 74,101 C45,109 10,96 8,66 C6,40 16,18 38,14" fill="none" stroke="${color}" stroke-width="3.4" stroke-linecap="round" opacity=".92"/></svg>`;

// 操作音（ごく小さいクリック。iOSは操作後にだけ鳴る）
let audioCtx = null;
function tick(freq = 980, dur = 0.02, vol = 0.04) {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = audioCtx || new AC();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime;
    o.type = 'triangle';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(220, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(t + dur + 0.005);
  } catch {}
}

// LOG（レシート）は今日の色で絞り込む（ALLなら全部）。番号は図鑑全体の通し番号のまま
const logPool = () => { const c = todayColor(); return c ? entries.filter((e) => e.color === c.id) : entries; };

// ---------- 画面切り替え：CAMERA ⇄ OUTPUT ----------
let screen = 'camera';
function showScreen(s) {
  screen = s;
  $('app').dataset.screen = s;
  const sec = $(`screen-${s}`);
  sec.classList.remove('enter'); void sec.offsetWidth; sec.classList.add('enter');
  if (s === 'camera') { closeDrawer(); pureImgs.clear(); startCam(); }
  else { stopCam(); hideSnapToast(); renderOut(); scrollReceiptToEnd(); }
}
$('log-btn').onclick = () => { tick(980); outTab = 'grid'; swapSel = null; showScreen('out'); };
$('o-camera').onclick = () => { tick(1320, 0.025); showScreen('camera'); };
// 別アプリに切り替えたらカメラを止め、戻ったら再開
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCam();
  else if (screen === 'camera' && !document.querySelector('dialog[open]')) startCam();
});

function renderAll(newId) {
  renderToday();
  renderLogThumb();
  renderReceipt(newId);
  if (screen === 'out') renderOut();
}
const renderGrid = renderAll; // 旧名（詳細・バックアップ等から呼ばれる）

function renderLogThumb(pop) {
  const c = todayColor(), pool = logPool(), last = pool[pool.length - 1];
  $('log-thumb').style.backgroundImage = last ? `url("${thumbUrl(last)}")` : '';
  $('log-thumb').classList.toggle('empty', !last);
  // 選択色なら「● 04」（その色の枚数）、AUTO なら「ALL 25」（全体の枚数）
  $('log-n').innerHTML = c ? `<span class="dot" style="--c:${c.hex}"></span>${pool.length ? pad2(pool.length) : '0'}` : `ALL ${pool.length}`;
  $('log-btn').setAttribute('aria-label', `一覧・書き出しを開く（${c ? c.en : 'ALL'} ${pool.length}枚）`);
  if (pop) { const t = $('log-thumb'); t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump'); }
}

// =========================================================
// 画面A：CAMERA（フルスクリーンのライブファインダー）
// =========================================================
let camStream = null, camFacing = 'environment', camTimer = null, camStarting = false;
const camVideo = $('cam-video');

function stopCam() {
  clearInterval(camTimer);
  camTimer = null;
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
  camStream = null;
  camVideo.srcObject = null;
}
function camFail(text) {
  stopCam();
  $('cam-msg-text').textContent = text;
  $('cam-msg').hidden = false;
  $('f-hex').textContent = '';
  $('f-match').textContent = '';
  $('cam-flip').disabled = true;
  $('cam-finder').classList.remove('hit');
}
async function startCam() {
  if (camStarting || camStream) return;
  camStarting = true;
  $('cam-msg').hidden = true;
  try {
    if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      camFail('この開き方ではカメラが使えません（HTTPSで開くと使えます）。アルバムからなら追加できます。');
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: camFacing }, width: { ideal: 1920 }, height: { ideal: 1920 } },
        audio: false,
      });
    } catch (err) {
      console.error(err);
      camFail(err && err.name === 'NotAllowedError'
        ? 'カメラの使用が許可されていません。ブラウザの設定で許可するか、アルバムから選んでね。'
        : 'カメラを起動できませんでした。アルバムからなら追加できます。');
      return;
    }
    if (screen !== 'camera' || document.hidden) { stream.getTracks().forEach((t) => t.stop()); return; }
    camStream = stream;
    camVideo.srcObject = stream;
    setupZoom(stream.getVideoTracks()[0]);
    const st = stream.getVideoTracks()[0].getSettings ? stream.getVideoTracks()[0].getSettings() : {};
    $('cam-finder').classList.toggle('mirror', st.facingMode === 'user' || camFacing === 'user');
    try { await camVideo.play(); } catch {}
    $('cam-flip').disabled = false;
    camTimer = setInterval(updateLive, 250);
  } finally {
    camStarting = false;
  }
}

// 4回/秒、映像の色を解析：左下にHEX、右下に今日の色とのMATCH
function updateLive() {
  if (camVideo.readyState < 2 || !camVideo.videoWidth) return;
  const a = analyzeColors(camVideo, digitalZoom());
  const tc = todayColor();
  if (tc) {
    const r = a.ratios[tc.id], pct = Math.round(r.score * 100), hit = r.score >= hitLine(tc.id);
    const hex = a.hexes[tc.id] || a.dominant;
    $('f-hex').innerHTML = `<span class="dot" style="--c:${hex}"></span>${hex}`;
    $('f-match').textContent = `${hit ? '● ' : ''}MATCH ${pct}%`;
    $('f-match').classList.toggle('hit', hit);
    $('cam-finder').classList.toggle('hit', hit);
  } else {
    const best = autoPick(a), r = a.ratios[best.id], hit = r.score >= hitLine(best.id);
    const hex = a.hexes[best.id] || a.dominant;
    $('f-hex').innerHTML = `<span class="dot" style="--c:${hex}"></span>${hex}`;
    $('f-match').textContent = `AUTO → ${best.en} ${Math.round(r.score * 100)}%`;
    $('f-match').classList.toggle('hit', hit);
    $('cam-finder').classList.toggle('hit', hit);
  }
}

$('cam-flip').onclick = () => { tick(900); camFacing = camFacing === 'environment' ? 'user' : 'environment'; camZoom = 1; stopCam(); startCam(); };

// ---------- ピンチでズーム ----------
// カメラ側のズーム（Android Chrome など、track の zoom に対応している端末）があればそれを使い、
// なければ映像の中央を切り抜くデジタルズーム（iPhone Safari など）。表示・色判定・保存はどちらでも同じ範囲になる
const DIGITAL_MAX = 4;
let camZoom = 1, hwZoom = null, zoomQueued = false;
const digitalZoom = () => (hwZoom ? 1 : camZoom);
function setupZoom(track) {
  hwZoom = null;
  try {
    const cap = track && track.getCapabilities ? track.getCapabilities() : null;
    if (cap && cap.zoom && cap.zoom.max > 1) hwZoom = { track, min: Math.max(1, cap.zoom.min || 1), max: Math.min(cap.zoom.max, 10) };
  } catch {}
  setZoom(camZoom, true);
}
function setZoom(z, force) {
  const max = hwZoom ? hwZoom.max : DIGITAL_MAX;
  z = Math.min(max, Math.max(1, z));
  if (!force && Math.abs(z - camZoom) < 0.01) return;
  camZoom = z;
  camVideo.style.setProperty('--zoom', digitalZoom());
  const badge = $('cam-zoom');
  badge.textContent = `${camZoom.toFixed(1)}×`;
  badge.hidden = camZoom < 1.05;
  if (hwZoom && !zoomQueued) {
    zoomQueued = true; // applyConstraints は重いので1フレームに1回だけ
    requestAnimationFrame(() => {
      zoomQueued = false;
      if (hwZoom) hwZoom.track.applyConstraints({ advanced: [{ zoom: Math.max(hwZoom.min, camZoom) }] }).catch(() => {});
    });
  }
}
(() => {
  const f = $('cam-finder'), pts = new Map();
  let start = null; // { dist, zoom }
  const dist = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  f.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) start = { dist: dist(), zoom: camZoom };
  });
  f.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2 && start && start.dist > 10) setZoom(start.zoom * (dist() / start.dist));
  });
  const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) start = null; };
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => f.addEventListener(t, end));
  f.addEventListener('gesturestart', (e) => e.preventDefault()); // iOS Safari のページ拡大を止める
  $('cam-zoom').onclick = () => { tick(900); setZoom(1); };
})();
$('cam-retry').onclick = () => { stopCam(); startCam(); };

$('cam-snap').onclick = async () => {
  if (!camStream || camVideo.readyState < 2) {
    toast('カメラが起動していません。アルバムから選べます');
    return;
  }
  tick(1450, 0.04, 0.06);
  const flash = $('cam-flash');
  flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
  const size = Math.min(PHOTO_SIZE, camVideo.videoWidth, camVideo.videoHeight);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if ($('cam-finder').classList.contains('mirror')) { ctx.translate(size, 0); ctx.scale(-1, 1); } // 見たままの向きで保存
  drawCover(ctx, camVideo, 0, 0, size, digitalZoom());
  const blob = await toBlob(c, 'image/jpeg', 0.92);
  await saveShot(blob, { fly: true });
};

// アルバム／標準カメラ → そのまま図鑑に追加
async function onPickFile(ev) {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  if ($('sys-dialog').open) $('sys-dialog').close();
  await saveShot(file, { fly: screen === 'camera' });
}
$('camera').addEventListener('change', onPickFile);
$('album').addEventListener('change', onPickFile);

// 撮った写真を正方形にして色を解析し、すぐ保存（フォームなしで連続撮影できる）
async function saveShot(file, { fly } = {}) {
  let a;
  try {
    a = await squareCrop(file);
  } catch (err) {
    console.error(err);
    toast('写真を読み込めませんでした');
    return;
  }
  const tc = todayColor() || autoPick(a); // 色を決めていなければ自動で振り分ける（色なしの写真を作らない）
  const entry = {
    id: newId(),
    createdAt: Date.now(),
    image: a.blob,
    title: '',
    memo: '',
    location: null,
    color: tc.id,
    colorRatio: a.ratios[tc.id].score,
    hex: a.hexes[tc.id] || a.dominant,
    palette: a.palette,
    picked: false,
  };
  try {
    await putEntry(entry);
  } catch (err) {
    console.error(err);
    toast('保存できませんでした。もう一度ためしてね');
    return;
  }
  entries.push(entry);
  if (fly) await flyToThumb(entry);
  renderAll(entry.id);
  renderLogThumb(true);
  showSnapToast(entry);
  captureLocation(entry);
}

// 撮った写真がファインダーから左下のサムネイルへスッと収まる
function flyToThumb(entry) {
  return new Promise((resolve) => {
    const from = $('cam-finder').getBoundingClientRect(), to = $('log-thumb').getBoundingClientRect();
    if (!from.width || !to.width || matchMedia('(prefers-reduced-motion: reduce)').matches) { resolve(); return; }
    const img = el('img', 'fly');
    img.src = thumbUrl(entry);
    Object.assign(img.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
    document.body.append(img);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      img.style.transform = `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.width / from.width})`;
      img.style.opacity = '.85';
    }));
    setTimeout(() => { img.remove(); resolve(); }, 520);
  });
}

// 撮影直後の軽量トースト：#HEX · MATCH XX%（タップでメモ。数秒で消えるので連続撮影の邪魔をしない）
let snapTimer = null, snapEntry = null;
function showSnapToast(e) {
  snapEntry = e;
  const mp = matchPct(e), ec = colorOf(e.color);
  const hit = ec && e.colorRatio != null && e.colorRatio >= hitLine(ec.id);
  const auto = !todayColor();
  $('st-text').innerHTML = `<span class="dot" style="--c:${entryHex(e)}"></span>${auto && ec ? `AUTO → ${ec.en} · ` : hit ? `${ec.en} GET · ` : ''}${entryHex(e)}${mp != null ? ` · MATCH ${mp}%` : ''}`;
  const t = $('snap-toast');
  t.hidden = false;
  t.classList.remove('in'); void t.offsetWidth; t.classList.add('in');
  clearTimeout(snapTimer);
  snapTimer = setTimeout(hideSnapToast, 3200);
}
function hideSnapToast() { clearTimeout(snapTimer); $('snap-toast').hidden = true; }
$('snap-toast').onclick = () => { const e = snapEntry; hideSnapToast(); if (e) { stopCam(); openInspect(e, { focusMemo: true }); } };

// 位置情報は保存後に取りにいき、取れたらその写真に書き足す（シャッターを待たせない）
function captureLocation(entry) {
  if (!('geolocation' in navigator)) return;
  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      entry.location = { lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) };
      await putEntry(entry).catch(console.error);
    },
    () => {},
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
  );
}

// =========================================================
// 画面B：LOG / RECEIPT（感熱紙レシート）
// =========================================================
function barcodeSvg(seed) {
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  let x = 4, rects = '';
  for (let i = 0; i < 34; i++) {
    s = (s * 1103515245 + 12345) >>> 0;
    const w = 1 + (s % 4);
    if (i % 2 === 0) rects += `<rect x="${x}" y="0" width="${w * 2}" height="32" fill="currentColor"/>`;
    x += w * 2 + 1.5;
  }
  return `<svg viewBox="0 0 ${x + 4} 32" aria-hidden="true">${rects}</svg>`;
}
function renderReceipt(newId) {
  const c = todayColor(), list = logPool(), n = list.length;
  $('r-roll').classList.toggle('black', rcpt.paper === 'black');
  $('r-qty').textContent = pad2(n);
  const walk = String(new Set(entries.map((e) => dayKey(e.createdAt))).size).padStart(3, '0');
  const matched = list.filter((e) => e.colorRatio != null);
  const avg = matched.length ? Math.round(matched.reduce((a, e) => a + e.colorRatio * 100, 0) / matched.length) : null;
  let rows = '', day = '';
  list.forEach((e) => {
    const d = ymd(e.createdAt);
    if (d !== day) { day = d; rows += `<div class="r-day">--- ${d} ---</div>`; }
    const mp = matchPct(e), memo = memoLine(e), no = numberOf(e);
    rows += `
      <button type="button" class="r-row${e.id === newId ? ' print' : ''}" data-id="${e.id}">
        <span class="r-thumb"><img src="${thumbUrl(e)}" alt="" loading="lazy">${e.picked ? penSvg(penColor(e)) : ''}</span>
        <span class="r-body">
          <span class="r-l1"><span>${pad2(no)}. ${esc(shortName(e))}</span><span>${mp == null ? '--' : mp + '%'}</span></span>
          <span class="r-l2">TIME ${hhmm(e.createdAt)} · <span class="sq" style="--c:${entryHex(e)}"></span>${entryHex(e)}</span>
          <span class="r-l3${memo ? '' : ' ph'}">${memo ? esc(memo) : 'タップしてメモを入力…'}</span>
        </span>
      </button>`;
  });
  $('r-paper').innerHTML = `
    <div class="r-head">
      <div class="r-title">*** COLOR HUNTING RECEIPT ***</div>
      <div class="r-sub">WALK #${walk} &nbsp; DATE: ${ymd(Date.now())}</div>
      <div class="r-target"><span>TARGET COLOR:</span>${c ? `<span class="sq"></span><span>${c.en} (${c.label})</span>` : '<span>ALL COLORS</span>'}</div>
    </div>
    ${newId && list.some((e) => e.id === newId) ? '<div class="r-printed">● PRINTED NEW FIND TO ROLL</div>' : ''}
    ${rows || `<div class="r-empty">NO ITEMS PRINTED YET<br>${c ? `${c.en} はまだ0枚` : 'SNAP で撮ると印字されます'}</div>`}
    <div class="r-totals">
      <div><span>SUBTOTAL FINDS</span><b>${pad2(n)} PCS</b></div>
      ${c ? `<div><span>TODAY ${c.en}</span><b>${pad2(todayHits(c))} PCS</b></div>` : ''}
      <div><span>AVG COLOR MATCH</span><b>${avg == null ? '--' : avg + '%'}</b></div>
    </div>
    <div class="r-foot">${barcodeSvg(ymd(Date.now()) + (c ? c.en : ''))}<span class="code">${ymd(Date.now(), '')}-${c ? c.en : 'ALL'}-${walk}</span><span class="thanks">THANK YOU FOR WALKING</span></div>`;
  $('r-paper').querySelectorAll('.r-row').forEach((r) => { r.onclick = () => openInspect(entries.find((e) => e.id === r.dataset.id)); });
}
function scrollReceiptToEnd() {
  requestAnimationFrame(() => {
    const roll = $('r-roll');
    const rows = roll.querySelectorAll('.r-row');
    const last = rows[rows.length - 1];
    roll.scrollTop = last ? last.offsetTop - roll.clientHeight / 2 : 0;
  });
}
(() => {
  const pts = [];
  for (let x = 0; x <= 320; x += 10) pts.push(`${x},${x % 20 === 0 ? 0 : 10}`);
  $('r-zig').setAttribute('d', `M0,0 L${pts.join(' L')} L320,0 Z`);
})();
// =========================================================
// 写真の詳細（ITEM #26）：色タグ・メモ・ベスト・保存・削除
// =========================================================
let inspecting = null;
function renderPickBtn() {
  const e = inspecting;
  $('i-pick').textContent = e.picked ? '★ BEST' : '☆ BEST';
  $('i-pick').classList.toggle('picked', !!e.picked);
}
function renderInspectInfo() {
  const e = inspecting, no = numberOf(e), ec = colorOf(e.color), mp = matchPct(e), hex = entryHex(e);
  $('i-head').textContent = `ITEM ${itemNo(no)}`;
  $('i-led').style.setProperty('--target', hex);
  $('i-name').textContent = `${itemNo(no)} · ${shortName(e)}`;
  $('i-meta').innerHTML = `${ymd(e.createdAt)} ${hhmm(e.createdAt)}<br>${ec ? `${ec.en}${mp != null ? ` · MATCH ${mp}%` : ''} · ` : ''}${hex}`;
  $('i-colors').replaceChildren(...TARGETS.map((c) => {
    const b = el('button', 'chip');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-checked', String(e.color === c.id));
    b.innerHTML = `<span class="dot" style="--c:${c.hex}"></span>${c.en}`;
    b.onclick = () => retagColor(c);
    return b;
  }));
}
function openInspect(e, { focusMemo } = {}) {
  if (!e) return;
  inspecting = e;
  $('i-img').src = thumbUrl(e);
  $('i-memo').value = e.memo || '';
  renderInspectInfo();
  renderPickBtn();
  disarmInspectDel();
  const hex = entryHex(e), pal = e.palette || [hex, hex, hex];
  $('i-palette').innerHTML = pal.map((h) => `<div><i style="background:${h}"></i><span>${h}</span></div>`).join('');
  if (!$('inspect').open) $('inspect').showModal();
  if (focusMemo) setTimeout(() => $('i-memo').focus(), 60);
}
// 色タグを付け替える（MATCH%・HEXもその色で計算し直す）
async function retagColor(c) {
  const e = inspecting;
  if (!e || e.color === c.id) return;
  tick(1180);
  try {
    const a = analyzeColors(await loadImage(e.image));
    e.color = c.id;
    e.colorRatio = a.ratios[c.id].score;
    e.hex = a.hexes[c.id] || a.dominant;
    await putEntry(e);
  } catch (err) { console.error(err); toast('色を変えられませんでした'); return; }
  if (inspecting !== e) return;
  renderInspectInfo();
  pure.order = null;
  renderAll();
  const tc = todayColor();
  toast(tc && tc.id !== c.id ? `${c.en} に変更（いまは ${tc.en} を表示中なので一覧から外れます）` : `${c.en} に変更しました`);
}
async function saveInspectMemo() {
  const e = inspecting;
  if (!e) return;
  const v = $('i-memo').value.trim().slice(0, 120);
  if (v === (e.memo || '')) return;
  e.memo = v;
  await putEntry(e).catch(console.error);
  renderAll();
}
$('i-memo').addEventListener('change', saveInspectMemo);
$('i-memo').addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); $('inspect').close(); } });
$('inspect').addEventListener('close', async () => {
  await saveInspectMemo();
  inspecting = null;
  if (screen === 'camera') startCam();
});
$('inspect').addEventListener('click', (ev) => { if (ev.target === $('inspect')) $('inspect').close(); });
$('i-pick').onclick = async () => {
  const e = inspecting;
  e.picked = !e.picked;
  tick(e.picked ? 1320 : 720, 0.025);
  await putEntry(e).catch(console.error);
  renderPickBtn();
  renderAll();
  toast(e.picked ? `★ BEST — ${itemNo(numberOf(e))} に丸印をつけました` : `${itemNo(numberOf(e))} の丸印を外しました`);
};
$('i-save').onclick = () => { const e = inspecting; $('inspect').close(); stopCam(); openDetail(e); };
let iArm;
function disarmInspectDel() { clearTimeout(iArm); $('i-del').classList.remove('armed'); $('i-del').textContent = 'DEL'; }
$('i-del').onclick = async () => {
  const b = $('i-del');
  if (!b.classList.contains('armed')) {
    b.classList.add('armed'); b.textContent = 'AGAIN'; iArm = setTimeout(disarmInspectDel, 3000);
    return;
  }
  const e = inspecting;
  inspecting = null;
  $('inspect').close();
  await removeEntry(e);
};

// 図鑑から1コマ削除（番号は詰められる）
async function removeEntry(target) {
  await deleteEntry(target.id);
  URL.revokeObjectURL(thumbUrls.get(target.id));
  thumbUrls.delete(target.id);
  entries = entries.filter((x) => x !== target);
  renderAll();
  toast('CLEARED — 図鑑から削除しました');
}

// =========================================================
// システムメニュー（SYSTEM.CFG）：JSON入出力・地図・サンプルデータ
// =========================================================
document.querySelectorAll('[data-sys]').forEach((b) => {
  b.onclick = () => {
    tick(900);
    closeDrawer();
    const samples = entries.filter((e) => e.sample).length;
    $('sys-stat').textContent = `STORED: ${String(entries.length).padStart(3, '0')} PHOTOS${samples ? ` · SAMPLE ${pad2(samples)}` : ''}`;
    $('sample-del').disabled = !samples;
    $('sys-dialog').showModal();
  };
});
document.querySelectorAll('.sys-list > *').forEach((n) => n.addEventListener('click', () => $('sys-dialog').close(), true));
$('sys-dialog').addEventListener('click', (ev) => { if (ev.target === $('sys-dialog')) $('sys-dialog').close(); });

// サンプルデータ：今日の色（なければ赤）の写真っぽい絵を9枚つくって追加（sample印つき・まとめて削除できる）
async function makeSample(i, color) {
  const S = 720, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const base = parseInt(color.hex.slice(1), 16);
  const [r, g, b] = [base >> 16, (base >> 8) & 255, base & 255];
  const shade = (k) => `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
  const bgs = [['#D4CFC7', '#8F8B84'], ['#C8D3DF', '#7B8996'], ['#363940', '#1A1B1F'], ['#EAE6DF', '#D1CBC2'], ['#E4E7EC', '#AEB2BA']];
  const [b0, b1] = bgs[i % bgs.length];
  const gr = x.createLinearGradient(0, 0, S, S); gr.addColorStop(0, b0); gr.addColorStop(1, b1);
  x.fillStyle = gr; x.fillRect(0, 0, S, S);
  x.fillStyle = 'rgba(0,0,0,.22)';
  x.beginPath(); x.moveTo(0, S * 0.6); x.lineTo(S, S * 0.2); x.lineTo(S, S); x.lineTo(0, S); x.fill();
  const body = x.createLinearGradient(S * 0.25, 0, S * 0.75, 0);
  body.addColorStop(0, shade(1.18)); body.addColorStop(0.4, shade(1)); body.addColorStop(1, shade(0.55));
  x.fillStyle = body;
  const k = i % 5;
  x.beginPath();
  if (k === 0) x.rect(S * 0.3, S * 0.18, S * 0.4, S * 0.6);                       // ポスト
  else if (k === 1) x.arc(S * 0.5, S * 0.5, S * 0.26, 0, Math.PI * 2);           // 花・標識
  else if (k === 2) { x.moveTo(S * 0.47, S * 0.18); x.lineTo(S * 0.53, S * 0.18); x.lineTo(S * 0.68, S * 0.78); x.lineTo(S * 0.32, S * 0.78); } // コーン
  else if (k === 3) { for (let j = 0; j < 4; j++) x.rect(S * 0.12, S * (0.16 + j * 0.18), S * 0.76, S * 0.1); } // シャッター
  else x.rect(S * 0.38, S * 0.2, S * 0.24, S * 0.62);                              // 車止め
  x.fill();
  x.fillStyle = 'rgba(255,255,255,.18)';
  x.fillRect(S * 0.36, S * 0.24, S * 0.04, S * 0.4);
  // 粒子
  for (let j = 0; j < 1800; j++) { x.fillStyle = `rgba(0,0,0,${Math.random() * 0.08})`; x.fillRect(Math.random() * S, Math.random() * S, 2, 2); }
  return toBlob(c, 'image/jpeg', 0.9);
}
$('sample-add').onclick = async () => {
  const color = todayColor() || colorOf('red');
  const memos = ['駅前の古いポスト', '公園の隅の花', '工事中のコーン', '閉まったシャッター', '川沿いの車止め', '路地裏の看板', '自販機の光', '雨上がりの傘', 'カフェの椅子'];
  const now = Date.now();
  for (let i = 0; i < 9; i++) {
    const blob = await makeSample(i, color);
    const a = analyzeColors(await loadImage(blob));
    const e = {
      id: newId(), createdAt: now - (9 - i) * 7 * 60000, image: blob, title: '', memo: memos[i], location: null,
      color: color.id, colorRatio: a.ratios[color.id].score, hex: a.hexes[color.id] || a.dominant, palette: a.palette,
      picked: i === 4, sample: true,
    };
    await putEntry(e);
    entries.push(e);
  }
  entries.sort((p, q) => p.createdAt - q.createdAt);
  renderAll();
  renderLogThumb(true);
  toast(`SAMPLE ×9（${color.en}）を追加しました`);
};
$('sample-del').onclick = async () => {
  const del = entries.filter((e) => e.sample);
  for (const e of del) {
    await deleteEntry(e.id);
    URL.revokeObjectURL(thumbUrls.get(e.id));
    thumbUrls.delete(e.id);
  }
  entries = entries.filter((e) => !e.sample);
  renderAll();
  renderLogThumb();
  toast(`SAMPLE ×${del.length} を削除しました`);
};

// ---------- 詳細（カード画像の表示・保存） ----------
let current = null;
let currentCard = null; // { blob, url }
let frame = store.get('sanpo-frame') || 'cheki';
let filter = store.get('sanpo-filter') || 'none';
let renderSeq = 0;

function renderFramePicker() {
  $('d-frames').replaceChildren(
    ...FRAMES.map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = f.label;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(frame === f.id));
      b.onclick = () => {
        if (frame === f.id) return;
        frame = f.id;
        store.set('sanpo-frame', frame);
        renderFramePicker();
        showCard();
      };
      return b;
    })
  );
}

function renderFilterPicker() {
  $('d-filters').replaceChildren(
    ...FILTERS.map((f) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip';
      b.textContent = f.label;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(filter === f.id));
      b.onclick = () => {
        if (filter === f.id) return;
        filter = f.id;
        store.set('sanpo-filter', filter);
        renderFilterPicker();
        showCard();
      };
      return b;
    })
  );
}

function dropCard() {
  if (currentCard) URL.revokeObjectURL(currentCard.url);
  currentCard = null;
}

async function showCard() {
  const seq = ++renderSeq;
  await fontsReady;
  const e = current;
  $('d-save').disabled = true;
  try {
    const blob = await renderCard(e, numberOf(e), frame, filter);
    if (seq !== renderSeq || current !== e) return; // 途中でフレーム変更・閉じた
    dropCard();
    currentCard = { blob, url: URL.createObjectURL(blob) };
    $('d-card').src = currentCard.url;
    $('d-card').alt = `${noLabel(numberOf(e))} ${displayName(e)} の図鑑カード`;
    $('d-save').disabled = false;
  } catch (err) {
    console.error(err);
    toast('カード画像を作れませんでした');
  }
}

function openDetail(e) {
  current = e;
  dropCard();
  $('d-card').removeAttribute('src');
  renderFramePicker();
  renderFilterPicker();
  const ec = colorOf(e.color), mp = matchPct(e), hex = entryHex(e);
  $('d-head').textContent = `SAVE PHOTO // ITEM ${itemNo(numberOf(e))}`;
  $('d-dot').style.setProperty('--c', hex);
  $('d-tele').innerHTML =
    `<span><span class="dot" style="--c:${hex}"></span><b>${hex}</b></span>` +
    `<span>${ec ? `${ec.en}${mp != null ? ` · MATCH <b>${mp}%</b>` : ''}` : '—'}</span>` +
    `<span>${ymd(e.createdAt)} ${hhmm(e.createdAt)}</span>`;
  const loc = $('d-loc');
  loc.replaceChildren();
  if (e.location) {
    const a = Object.assign(document.createElement('a'), { href: mapUrl(e.location), target: '_blank', rel: 'noopener', textContent: '⌖ OPEN LOCATION IN MAP（撮った場所）' });
    loc.append(a);
  }
  loc.hidden = !e.location;
  disarmDelete();
  if (!$('detail').open) $('detail').showModal();
  showCard();
}

function closeDetail() {
  $('detail').close();
}
$('detail').addEventListener('close', () => { current = null; renderSeq++; dropCard(); if (screen === 'camera') startCam(); });

// 保存: 共有シート（iPhoneなら「画像を保存」で写真アプリへ）→ 使えなければダウンロード
$('d-save').onclick = async () => {
  if (!currentCard || !current) return;
  const name = `hue-hunt-${String(numberOf(current)).padStart(3, '0')}.jpg`;
  const file = new File([currentCard.blob], name, { type: 'image/jpeg' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: displayName(current) });
      return;
    } catch (err) {
      if (err.name === 'AbortError') return; // ユーザーが閉じた
    }
  }
  const a = Object.assign(document.createElement('a'), { href: currentCard.url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  toast('画像を保存しました');
};

let armTimer;
function disarmDelete() {
  clearTimeout(armTimer);
  $('d-delete').classList.remove('armed');
  $('d-delete').textContent = 'DEL';
}
$('d-delete').onclick = async () => {
  const btn = $('d-delete');
  if (!btn.classList.contains('armed')) {
    btn.classList.add('armed');
    btn.textContent = 'TAP AGAIN TO DELETE';
    armTimer = setTimeout(disarmDelete, 3000);
    return;
  }
  const target = current;
  closeDetail();
  await removeEntry(target);
};
$('d-close').onclick = closeDetail;
$('detail').addEventListener('click', (ev) => { if (ev.target === $('detail')) closeDetail(); });

// =========================================================
// 画面B：OUTPUT（一覧 兼 書き出し）：RECEIPT / GRID
// 絞り込みは今日の色（カメラと同期）。操作は下部ドックだけ
// =========================================================
let outTab = 'grid'; // 一覧は毎回 GRID から開く（RECEIPT はタブで切り替え）
let rcpt = { ratio: 'story', paper: 'white' };
try { Object.assign(rcpt, JSON.parse(store.get('sanpo-rcpt') || '{}')); } catch {}
const saveRcpt = () => store.set('sanpo-rcpt', JSON.stringify(rcpt));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const stripTags = (h) => h.replace(/<[^>]*>/g, '').trim();

// RECEIPT 書き出し用に写真と情報をそろえる
async function shareItems(list) {
  return Promise.all(list.map(async (e) => ({
    img: await loadImage(e.image),
    // メモがあればメモ、なければ「RED FIND」（日時は別の列に出るので重ねない）
    name: e.title || memoLine(e) || shortName(e),
    picked: !!e.picked,
    pen: penColor(e),
    time: hhmm(e.createdAt),
    hex: entryHex(e),
    match: matchPct(e),
    createdAt: e.createdAt,
  })));
}
const walkCount = () => new Set(entries.map((e) => dayKey(e.createdAt))).size; // 歩いた日数

// ---------- PURE GRID（文字・装飾なしで写真だけを並べる） ----------
const PURE_GRIDS = [{ id: 'auto', html: 'AUTO' }, { id: '3x3', html: '3×3' }, { id: '3x4', html: '3×4' }, { id: '3x5', html: '3×5' }, { id: '4x4', html: '4×4' }];
let pure = { grid: 'auto', empty: 'fill', gap: 0, margin: 'none', bg: 'tint', ratio: 'auto', order: null };
try { Object.assign(pure, JSON.parse(store.get('sanpo-pure') || '{}'), { order: null }); } catch {}
if (pure.bg === 'off') pure.bg = 'white'; // OFF-WHITE は廃止
const savePure = () => store.set('sanpo-pure', JSON.stringify({ ...pure, order: null }));
let pureLayout = null, swapSel = null;
const pureImgs = new Map(); // id → 読み込んだ写真（入れ替えのたびに読み直さない）
const tintCache = new Map();

function gridDims(spec, count) {
  if (spec !== 'auto') return spec.split('x').map(Number);
  return count <= 4 ? [2, 2] : count <= 9 ? [3, 3] : count <= 12 ? [3, 4] : count <= 15 ? [3, 5] : [4, 4];
}
// プリセット：SEAMLESS（隙間・余白なし全面敷き詰め）／COLOR BAND（縦長グリッド＋極細ギャップ＋左右のカラー帯）
const PRESETS = {
  seamless: () => ({ grid: 'auto', gap: 0, margin: 'none', ratio: 'auto', bg: 'tint' }),
  band: () => ({ grid: logPool().length <= 12 ? '3x4' : '3x5', gap: 4, margin: 'side', ratio: '4:5', bg: 'tint' }),
};
function presetOn(id) {
  const p = PRESETS[id]();
  const gridOk = id === 'band' ? ['3x4', '3x5'].includes(pure.grid) : true; // SEAMLESSはグリッド数を問わない
  return gridOk && pure.gap === p.gap && pure.margin === p.margin && pure.ratio === p.ratio && pure.bg === p.bg;
}

// 書き出す写真と並び順（入れ替えは書き出し用だけ。保存データの順番は変えない）
function pureSelection() {
  const pool = logPool();
  const [C, R] = gridDims(pure.grid, pool.length);
  const base = pool.slice(-C * R); // 多いときは新しい方から採用（並びは撮った順）
  const ids = base.map((e) => e.id);
  // 削除・追加があっても、入れ替えた順番はできるだけ残す
  const keep = (pure.order || []).filter((id) => ids.includes(id));
  pure.order = [...keep, ...ids.filter((id) => !keep.includes(id))];
  const list = pure.order.map((id) => base.find((e) => e.id === id));
  const rows = pure.empty === 'trim' ? Math.max(1, Math.ceil(list.length / C)) : R;
  return { list, C, R: rows, total: pool.length };
}
const pureTheme = () => { const c = todayColor(); return c ? calmHex(c.hex) : '#8E939C'; };

async function renderPure(canvas) {
  const { list, C, R, total } = pureSelection();
  const imgs = await Promise.all(list.map(async (e) => {
    if (!pureImgs.has(e.id)) pureImgs.set(e.id, await loadImage(e.image));
    return pureImgs.get(e.id);
  }));
  let bg;
  if (pure.bg === 'tint') {
    const key = list.map((e) => e.id).sort().join();
    if (!tintCache.has(key)) tintCache.set(key, autoTint(imgs));
    bg = tintCache.get(key);
  } else bg = { theme: pureTheme(), white: '#FFFFFF', black: '#111111' }[pure.bg] || '#FFFFFF';
  pureLayout = { ...drawPureGrid(canvas, imgs, { cols: C, rows: R, gap: pure.gap, margin: pure.margin, ratio: pure.ratio, bg }), n: list.length, C, R, bg, total, ids: list.map((e) => e.id) };
}

// ---------- OUTPUT の描画 ----------
function renderOut() {
  $('app').dataset.otab = outTab;
  document.querySelectorAll('[data-otab]').forEach((b) => { if (b.tagName === 'BUTTON') b.setAttribute('aria-selected', String(b.dataset.otab === outTab)); });
  const c = todayColor(), n = logPool().length;
  $('o-title').innerHTML = `<span class="led${c ? '' : ' multi'}"></span><b>${c ? c.en : 'ALL'}</b> · ${pad2(n)} FINDS`;
  renderOutMode();
  renderSettings();
  if (outTab === 'grid') updateGrid();
  else $('o-save').disabled = false;
}
function renderOutMode() {
  $('o-mode').textContent = outTab === 'receipt'
    ? `RECEIPT · ${rcpt.ratio === 'story' ? '9:16' : '4:5'}`
    : `GRID · ${pureLayout ? `${pureLayout.W}×${pureLayout.H}` : '—'}`;
}
function setOutTab(t) {
  if (outTab === t) return;
  tick(1180);
  outTab = t;
  swapSel = null;
  closeDrawer();
  renderOut();
  if (t === 'receipt') scrollReceiptToEnd();
}
document.querySelectorAll('button[data-otab]').forEach((b) => { b.onclick = () => setOutTab(b.dataset.otab); });

// ---------- 設定バー（下部）：ピルをタップ → 2択はその場で切り替え、それ以外は上に開くパネル ----------
// GRID は通常 COLOR / PRESET / RATIO / CUSTOM ▾ の4つだけ。細かい調整（GRID・GAP・MARGIN・BG・EMPTY）は CUSTOM の中
function settingDefs() {
  const cur = curColorId();
  const color = {
    key: 'color', label: 'COLOR', drawer: true,
    items: colorItems(false).map((it) => {
      const k = it.id ? entries.filter((e) => e.color === it.id).length : entries.length;
      return { id: it.id, html: `${it.dot}${it.en} <small>${pad2(k)}</small>`, short: `${it.dot}${it.en}` };
    }),
    isOn: (it) => it.id === cur,
    pick: (it) => pickColor(it.id),
  };
  if (outTab === 'receipt') {
    const setR = (patch) => { Object.assign(rcpt, patch); saveRcpt(); renderReceipt(); renderOut(); };
    return [color,
      { key: 'ratio', label: 'RATIO', items: [{ id: 'story', html: '9:16' }, { id: 'compact', html: '4:5' }], isOn: (it) => rcpt.ratio === it.id, pick: (it) => setR({ ratio: it.id }) },
      { key: 'paper', label: 'PAPER', items: [{ id: 'white', html: '<span class="sw" style="--c:#F4F3EE"></span>WHITE' }, { id: 'black', html: '<span class="sw" style="--c:#141518"></span>BLACK' }], isOn: (it) => rcpt.paper === it.id, pick: (it) => setR({ paper: it.id }) },
    ];
  }
  const set = (patch) => { Object.assign(pure, patch); savePure(); swapSel = null; renderOut(); };
  return [color,
    { key: 'preset', label: 'PRESET', items: [{ id: 'seamless', html: 'SEAMLESS' }, { id: 'band', html: 'COLOR BAND' }], isOn: (it) => presetOn(it.id), pick: (it) => set({ ...PRESETS[it.id](), order: null }), none: '—' },
    { key: 'ratio', label: 'RATIO', drawer: true, items: [{ id: 'auto', html: 'AUTO' }, { id: '1:1', html: '1:1' }, { id: '4:5', html: '4:5' }, { id: '9:16', html: '9:16' }], isOn: (it) => it.id === pure.ratio, pick: (it) => set({ ratio: it.id }) },
    { key: 'custom', label: 'CUSTOM', drawer: true, panel: true, summary: customSummary() },
  ];
}
// CUSTOM パネルの中身（開いたまま何度でも調整できる）
function customDefs() {
  const set = (patch) => { Object.assign(pure, patch); savePure(); swapSel = null; renderOut(); };
  const tint = pureLayout && pure.bg === 'tint' ? pureLayout.bg : null;
  return [
    { label: 'GRID', items: PURE_GRIDS, isOn: (it) => it.id === pure.grid, pick: (it) => set({ grid: it.id, order: null }) },
    { label: 'GAP', items: [{ id: 0, html: '0' }, { id: 4, html: '4' }, { id: 12, html: '12' }], isOn: (it) => it.id === pure.gap, pick: (it) => set({ gap: it.id }) },
    { label: 'MARGIN', items: [{ id: 'none', html: 'NONE' }, { id: 'side', html: 'SIDE' }, { id: 'frame', html: 'FRAME' }], isOn: (it) => it.id === pure.margin, pick: (it) => set({ margin: it.id }) },
    { label: 'BG', items: [
      { id: 'tint', html: `${tint ? `<span class="sw" style="--c:${tint}"></span>` : ''}TINT` },
      { id: 'theme', html: `<span class="sw" style="--c:${pureTheme()}"></span>THEME` },
      { id: 'white', html: '<span class="sw" style="--c:#FFFFFF"></span>WHITE' },
      { id: 'black', html: '<span class="sw" style="--c:#111111"></span>BLACK' },
    ], isOn: (it) => it.id === pure.bg, pick: (it) => set({ bg: it.id }) },
    { label: 'EMPTY', items: [{ id: 'fill', html: 'FILL' }, { id: 'trim', html: 'TRIM' }], isOn: (it) => it.id === pure.empty, pick: (it) => set({ empty: it.id }) },
  ];
}
function customSummary() {
  const g = pure.grid === 'auto' ? 'AUTO' : pure.grid.replace('x', '×');
  return `${g} / ${pure.gap}`;
}
let drawerKey = null;
function renderSettings() {
  const box = $('o-settings');
  box.replaceChildren(...settingDefs().map((d) => {
    const b = el('button', 'spill mono');
    b.type = 'button';
    b.dataset.key = d.key;
    b.setAttribute('aria-expanded', String(drawerKey === d.key));
    if (d.panel) {
      b.classList.add('custom');
      b.innerHTML = `<small>${d.label} ${drawerKey === d.key ? '▴' : '▾'}</small><b>${d.summary}</b>`;
    } else {
      const on = d.items.find(d.isOn);
      b.innerHTML = `<small>${d.label}${d.drawer ? ' ▾' : ' ⇄'}</small><b>${on ? on.short || on.html : d.none || '—'}</b>`;
    }
    b.onclick = (ev) => {
      ev.stopPropagation();
      if (d.drawer) { drawerKey === d.key ? closeDrawer() : openDrawer(d.key); return; }
      // 2択：もう一方に切り替える
      const i = d.items.findIndex(d.isOn);
      tick(1050, 0.018);
      d.pick(d.items[(i + 1) % d.items.length]);
    };
    return b;
  }));
  if (drawerKey) renderDrawer();
}
const chipBtn = (it, on, onPick) => {
  const b = el('button', 'chip');
  b.type = 'button';
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-checked', String(on));
  b.innerHTML = it.html;
  b.onclick = (ev) => { ev.stopPropagation(); onPick(); };
  return b;
};
function renderDrawer() {
  const box = $('o-drawer-chips');
  if (drawerKey === 'custom') {
    $('o-drawer-head').textContent = 'CUSTOM — 細かい調整';
    box.className = 'drawer-rows';
    box.replaceChildren(...customDefs().flatMap((d) => [
      el('span', 'mono row-label', d.label),
      (() => { const r = el('div', 'drawer-chips'); r.append(...d.items.map((it) => chipBtn(it, d.isOn(it), () => { if (!d.isOn(it)) { tick(1050, 0.018); d.pick(it); } }))); return r; })(),
    ]));
    return;
  }
  const d = settingDefs().find((x) => x.key === drawerKey);
  if (!d) { closeDrawer(); return; }
  $('o-drawer-head').textContent = d.label;
  box.className = 'drawer-chips';
  box.replaceChildren(...d.items.map((it) => chipBtn(it, d.isOn(it), () => {
    closeDrawer();
    if (!d.isOn(it)) { tick(1050, 0.018); d.pick(it); } else renderSettings();
  })));
}
function openDrawer(key) {
  drawerKey = key;
  $('o-drawer').hidden = false;
  renderSettings();
}
function closeDrawer() {
  if (!drawerKey && $('o-drawer').hidden) return;
  drawerKey = null;
  $('o-drawer').hidden = true;
  if (screen === 'out') renderSettings();
}
document.addEventListener('click', (ev) => { if (drawerKey && !ev.target.closest('#o-drawer, #o-settings')) closeDrawer(); });

// ---------- GRID：ライブプレビュー ----------
let gridUrl = null, gridBlob = null, gridSeq = 0;
async function updateGrid() {
  const seq = ++gridSeq;
  const empty = !logPool().length;
  $('g-empty').hidden = !empty;
  $('o-save').disabled = true;
  if (empty) {
    $('g-img').removeAttribute('src');
    gridBlob = null; pureLayout = null;
    $('g-info').textContent = '';
    placeSwapSel();
    renderOutMode();
    return;
  }
  try {
    await fontsReady;
    const canvas = document.createElement('canvas');
    await renderPure(canvas);
    const blob = await toBlob(canvas, 'image/jpeg', 0.92);
    if (seq !== gridSeq || screen !== 'out' || outTab !== 'grid') return;
    if (gridUrl) URL.revokeObjectURL(gridUrl);
    gridBlob = blob;
    gridUrl = URL.createObjectURL(blob);
    $('g-img').src = gridUrl;
    renderOutMode();
    renderGridBar();
    if (pure.bg === 'tint') renderSettings(); // AUTO TINT の色見本を更新
    requestAnimationFrame(placeSwapSel);
    $('o-save').disabled = false;
  } catch (err) {
    console.error(err);
    toast('プレビューを作れませんでした');
  }
}
function renderGridBar() {
  const L = pureLayout;
  const sel = swapSel != null && L;
  $('g-detail').hidden = $('g-del').hidden = !sel;
  disarmGridDel();
  $('g-reset').hidden = sel || !L || L.ids.every((id, i) => id === logPool().slice(-L.ids.length)[i].id);
  $('g-info').textContent = !L ? '' : sel
    ? `${pad2(swapSel + 1)} SELECTED → TAP ANOTHER TO SWAP`
    : `${pad2(L.n)} PHOTOS · ${L.C}×${L.R}${L.total > L.n ? ` (OF ${pad2(L.total)})` : ''} · TAP 2 TO SWAP`;
}

// プレビュー上の選択枠
function cellRect() {
  const img = $('g-img'), L = pureLayout, st = $('g-stage').getBoundingClientRect(), ir = img.getBoundingClientRect();
  const k = Math.min(ir.width / L.W, ir.height / L.H);
  return { k, ox: ir.left - st.left + (ir.width - L.W * k) / 2, oy: ir.top - st.top + (ir.height - L.H * k) / 2, ir };
}
function placeSwapSel() {
  const sel = $('g-sel');
  if (swapSel == null || !pureLayout || outTab !== 'grid' || !$('g-img').src) { sel.hidden = true; return; }
  const { k, ox, oy } = cellRect(), c = pureLayout.cells[swapSel];
  Object.assign(sel.style, { left: `${ox + c.x * k}px`, top: `${oy + c.y * k}px`, width: `${c.w * k}px`, height: `${c.h * k}px` });
  sel.hidden = false;
}
function cellAt(ev) {
  if (!pureLayout) return -1;
  const { k, ir } = cellRect(), L = pureLayout;
  const x = (ev.clientX - ir.left - (ir.width - L.W * k) / 2) / k;
  const y = (ev.clientY - ir.top - (ir.height - L.H * k) / 2) / k;
  return L.cells.findIndex((c, idx) => idx < L.n && x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h);
}
const cellEntry = (i) => entries.find((e) => e.id === pureLayout.ids[i]);
// 長押し（0.5秒）でその写真の小窓
let pressTimer = null, pressAt = null, longFired = false;
$('g-img').addEventListener('pointerdown', (ev) => {
  longFired = false;
  const i = cellAt(ev);
  if (i < 0) return;
  pressAt = [ev.clientX, ev.clientY];
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => { longFired = true; tick(720, 0.03); swapSel = null; placeSwapSel(); renderGridBar(); openInspect(cellEntry(i)); }, 500);
});
$('g-img').addEventListener('pointermove', (ev) => { if (pressAt && Math.hypot(ev.clientX - pressAt[0], ev.clientY - pressAt[1]) > 10) clearTimeout(pressTimer); });
['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => $('g-img').addEventListener(t, () => { clearTimeout(pressTimer); pressAt = null; }));
$('g-img').addEventListener('contextmenu', (ev) => ev.preventDefault()); // 長押しメニューより小窓を優先
$('g-img').addEventListener('click', (ev) => {
  if (longFired) { longFired = false; return; }
  const i = cellAt(ev);
  if (i < 0) return;
  if (swapSel == null) { swapSel = i; tick(1050, 0.018); }
  else if (swapSel === i) swapSel = null;
  else {
    [pure.order[swapSel], pure.order[i]] = [pure.order[i], pure.order[swapSel]];
    swapSel = null;
    tick(1320, 0.02);
    updateGrid();
  }
  placeSwapSel();
  renderGridBar();
});
$('g-detail').onclick = () => { if (swapSel == null) return; const e = cellEntry(swapSel); swapSel = null; placeSwapSel(); renderGridBar(); openInspect(e); };
let gArm;
function disarmGridDel() { clearTimeout(gArm); $('g-del').classList.remove('armed'); $('g-del').textContent = 'DEL'; }
$('g-del').onclick = async () => {
  const b = $('g-del');
  if (!b.classList.contains('armed')) { b.classList.add('armed'); b.textContent = 'TAP AGAIN'; gArm = setTimeout(disarmGridDel, 3000); return; }
  const e = cellEntry(swapSel);
  swapSel = null;
  placeSwapSel();
  if (e) await removeEntry(e);
};
$('g-reset').onclick = () => { pure.order = null; swapSel = null; placeSwapSel(); updateGrid(); };
window.addEventListener('resize', placeSwapSel);

// ---------- SAVE：今見ている内容をそのまま高解像度で → 必ずプレビューで確認してから保存 ----------
const RECEIPT_ITEMS = 14; // レシート明細に載せる上限（写真は 9:16 で最新9枚 / 4:5 で最新6枚）
async function receiptBlob(list) {
  await fontsReady;
  const canvas = document.createElement('canvas');
  drawReceipt(canvas, await shareItems(list.slice(-RECEIPT_ITEMS)), todayColor(), rcpt.ratio, walkCount(), rcpt.paper);
  return toBlob(canvas, 'image/jpeg', 0.92);
}
// 収録内容の説明（例：9:16 · 1080×1920 · 写真 最新9枚 / 全12枚）
function saveSpec(w, h) {
  const total = logPool().length;
  if (outTab === 'grid') {
    const n = pureLayout ? pureLayout.n : 0;
    return `${pure.ratio === 'auto' ? 'AUTO' : pure.ratio} · ${w}×${h} · ${n < total ? `最新${n}枚 / 全${total}枚` : `全${total}枚`}`;
  }
  const cap = rcpt.ratio === 'story' ? 9 : 6, n = Math.min(cap, total);
  return `${rcpt.ratio === 'story' ? '9:16' : '4:5'} · ${w}×${h} · 写真 ${n < total ? `最新${n}枚 / 全${total}枚` : `全${total}枚`}`;
}
let saving = false;
$('o-save').onclick = async () => {
  const list = logPool();
  if (!list.length) { toast('まだ写真がありません。CAMERA で撮ってね'); return; }
  if (saving) return;
  saving = true;
  try {
    const c = todayColor();
    const name = `color-hunting-${c ? c.id : 'all'}-${outTab === 'grid' ? 'puregrid' : 'receipt'}-${ymd(Date.now(), '')}.jpg`;
    let blob;
    if (outTab === 'grid') blob = gridBlob;
    else {
      // ちぎり演出（紙が下に落ちる）と画像生成を同時に → 紙はすぐ印字し直される（データは消えない）
      tick(420, 0.09, 0.06);
      const p = $('r-sheet'); // 紙本体とギザギザを一緒に動かす
      p.classList.remove('tearing'); void p.offsetWidth; p.classList.add('tearing');
      [blob] = await Promise.all([receiptBlob(list), wait(440)]);
      p.classList.remove('tearing');
      p.classList.add('reprint');
      setTimeout(() => p.classList.remove('reprint'), 500);
    }
    if (blob) openSaveView(blob, new File([blob], name, { type: 'image/jpeg' }));
  } catch (err) {
    console.error(err);
    toast('画像を作れませんでした');
  } finally {
    saving = false;
  }
};
let svUrl = null, svFile = null;
function openSaveView(blob, file) {
  if (svUrl) URL.revokeObjectURL(svUrl);
  svUrl = URL.createObjectURL(blob);
  svFile = file;
  $('sv-head').textContent = `PREVIEW // ${outTab === 'grid' ? 'PURE GRID' : 'RECEIPT'}`;
  $('sv-spec').textContent = '';
  $('sv-img').onload = () => { $('sv-spec').textContent = saveSpec($('sv-img').naturalWidth, $('sv-img').naturalHeight); };
  $('sv-img').src = svUrl;
  $('save-view').showModal();
}
// iOS は共有シート（「画像を保存」で写真アプリへ）。使えなければダウンロード
$('sv-save').onclick = async () => {
  if (!svFile) return;
  if (navigator.canShare && navigator.canShare({ files: [svFile] })) {
    try { await navigator.share({ files: [svFile] }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  const a = Object.assign(document.createElement('a'), { href: svUrl, download: svFile.name });
  document.body.append(a);
  a.click();
  a.remove();
  toast('画像を保存しました（元の写真はそのまま残っています）');
};
$('sv-close').onclick = () => $('save-view').close();
$('save-view').addEventListener('click', (ev) => { if (ev.target === $('save-view')) $('save-view').close(); });

// ---------- 地図（Leaflet + OpenStreetMap。開いたときだけ読み込む） ----------
const LEAFLET = 'https://unpkg.com/leaflet@1.9.4/dist/';
let leafletReady = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletReady) {
    leafletReady = new Promise((resolve, reject) => {
      const css = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: LEAFLET + 'leaflet.css' });
      const js = Object.assign(document.createElement('script'), { src: LEAFLET + 'leaflet.js' });
      js.onload = () => resolve(window.L);
      js.onerror = () => { leafletReady = null; reject(new Error('leaflet load failed')); };
      document.head.append(css, js);
    });
  }
  return leafletReady;
}

let map = null;
function setMapNote(text) {
  $('map-note').textContent = text;
  $('map-note').hidden = !text;
}
async function openMap() {
  const placed = entries.filter((e) => e.location);
  $('map-title').textContent = `MAP.APP // ${pad2(placed.length)} PINS`;
  setMapNote(
    entries.length > placed.length
      ? `場所を記録していない ${entries.length - placed.length} 件は地図に出ません。`
      : ''
  );
  $('map-dialog').showModal();
  if (!placed.length) {
    if (map) { map.remove(); map = null; }
    $('map').replaceChildren();
    setMapNote('まだ場所つきの記録がありません。位置情報を許可して撮ると、撮った場所が自動で地図に並びます。');
    return;
  }
  let L;
  try {
    L = await loadLeaflet();
  } catch {
    setMapNote('地図を読み込めませんでした（オフラインかも）。ネットにつないでもう一度開いてね。');
    return;
  }
  if (!$('map-dialog').open) return;
  if (map) map.remove();
  map = L.map('map', { zoomControl: true });
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  const bounds = [];
  for (const e of placed) {
    const ll = [e.location.lat, e.location.lng];
    bounds.push(ll);
    const icon = L.divIcon({
      className: 'pin-wrap',
      html: `<div class="pin"><img src="${thumbUrl(e)}" alt=""><span class="dot" style="--c:${entryHex(e)}"></span></div>`,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      popupAnchor: [0, -24],
    });
    const pop = document.createElement('div');
    pop.className = 'pop';
    const img = Object.assign(document.createElement('img'), { src: thumbUrl(e), alt: displayName(e) });
    const title = Object.assign(document.createElement('b'), { textContent: `${itemNo(numberOf(e))} · ${displayName(e)}` });
    const date = Object.assign(document.createElement('small'), { textContent: `${ymd(e.createdAt)} ${hhmm(e.createdAt)} · ${entryHex(e)}` });
    const btn = Object.assign(document.createElement('button'), { type: 'button', textContent: 'OPEN' });
    btn.onclick = () => { closeMap(); openDetail(e); };
    pop.append(img, title, date, btn);
    L.marker(ll, { icon }).addTo(map).bindPopup(pop);
  }
  map.invalidateSize();
  if (bounds.length === 1) map.setView(bounds[0], 16);
  else map.fitBounds(bounds, { padding: [40, 40], maxZoom: 17 });
}
function closeMap() { $('map-dialog').close(); }
$('map-btn').onclick = openMap;
$('map-close').onclick = closeMap;
$('map-dialog').addEventListener('click', (ev) => { if (ev.target === $('map-dialog')) closeMap(); });

// ---------- バックアップ（JSON書き出し・読み込み） ----------
const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
function dataUrlToBlob(url) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(url || '');
  if (!m || !m[2]) throw new Error('bad image');
  const bin = atob(m[3]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] || 'image/jpeg' });
}

function openMenu() {
  $('menu-stat').textContent = `STORED: ${String(entries.length).padStart(3, '0')} PHOTOS（この端末内）`;
  $('menu-dialog').showModal();
}
$('menu-btn').onclick = openMenu;
$('menu-close').onclick = () => $('menu-dialog').close();
$('menu-dialog').addEventListener('click', (ev) => { if (ev.target === $('menu-dialog')) $('menu-dialog').close(); });

$('export-btn').onclick = async () => {
  if (!entries.length) { toast('まだ書き出すものがありません'); return; }
  const btn = $('export-btn');
  btn.disabled = true;
  try {
    const out = [];
    for (const e of entries) out.push({ ...e, image: await blobToDataUrl(e.image) });
    const json = JSON.stringify({ app: 'sanpo-zukan', version: 1, exportedAt: Date.now(), entries: out });
    const d = new Date();
    const name = `hue-hunt-backup-${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}.json`;
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: 'HUE HUNT バックアップ' });
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(file);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast(`${entries.length} 件を書き出しました`);
  } catch (err) {
    console.error(err);
    toast('書き出しに失敗しました');
  } finally {
    btn.disabled = false;
  }
};

$('import-file').addEventListener('change', async (ev) => {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast('読み込めないファイルです');
    return;
  }
  if (!data || data.app !== 'sanpo-zukan' || !Array.isArray(data.entries)) {
    toast('HUE HUNTのバックアップではないようです');
    return;
  }
  const have = new Set(entries.map((e) => e.id));
  let added = 0, skipped = 0, broken = 0;
  for (const raw of data.entries) {
    if (!raw || typeof raw.id !== 'string' || have.has(raw.id)) { skipped++; continue; }
    try {
      const loc = raw.location;
      const entry = {
        id: raw.id,
        createdAt: Number(raw.createdAt) || Date.now(),
        image: dataUrlToBlob(raw.image),
        title: String(raw.title || '').slice(0, 30),
        memo: String(raw.memo || '').slice(0, 120),
        location: loc && Number.isFinite(+loc.lat) && Number.isFinite(+loc.lng) ? { lat: +loc.lat, lng: +loc.lng } : null,
        color: colorOf(raw.color) ? raw.color : null,
        colorRatio: Number.isFinite(+raw.colorRatio) && raw.colorRatio !== null ? +raw.colorRatio : null,
        hex: /^#[0-9A-Fa-f]{6}$/.test(raw.hex || '') ? raw.hex.toUpperCase() : null,
        palette: Array.isArray(raw.palette) ? raw.palette.filter((h) => /^#[0-9A-Fa-f]{6}$/.test(h)).slice(0, 3) : null,
        picked: !!raw.picked,
      };
      await putEntry(entry);
      entries.push(entry);
      have.add(entry.id);
      added++;
    } catch (err) {
      console.error(err);
      broken++;
    }
  }
  entries.sort((a, b) => a.createdAt - b.createdAt);
  renderGrid();
  $('menu-stat').textContent = `STORED: ${String(entries.length).padStart(3, '0')} PHOTOS（この端末内）`;
  backfillHex();
  toast(`${added} 件を追加` + (skipped ? `（${skipped} 件は登録済み）` : '') + (broken ? `・${broken} 件は壊れていて読めず` : ''));
});

// HEX・MATCHを持っていない古いデータは、写真から計算して保存しておく
async function backfillHex() {
  let changed = false;
  for (const e of entries.filter((x) => !x.hex || !x.palette || (x.color && x.colorRatio == null))) {
    try {
      const a = analyzeColors(await loadImage(e.image));
      if (!e.hex) e.hex = (e.color && a.hexes[e.color]) || a.dominant;
      if (!e.palette) e.palette = a.palette;
      if (e.color && e.colorRatio == null && a.ratios[e.color]) e.colorRatio = a.ratios[e.color].score;
      await putEntry(e);
      changed = true;
    } catch (err) {
      console.error(err);
    }
  }
  if (changed) renderGrid();
}

// ---------- 窓のタイトルバーの × ：その窓を閉じる（全ダイアログ共通） ----------
document.querySelectorAll('dialog .win-x').forEach((b) => {
  b.addEventListener('click', () => b.closest('dialog').close());
});

// ---------- 起動 ----------
(async () => {
  try {
    entries = (await getAll()).sort((a, b) => a.createdAt - b.createdAt);
  } catch (err) {
    console.error(err);
    toast('この端末では図鑑を保存できないようです');
  }
  renderGrid();
  showScreen('camera'); // 起動したらすぐ撮れる
  backfillHex();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
