/* ==========================================================================
   Xionex Vanilla QR Code Generator (/js/shared/qr.js — Zero Dependencies)
   - Byte mode, Error Correction Level M, automatic Version 1..10
   - Full Reed-Solomon GF(256) ECC, finder/alignment/timing patterns,
     8-mask penalty selection, BCH(15,5) format info & Golay(18,6) version info
   - High-contrast off-white rounded tile (#F8F9FA) with near-black (#0B0F14)
     modules and 4-module quiet zone for instant phone-camera scanning
   - Exports: encodeQrMatrix(text), renderQrSvg(text, opts), exportQrPng(text, size)
   ========================================================================== */

// Error Correction Level M parameters for Versions 1..10:
// [totalCodewords, ecPerBlock, group1Blocks, group1DataCw, group2Blocks, group2DataCw]
const VER_M = [
  null,
  [26, 10, 1, 16, 0, 0],     // V1  (max 14 bytes)
  [44, 16, 1, 28, 0, 0],     // V2  (max 26 bytes)
  [70, 26, 1, 44, 0, 0],     // V3  (max 42 bytes)
  [100, 18, 2, 32, 0, 0],    // V4  (max 62 bytes)
  [134, 24, 2, 43, 0, 0],    // V5  (max 84 bytes)
  [172, 16, 4, 27, 0, 0],    // V6  (max 106 bytes)
  [196, 18, 4, 31, 0, 0],    // V7  (max 122 bytes)
  [242, 22, 2, 38, 2, 39],   // V8  (max 152 bytes)
  [292, 22, 3, 36, 2, 37],   // V9  (max 180 bytes)
  [346, 26, 4, 43, 1, 44],   // V10 (max 213 bytes)
];

const ALIGN_POS = [
  null,
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

// GF(256) with primitive polynomial 0x11D
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i += 1) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j += 1) rem[j] = rem[j + 1];
    rem[ecCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j += 1) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return Array.from(rem);
}

function chooseVersion(byteLen) {
  for (let v = 1; v <= 10; v += 1) {
    const [, , g1b, g1d, g2b, g2d] = VER_M[v];
    const dataCw = g1b * g1d + g2b * g2d;
    const countBits = v <= 9 ? 8 : 16;
    const neededBits = 4 + countBits + byteLen * 8;
    if (neededBits <= dataCw * 8) return v;
  }
  throw new Error("QR payload exceeds Version 10-M capacity (213 bytes).");
}

function buildDataCodewords(bytes, version) {
  const [, , g1b, g1d, g2b, g2d] = VER_M[version];
  const totalDataCw = g1b * g1d + g2b * g2d;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >>> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i += 1) pushBits(bytes[i], 8);

  const maxBits = totalDataCw * 8;
  const term = Math.min(4, maxBits - bits.length);
  for (let i = 0; i < term; i += 1) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const cw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    cw.push(b);
  }
  const padBytes = [0xec, 0x11];
  let p = 0;
  while (cw.length < totalDataCw) {
    cw.push(padBytes[p % 2]);
    p += 1;
  }
  return cw;
}

function interleaveBlocks(dataCw, version) {
  const [, ecLen, g1b, g1d, g2b, g2d] = VER_M[version];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < g1b; i += 1) {
    const blk = dataCw.slice(offset, offset + g1d);
    offset += g1d;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEcc(blk, ecLen));
  }
  for (let i = 0; i < g2b; i += 1) {
    const blk = dataCw.slice(offset, offset + g2d);
    offset += g2d;
    dataBlocks.push(blk);
    ecBlocks.push(rsComputeEcc(blk, ecLen));
  }

  const out = [];
  const maxDataLen = Math.max(g1d, g2d);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (let b = 0; b < dataBlocks.length; b += 1) {
      if (i < dataBlocks[b].length) out.push(dataBlocks[b][i]);
    }
  }
  for (let i = 0; i < ecLen; i += 1) {
    for (let b = 0; b < ecBlocks.length; b += 1) {
      out.push(ecBlocks[b][i]);
    }
  }
  return out;
}

function bchFormatBits(ecBits2, mask3) {
  const data = (ecBits2 << 3) | mask3;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function bchVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function maskCond(maskId, r, c) {
  switch (maskId) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function scorePenalty(mat) {
  const n = mat.length;
  let pen = 0;
  // Rule 1: 5+ consecutive same-color modules
  for (let r = 0; r < n; r += 1) {
    let runR = 1;
    let runC = 1;
    for (let c = 1; c < n; c += 1) {
      if (mat[r][c] === mat[r][c - 1]) runR += 1;
      else {
        if (runR >= 5) pen += 3 + (runR - 5);
        runR = 1;
      }
      if (mat[c][r] === mat[c - 1][r]) runC += 1;
      else {
        if (runC >= 5) pen += 3 + (runC - 5);
        runC = 1;
      }
    }
    if (runR >= 5) pen += 3 + (runR - 5);
    if (runC >= 5) pen += 3 + (runC - 5);
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = mat[r][c];
      if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) pen += 3;
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) if (mat[r][c]) dark += 1;
  }
  const pct = (dark * 100) / (n * n);
  pen += Math.floor(Math.abs(pct - 50) / 5) * 10;
  return pen;
}

export function encodeQrMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ""));
  const version = chooseVersion(bytes.length);
  const size = version * 4 + 17;
  const dataCw = buildDataCodewords(bytes, version);
  const fullCw = interleaveBlocks(dataCw, version);

  const base = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, val) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    base[r][c] = val ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (top, left) => {
    for (let dr = -1; dr <= 7; dr += 1) {
      for (let dc = -1; dc <= 7; dc += 1) {
        const r = top + dr;
        const c = left + dc;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (border || inner));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const pos = ALIGN_POS[version];
  for (let i = 0; i < pos.length; i += 1) {
    for (let j = 0; j < pos.length; j += 1) {
      const cr = pos[i];
      const cc = pos[j];
      if (isFunc[cr][cc]) continue;
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const d = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, d !== 1);
        }
      }
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunc(8, i, 0);
      setFunc(i, 8, 0);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, 0);
    setFunc(size - 1 - i, 8, 0);
  }
  setFunc(size - 8, 8, 1); // Dark module

  // Version info for V7..V10
  if (version >= 7) {
    const vBits = bchVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = (vBits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  // Place data + ECC bits in zigzag
  const bitStream = [];
  for (let i = 0; i < fullCw.length; i += 1) {
    for (let b = 7; b >= 0; b -= 1) bitStream.push((fullCw[i] >>> b) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert += 1) {
      const r = upward ? size - 1 - vert : vert;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (!isFunc[r][c]) {
          base[r][c] = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and pick lowest penalty
  let bestMask = 0;
  let bestScore = Infinity;
  let bestMat = null;

  for (let m = 0; m < 8; m += 1) {
    const candidate = base.map((row, r) =>
      row.map((val, c) => (isFunc[r][c] ? val : maskCond(m, r, c) ? val ^ 1 : val))
    );
    // Write format info (EC Level M = 00)
    const fBits = bchFormatBits(0b00, m);
    for (let i = 0; i <= 5; i += 1) candidate[8][i] = (fBits >>> (14 - i)) & 1;
    candidate[8][7] = (fBits >>> 8) & 1;
    candidate[8][8] = (fBits >>> 7) & 1;
    candidate[7][8] = (fBits >>> 6) & 1;
    for (let i = 0; i <= 5; i += 1) candidate[5 - i][8] = (fBits >>> (5 - i)) & 1;
    for (let i = 0; i < 8; i += 1) candidate[8][size - 1 - i] = (fBits >>> i) & 1;
    for (let i = 0; i < 7; i += 1) candidate[size - 7 + i][8] = (fBits >>> (14 - i)) & 1;

    const score = scorePenalty(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = m;
      bestMat = candidate;
    }
  }

  return { version, size, mask: bestMask, matrix: bestMat };
}

export function renderQrSvg(text, { sizePx = 220, label = "Xionex payment QR code" } = {}) {
  const { matrix, size } = encodeQrMatrix(text);
  const quiet = 4;
  const total = size + quiet * 2;
  const paths = [];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) {
        paths.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
      }
    }
  }
  return `
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="${sizePx}"
      height="${sizePx}"
      viewBox="0 0 ${total} ${total}"
      role="img"
      aria-label="${String(label).replace(/"/g, "&quot;")}"
      shape-rendering="crispEdges"
      style="display:block; border-radius:12px; background:#F8F9FA;"
    >
      <rect width="${total}" height="${total}" rx="2" fill="#F8F9FA"/>
      <path d="${paths.join("")}" fill="#0B0F14"/>
    </svg>
  `.trim();
}

export function exportQrPng(text, sizePx = 512, filename = "xionex-qr.png") {
  const { matrix, size } = encodeQrMatrix(text);
  const quiet = 4;
  const total = size + quiet * 2;
  const canvas = document.createElement("canvas");
  canvas.width = sizePx;
  canvas.height = sizePx;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#F8F9FA";
  ctx.fillRect(0, 0, sizePx, sizePx);

  const scale = sizePx / total;
  ctx.fillStyle = "#0B0F14";
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (matrix[r][c]) {
        const x = Math.floor((c + quiet) * scale);
        const y = Math.floor((r + quiet) * scale);
        const w = Math.ceil((c + quiet + 1) * scale) - x;
        const h = Math.ceil((r + quiet + 1) * scale) - y;
        ctx.fillRect(x, y, w, h);
      }
    }
  }

  const dataUrl = canvas.toDataURL("image/png");
  if (filename) {
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  return dataUrl;
}

if (typeof window !== "undefined") {
  window.Xionex = window.Xionex || {};
  window.Xionex.qr = { encodeQrMatrix, renderQrSvg, exportQrPng };
}
