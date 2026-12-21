export const FORM_SPEC = {
  widthMm: 210,
  heightMm: 297,
  markers: {
    tl: { x: 17.5, y: 17.5 },
    tr: { x: 192.5, y: 17.5 },
    bl: { x: 17.5, y: 279.5 },
    br: { x: 192.5, y: 279.5 }
  },
  idRows: 9,
  idCols: 10,
  idX: (val) => 60 + val * 10,
  idY: (row) => 62 + row * 8,
  questions: 25,
  options: ['A', 'B', 'C', 'D', 'E'],
  colStarts: [25, 82.5, 140],
  qX: (q, o) => [25, 82.5, 140][Math.floor(q / 10)] + 6 + o * 9,
  qY: (q) => 145 + (q % 10) * 13
};

// Gri tonlama + Otsu/uyarlanabilir eşikleme
export function toBinaryMask(imageData) {
  const { data, width, height } = imageData;
  const gray = new Uint8Array(width * height);
  const hist = new Int32Array(256);

  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    const g = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    gray[p] = g;
    hist[g]++;
  }

  // Otsu eşik değeri
  const total = width * height;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0, wB = 0, maxVar = -1, threshold = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }

  const mask = new Uint8Array(width * height);
  for (let i = 0; i < total; i++) {
    mask[i] = gray[i] < threshold ? 1 : 0;
  }
  return { mask, width, height, threshold };
}

// Bağlantılı Bileşen Analizi (CCA) ile aday işaretçileri bulma
export function findComponents(mask, width, height) {
  const visited = new Uint8Array(width * height);
  const comps = [];
  const stack = new Int32Array(width * height);
  const minArea = Math.max(40, (width * height) * 0.0004);
  const maxArea = (width * height) * 0.04;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const start = y * width + x;
      if (!mask[start] || visited[start]) continue;

      let sp = 0;
      stack[sp++] = start;
      visited[start] = 1;

      let area = 0, minX = x, maxX = x, minY = y, maxY = y;
      let sumX = 0, sumY = 0;

      while (sp > 0) {
        const idx = stack[--sp];
        const cx = idx % width;
        const cy = (idx / width) | 0;
        area++;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        const nbs = [idx - 1, idx + 1, idx - width, idx + width];
        for (let k = 0; k < 4; k++) {
          const ni = nbs[k];
          if (ni >= 0 && ni < width * height && mask[ni] && !visited[ni]) {
            visited[ni] = 1;
            stack[sp++] = ni;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const ratio = bw / bh;
      if (area >= minArea && area <= maxArea && ratio > 0.72 && ratio < 1.38) {
        const boxArea = bw * bh;
        const fillRatio = area / boxArea;
        // Köşe işaretleri içi boş çerçeve olduğu için doluluk oranı orta aralıkta olur
        if (fillRatio > 0.22 && fillRatio < 0.85) {
          comps.push({
            cx: sumX / area,
            cy: sumY / area,
            minX, maxX, minY, maxY,
            area,
            fillRatio
          });
        }
      }
    }
  }
  return comps;
}

// 4 köşeyi sırala ve hangisinin daire (yön) olduğunu tespit et
export function detectCornersAndOrientation(mask, width, height) {
  const comps = findComponents(mask, width, height);
  if (comps.length < 4) return null;

  // Görüntü merkezine göre 4 çeyreğin en güçlü bileşenini seç
  const midX = width / 2;
  const midY = height / 2;
  const buckets = { tl: null, tr: null, bl: null, br: null };

  for (const c of comps) {
    const key = (c.cy < midY ? 't' : 'b') + (c.cx < midX ? 'l' : 'r');
    const score = c.area * (1 - Math.abs(c.fillRatio - 0.52));
    if (!buckets[key] || score > buckets[key].score) {
      buckets[key] = { ...c, score };
    }
  }

  if (!buckets.tl || !buckets.tr || !buckets.bl || !buckets.br) return null;

  // Daireyi (br) dairesellik skoruyla doğrula: köşelere göre merkezde piksel yoğunluğu daha yüksek
  const circularity = (c) => {
    const r = ((c.maxX - c.minX) + (c.maxY - c.minY)) / 4;
    const expectedArea = Math.PI * r * r;
    return 1 - Math.min(1, Math.abs(c.area - expectedArea) / Math.max(1, expectedArea));
  };

  const corners = [buckets.tl, buckets.tr, buckets.bl, buckets.br];
  let circleIdx = 3;
  let bestCirc = -1;
  corners.forEach((c, i) => {
    const sc = circularity(c);
    if (sc > bestCirc) {
      bestCirc = sc;
      circleIdx = i;
    }
  });

  // Formun üst kenarı kameranın soluna bakacak şekilde tutulmalı:
  // Normal yön: TL(sol-üst), TR(sağ-üst), BL(sol-alt), BR(sağ-alt daire)
  // 90° sola çevrilmiş formda daire sağ-üst veya sol-üstte kalırsa yanlış yön uyarısı verilir.
  const isWrongOrientation = circleIdx !== 3;

  return {
    tl: { x: buckets.tl.cx, y: buckets.tl.cy },
    tr: { x: buckets.tr.cx, y: buckets.tr.cy },
    bl: { x: buckets.bl.cx, y: buckets.bl.cy },
    br: { x: buckets.br.cx, y: buckets.br.cy },
    isWrongOrientation
  };
}

// 8x8 doğrusal sistem çözücü (Gaussian elimination) - Homografi için
function solveLinear8(A, b) {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let piv = i;
    for (let r = i + 1; r < n; r++) {
      if (Math.abs(M[r][i]) > Math.abs(M[piv][i])) piv = r;
    }
    [M[i], M[piv]] = [M[piv], M[i]];
    const div = M[i][i] || 1e-12;
    for (let c = i; c <= n; c++) M[i][c] /= div;
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i];
      for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c];
    }
  }
  return M.map((row) => row[n]);
}

// Hedef (mm) -> Kaynak (px) ters homografi matrisi
export function computeHomography(srcPts, dstPts) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const x = dstPts[i].x, y = dstPts[i].y;
    const u = srcPts[i].x, v = srcPts[i].y;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear8(A, b);
  return [...h, 1];
}

function projectPoint(H, x, y) {
  const w = H[6] * x + H[7] * y + H[8] || 1e-12;
  return {
    x: (H[0] * x + H[1] * y + H[2]) / w,
    y: (H[3] * x + H[4] * y + H[5]) / w
  };
}

function bubbleFillRatio(mask, width, height, H, mmX, mmY, radiusMm = 2.4) {
  const pxPerMm = 3.2;
  const r = Math.max(2, Math.round(radiusMm * pxPerMm));
  let dark = 0, total = 0;

  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r) continue;
      const p = projectPoint(H, mmX + dx / pxPerMm, mmY + dy / pxPerMm);
      const ix = Math.round(p.x);
      const iy = Math.round(p.y);
      if (ix >= 0 && ix < width && iy >= 0 && iy < height) {
        total++;
        if (mask[iy * width + ix]) dark++;
      }
    }
  }
  return total ? dark / total : 0;
}

export function processFormFrame(imageData) {
  const { mask, width, height } = toBinaryMask(imageData);
  const corners = detectCornersAndOrientation(mask, width, height);
  if (!corners) {
    return { status: 'NO_MARKERS', message: 'Dört köşe işareti algılanamadı.' };
  }

  if (corners.isWrongOrientation) {
    return {
      status: 'WRONG_ORIENTATION',
      corners,
      message: 'Form yanlış yönde. Üst kenarı kameranın soluna çevirin.'
    };
  }

  const srcPts = [corners.tl, corners.tr, corners.bl, corners.br];
  const dstPts = [
    FORM_SPEC.markers.tl,
    FORM_SPEC.markers.tr,
    FORM_SPEC.markers.bl,
    FORM_SPEC.markers.br
  ];
  const H = computeHomography(srcPts, dstPts);

  // 9 haneli öğrenci numarası
  let studentNo = '';
  const idThreshold = 0.42;
  for (let row = 0; row < FORM_SPEC.idRows; row++) {
    const scores = [];
    for (let val = 0; val < FORM_SPEC.idCols; val++) {
      const ratio = bubbleFillRatio(
        mask, width, height, H,
        FORM_SPEC.idX(val), FORM_SPEC.idY(row), 2.3
      );
      scores.push({ val, ratio });
    }
    scores.sort((a, b) => b.ratio - a.ratio);
    studentNo += scores[0].ratio >= idThreshold ? String(scores[0].val) : '?';
  }

  // 25 soru
  const answers = [];
  const markThreshold = 0.42;
  for (let q = 0; q < FORM_SPEC.questions; q++) {
    const marked = [];
    for (let o = 0; o < FORM_SPEC.options.length; o++) {
      const ratio = bubbleFillRatio(
        mask, width, height, H,
        FORM_SPEC.qX(q, o), FORM_SPEC.qY(q), 2.1
      );
      if (ratio >= markThreshold) {
        marked.push(FORM_SPEC.options[o]);
      }
    }
    if (marked.length === 0) {
      answers.push({ status: 'BLANK', value: null });
    } else if (marked.length > 1) {
      answers.push({ status: 'DUPLICATE', value: marked.join(',') });
    } else {
      answers.push({ status: 'MARKED', value: marked[0] });
    }
  }

  return {
    status: 'OK',
    corners,
    studentNo,
    answers
  };
}