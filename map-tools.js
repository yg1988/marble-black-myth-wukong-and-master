#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

// 配置：源目录与输出目录
const SRC_DIR = path.resolve(__dirname, 'maps');
const OUT_DIR = path.resolve(__dirname, 'maps_fixed');

// 字符类别判定
function isWall(ch) {
  return ch === 'w';
}
function isMarker(ch) {
  return /^[A-Z0-9]$/.test(ch);
}
function isTerrainNonWall(ch) {
  // 约定：小写字母和 '.' 属于地形；墙 w 特例；大写/数字为标记
  return !isWall(ch) && !isMarker(ch);
}

// 读取地图文本为二维字符矩阵（忽略空行，保留以#开头的注释行原样输出）
function parseMapFile(txt) {
  const rawLines = txt.replace(/\r\n/g, '\n').split('\n');
  const commentLines = rawLines.filter(l => /^#/.test(l));
  const lines = rawLines.filter(l => l && !/^#/.test(l));

  if (lines.length === 0) {
    return { grid: [], rows: 0, cols: 0, comments: commentLines };
  }

  const maxCols = Math.max(...lines.map(l => l.length));
  const grid = lines.map(l => {
    if (l.length < maxCols) l = l + '.'.repeat(maxCols - l.length);
    return l.split('');
  });

  return { grid, rows: grid.length, cols: grid[0].length, comments: commentLines };
}

// 校验“2×2 地形规则”
// validateTwoByTwo：包含墙的 2×2 小块直接豁免；非墙则必须 2×2 同字符
function validateTwoByTwo(level) {
  const { grid, rows, cols } = level;
  const errors = [];
  if (!grid || !rows || !cols) {
    errors.push('invalid level structure');
    return { ok: false, errors };
  }

  if (rows % 2 !== 0 || cols % 2 !== 0) {
    errors.push(`rows/cols must be even, got rows=${rows}, cols=${cols}`);
  }

  for (let r = 0; r < rows - 1; r += 2) {
    for (let c = 0; c < cols - 1; c += 2) {
      const a = grid[r][c];
      const b = grid[r][c + 1];
      const d = grid[r + 1][c];
      const e = grid[r + 1][c + 1];

      const chars = [a, b, d, e];

      // 标记块：豁免
      if (chars.some(isMarker)) continue;

      // 新增：只要块内包含墙，整个块豁免
      const hasWall = chars.some(isWall);
      if (hasWall) continue;

      // 非墙地形：必须 2×2 同字符
      const hasNonWallTerrain = chars.some(isTerrainNonWall);
      if (hasNonWallTerrain) {
        const uniq = new Set(chars);
        if (uniq.size !== 1 || !isTerrainNonWall(a)) {
          errors.push(`2x2 block(${r},${c}) must be uniform non-wall terrain, got [${a},${b};${d},${e}]`);
        }
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

// 自动修复：将地图整体放大为 2×2；非墙地形复制为 2×2，同字符；墙复制为 2×2；标记只保留左上格，其余填 '.'
// fixMapByDoubling：非墙地形复制成 2×2；墙保持 1×1（仅左上格为 w，其余 3 格为 '.'）；标记仅左上保留
function fixMapByDoubling(level) {
  const { grid, rows, cols, comments } = level;
  const outRows = rows * 2;
  const outCols = cols * 2;
  const outGrid = Array.from({ length: outRows }, () => Array(outCols).fill('.'));

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = grid[r][c];
      const R = r * 2, C = c * 2;

      if (isMarker(ch)) {
        // 标记：仅保留左上，其他三格填 '.'
        outGrid[R][C] = ch;
        outGrid[R][C + 1] = '.';
        outGrid[R + 1][C] = '.';
        outGrid[R + 1][C + 1] = '.';
      } else if (isWall(ch)) {
        // 墙保持 1×1：仅左上一个 w，其余三格填 '.'
        outGrid[R][C] = 'w';
        outGrid[R][C + 1] = '.';
        outGrid[R + 1][C] = '.';
        outGrid[R + 1][C + 1] = '.';
      } else {
        // 非墙地形：复制为 2×2 同字符
        outGrid[R][C] = ch;
        outGrid[R][C + 1] = ch;
        outGrid[R + 1][C] = ch;
        outGrid[R + 1][C + 1] = ch;
      }
    }
  }

  const fixedLines = outGrid.map(row => row.join(''));
  const header = ['# fixed: doubled non-wall tiles to 2x2, markers kept top-left of block'].concat(comments || []);
  return header.concat(fixedLines).join('\r\n');
}

// 扫描目录，批量校验/修复
function processDir(action, srcDir = SRC_DIR, outDir = OUT_DIR) {
  if (!fs.existsSync(srcDir) || !fs.statSync(srcDir).isDirectory()) {
    console.error('[error] srcDir not found:', srcDir);
    process.exit(1);
  }
  if (action === 'fix') {
    if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  }

  const files = fs.readdirSync(srcDir).filter(f => /\.txt$/i.test(f));
  if (files.length === 0) {
    console.warn('[warn] no .txt maps found in', srcDir);
    return;
  }

  let anyError = false;
  for (const f of files) {
    const fp = path.join(srcDir, f);
    const txt = fs.readFileSync(fp, 'utf8');
    const level = parseMapFile(txt);

    if (action === 'validate') {
      const res = validateTwoByTwo(level);
      if (!res.ok) {
        anyError = true;
        console.log(`[invalid] ${f}`);
        res.errors.slice(0, 50).forEach(e => console.log('  -', e));
      } else {
        console.log(`[ok] ${f}`);
      }
    } else if (action === 'fix') {
      const outTxt = fixMapByDoubling(level);
      const outFp = path.join(outDir, f);
      fs.writeFileSync(outFp, outTxt, 'utf8');
      // 生成后再校验一次（确保合规）
      const fixedLevel = parseMapFile(outTxt);
      const res = validateTwoByTwo(fixedLevel);
      console.log(`[fixed] ${f} -> ${outFp} (${res.ok ? 'ok' : 'invalid'})`);
      if (!res.ok) {
        anyError = true;
        res.errors.slice(0, 50).forEach(e => console.log('  -', e));
      }
    } else {
      console.error('[error] unknown action:', action);
      process.exit(1);
    }
  }

  if (action === 'validate') {
    if (anyError) {
      console.log('\nSummary: invalid maps found. Please fix or run: node map-tools.js fix');
    } else {
      console.log('\nSummary: all maps OK.');
    }
  }
}

// CLI
if (require.main === module) {
  const action = (process.argv[2] || '').toLowerCase();
  const srcDir = process.argv[3] ? path.resolve(process.argv[3]) : SRC_DIR;
  const outDir = process.argv[4] ? path.resolve(process.argv[4]) : OUT_DIR;

  if (!['validate', 'fix'].includes(action)) {
    console.log('Usage:');
    console.log('  node map-tools.js validate [srcDir]');
    console.log('  node map-tools.js fix [srcDir] [outDir]');
    process.exit(0);
  }
  processDir(action, srcDir, outDir);
}