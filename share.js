// シェア用まとめ画像の描画（Canvas）。
// items: 撮った順の配列 [{ img, name, time, hex, match, createdAt }]  ※ match は 0-100 or null
// color: COLORS の要素（en/label/hex）か null（＝すべての色）

export const MONO = '"IBM Plex Mono", "Noto Sans JP", "Menlo", monospace';
export const SANS = '"Inter", "Noto Sans JP", "Hiragino Sans", sans-serif';

const pad2 = (n) => String(n).padStart(2, '0');
export const ymd = (t, sep = '.') => { const d = new Date(t); return `${d.getFullYear()}${sep}${pad2(d.getMonth() + 1)}${sep}${pad2(d.getDate())}`; };

export function drawCover(ctx, img, x, y, size) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  const side = Math.min(w, h);
  ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side, x, y, size, size);
}

// 1行に収まらなければ「…」で切る
function fit(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = text;
  while (t && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

// 写真たちの日付（同じ日なら1日、またがるなら範囲）
export function dateRange(items) {
  if (!items.length) return ymd(Date.now());
  const ts = items.map((i) => i.createdAt);
  const a = Math.min(...ts), b = Math.max(...ts);
  return ymd(a) === ymd(b) ? ymd(a) : `${ymd(a)} – ${ymd(b).slice(5)}`;
}

// 見た目だけのバーコード（中身は日付と色から決まる＝毎回同じ形）
function barcode(ctx, x, y, w, h, seed, color) {
  let s = 0;
  for (const ch of seed) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  const bars = [];
  let total = 0;
  while (total < w) {
    s = (s * 1103515245 + 12345) >>> 0;
    const bw = 2 + (s % 4) * 2;
    bars.push(bw);
    total += bw + 3;
  }
  ctx.fillStyle = color;
  let cx = x;
  bars.forEach((bw, i) => { if (i % 2 === 0 && cx + bw <= x + w) ctx.fillRect(cx, y, bw, h); cx += bw + 3; });
}

function dashed(ctx, x1, y1, x2, color) {
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.setLineDash([8, 8]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y1); ctx.stroke();
  ctx.restore();
}

/* ---------- 02: 感熱紙レシート（1080×1920 ストーリー / 1080×1350） ---------- */
// paper: 'white'（白い感熱紙・暗い台）／'black'（黒い紙・シルバーの台）
export function drawReceipt(canvas, items, color, ratio = 'story', walkNo = 1, paper = 'white') {
  const dark = paper === 'black';
  const story = ratio === 'story';
  const W = 1080, H = story ? 1920 : 1350;
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const ink = dark ? '#ECECE8' : '#141414', sub = dark ? '#9A9CA1' : '#55565A';
  const name = color ? `${color.en} (${color.label})` : 'ALL COLORS';
  const date = dateRange(items);
  const photos = items.slice(story ? -9 : -6);

  ctx.fillStyle = dark ? '#D6D8DC' : '#18191C'; ctx.fillRect(0, 0, W, H);
  const px = 110, pw = W - 220, top = story ? 96 : 64, bottom = H - (story ? 96 : 64);
  const step = 22, zz = 14;
  // ギザギザの紙
  ctx.save();
  ctx.shadowColor = dark ? 'rgba(0,0,0,.32)' : 'rgba(0,0,0,.48)'; ctx.shadowBlur = 40; ctx.shadowOffsetY = 18;
  ctx.fillStyle = dark ? '#141518' : '#F6F6F2';
  ctx.beginPath(); ctx.moveTo(px, top + zz);
  for (let x = px; x < px + pw; x += step) { ctx.lineTo(x + step / 2, top); ctx.lineTo(Math.min(px + pw, x + step), top + zz); }
  ctx.lineTo(px + pw, bottom - zz);
  for (let x = px + pw; x > px; x -= step) { ctx.lineTo(x - step / 2, bottom); ctx.lineTo(Math.max(px, x - step), bottom - zz); }
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // 感熱紙のざらつき
  for (let i = 0; i < 2600; i++) {
    ctx.fillStyle = `rgba(${dark ? '255,255,255' : '0,0,0'},${Math.random() * 0.035})`;
    ctx.fillRect(px + 10 + Math.random() * (pw - 20), top + 20 + Math.random() * (bottom - top - 40), 2, 2);
  }

  const L = px + 64, R = px + pw - 64, IW = R - L;
  ctx.fillStyle = ink; ctx.textAlign = 'center';
  ctx.font = `700 32px ${MONO}`; ctx.fillText('*** COLOR HUNTING RECEIPT ***', W / 2, top + 92);
  ctx.fillStyle = sub; ctx.font = `400 20px ${MONO}`;
  ctx.fillText(`WALK #${String(walkNo).padStart(3, '0')}    DATE: ${date}    QTY: ${pad2(items.length)}`, W / 2, top + 132);
  dashed(ctx, L, top + 162, R, ink);
  ctx.font = `700 22px ${MONO}`;
  const tLine = `TARGET: ${name}`;
  const tW = ctx.measureText(tLine).width + (color ? 32 : 0);
  ctx.textAlign = 'left'; ctx.fillStyle = ink;
  if (color) {
    ctx.fillStyle = color.hex; ctx.fillRect(W / 2 - tW / 2, top + 186, 20, 20);
    ctx.strokeStyle = ink; ctx.lineWidth = 2; ctx.strokeRect(W / 2 - tW / 2, top + 186, 20, 20);
    ctx.fillStyle = ink;
  }
  ctx.fillText(tLine, W / 2 - tW / 2 + (color ? 32 : 0), top + 204);
  dashed(ctx, L, top + 228, R, ink);

  // 写真（3列）
  const cols = 3, gap = 16, cell = (IW - gap * (cols - 1)) / cols, gy = top + 260;
  const rows = Math.max(1, Math.ceil(photos.length / cols));
  photos.forEach((it, i) => {
    const x = L + (i % cols) * (cell + gap), y = gy + Math.floor(i / cols) * (cell + gap);
    drawCover(ctx, it.img, x, y, cell);
    ctx.strokeStyle = dark ? 'rgba(255,255,255,.16)' : 'rgba(20,20,20,.18)'; ctx.lineWidth = 2; ctx.strokeRect(x, y, cell, cell);
  });

  // 明細
  let y = gy + rows * (cell + gap) + 34;
  dashed(ctx, L, y, R, ink);
  y += 42;
  const footerTop = bottom - 210;
  const lineH = story ? 44 : 36;
  const maxRows = Math.max(0, Math.floor((footerTop - 20 - y) / lineH) + 1);
  items.slice(-maxRows).forEach((it, i) => {
    ctx.fillStyle = it.hex; ctx.fillRect(L, y - 15, 16, 16);
    ctx.fillStyle = ink; ctx.textAlign = 'right'; ctx.font = `400 19px ${MONO}`;
    const meta = `${it.hex}  ${it.match == null ? '--' : it.match + '%'}`;
    ctx.fillText(meta, R, y);
    const mW = ctx.measureText(meta).width;
    ctx.textAlign = 'left'; ctx.font = `600 20px ${MONO}`;
    ctx.fillText(fit(ctx, `${pad2(items.length - Math.min(items.length, maxRows) + i + 1)}. ${it.name}`, IW - 28 - mW - 20), L + 28, y);
    y += lineH;
  });

  const matched = items.filter((i) => i.match != null);
  const avg = matched.length ? Math.round(matched.reduce((a, b) => a + b.match, 0) / matched.length) : null;
  dashed(ctx, L, footerTop, R, ink);
  ctx.fillStyle = ink; ctx.font = `700 22px ${MONO}`;
  ctx.textAlign = 'left'; ctx.fillText(`TOTAL FINDS: ${pad2(items.length)}`, L, footerTop + 42);
  ctx.textAlign = 'right'; ctx.fillText(`AVG MATCH: ${avg == null ? '--' : avg + '%'}`, R, footerTop + 42);
  barcode(ctx, W / 2 - 230, footerTop + 68, 460, 62, date + name, ink);
  ctx.textAlign = 'center'; ctx.font = `700 22px ${MONO}`;
  ctx.fillText('THANK YOU FOR WALKING', W / 2, bottom - 44);
}

/* ---------- PURE GRID（文字・装飾なし。写真だけを並べる） ---------- */
// 1:1の写真を任意の長方形セルに object-fit: cover 相当で描く（歪ませない）
function drawCoverRect(ctx, img, x, y, w, h) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const s = Math.max(w / iw, h / ih);
  const sw = w / s, sh = h / s;
  ctx.drawImage(img, (iw - sw) / 2, (ih - sh) / 2, sw, sh, x, y, w, h);
}

const rgbToHsl = (r, g, b) => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60; if (h < 0) h += 360;
  }
  return [h, s, l];
};
const hslToHex = (h, s, l) => {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return '#' + [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
};
// 彩度と明度を少し落ち着かせる（余白色が写真より目立たないように）
export function calmHex(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [h, s, l] = rgbToHsl(n >> 16, (n >> 8) & 255, n & 255);
  return hslToHex(h, Math.min(s * 0.62, 0.42), Math.min(0.7, Math.max(0.26, l * 0.85 + 0.06)));
}
// AUTO TINT：グリッドの全写真をサンプリングした平均色を、落ち着いたトーンに整える
export function autoTint(imgs) {
  const N = 24, c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  let r = 0, g = 0, b = 0, k = 0;
  for (const img of imgs) {
    ctx.clearRect(0, 0, N, N);
    drawCoverRect(ctx, img, 0, 0, N, N);
    const px = ctx.getImageData(0, 0, N, N).data;
    for (let i = 0; i < px.length; i += 4) { r += px[i]; g += px[i + 1]; b += px[i + 2]; k++; }
  }
  if (!k) return '#8E939C';
  return calmHex('#' + [r / k, g / k, b / k].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''));
}

// o = { cols, rows, gap, margin: 'none'|'side'|'frame', ratio: 'auto'|'1:1'|'4:5'|'9:16', bg }
// 返り値：描いたセルの位置（プレビュー上のタップ→どのコマか、の判定に使う）
export function drawPureGrid(canvas, imgs, o) {
  const W = 1080, C = o.cols, R = o.rows, g = o.gap;
  let H, left, top, cw, ch;
  const fixed = { '1:1': 1080, '4:5': 1350, '9:16': 1920 }[o.ratio];
  if (!fixed) {
    if (o.margin === 'none') {
      cw = ch = (W - (C - 1) * g) / C; left = top = 0; H = R * ch + (R - 1) * g;
    } else if (o.margin === 'frame') {
      const m = Math.round(W * 0.06);
      cw = ch = (W - 2 * m - (C - 1) * g) / C; left = top = m; H = R * ch + (R - 1) * g + 2 * m;
    } else { // side：縦長グリッドは4:5に、左右の帯で幅を合わせる
      top = g;
      if (R > C) {
        H = 1350;
        cw = ch = (H - 2 * top - (R - 1) * g) / R;
        left = (W - (C * cw + (C - 1) * g)) / 2;
        if (left < W * 0.05) { left = Math.round(W * 0.08); cw = ch = (W - 2 * left - (C - 1) * g) / C; H = R * ch + (R - 1) * g + 2 * top; }
      } else {
        left = Math.round(W * 0.1);
        cw = ch = (W - 2 * left - (C - 1) * g) / C; H = R * ch + (R - 1) * g + 2 * top;
      }
    }
  } else {
    H = fixed;
    if (o.margin === 'none') { // 比率に合わせてセルを長方形にし、写真は中央トリミング
      cw = (W - (C - 1) * g) / C; ch = (H - (R - 1) * g) / R; left = top = 0;
    } else if (o.margin === 'frame') {
      const m = Math.round(W * 0.06);
      cw = ch = Math.min((W - 2 * m - (C - 1) * g) / C, (H - 2 * m - (R - 1) * g) / R);
      left = (W - (C * cw + (C - 1) * g)) / 2; top = (H - (R * ch + (R - 1) * g)) / 2;
    } else {
      top = g;
      cw = ch = (H - 2 * top - (R - 1) * g) / R;
      if (C * cw + (C - 1) * g > W * 0.92) { cw = ch = (W * 0.92 - (C - 1) * g) / C; }
      left = (W - (C * cw + (C - 1) * g)) / 2; top = (H - (R * ch + (R - 1) * g)) / 2;
    }
  }
  H = Math.round(H);
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, W, H);
  // タイル境界は Math.round でそろえる（隣同士が同じ式＝同じ整数になるので、隙間0でも1pxの線が出ない）
  const edge = (start, size, i) => Math.round(start + i * (size + g));
  const cells = [];
  for (let i = 0; i < C * R; i++) {
    const c = i % C, r = Math.floor(i / C);
    const x0 = edge(left, cw, c), y0 = edge(top, ch, r);
    const x1 = Math.round(left + c * (cw + g) + cw), y1 = Math.round(top + r * (ch + g) + ch);
    cells.push({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    if (imgs[i]) drawCoverRect(ctx, imgs[i], x0, y0, x1 - x0, y1 - y0);
  }
  return { W, H, cells };
}
