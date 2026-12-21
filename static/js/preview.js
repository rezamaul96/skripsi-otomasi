// Live A4 Print Preview Renderer with Real DOM-Measured Auto-Pagination (Standar UPI 2024)
// Fixes:
// - Measurer uses exact `.a4-sheet` CSS rules (pixel-identical line breaks!)
// - Widow/orphan control: never leaves a single dangling word or 1-line orphan at page bottom
// - Split paragraphs justify their last line cleanly (`para-split-end`) just like Microsoft Word
// - List items paginate individually & align flush-left with clean hanging indent (0.75 cm)
// - Auto-Italic Bahasa Asing supports both expanded built-in terms and user customForeignTerms

import { DOCUMENT_MODES } from './presets.js';
import { computeDocumentIndex, getSectionNumber } from './numbering.js';
import { formatApaUpiHtml, formatInTextCitation, sortReferencesApa, toUpiTitleCase } from './citation.js';
import { autoItalicizeForeign } from './foreignTerms.js';
import { plainMathToLatex } from './mathHelper.js';

function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Synchronously parse PNG/JPEG pixel dimensions from a base64 data URL
 * so the offscreen A4 paginator knows exact image height immediately (never 0px!).
 */
function getDataUrlDimensionsSync(dataUrl) {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  try {
    const b64 = dataUrl.split(',')[1];
    if (!b64) return null;
    // Decode only the first ~4KB (enough for PNG header and most JPEG SOF markers)
    const sample = atob(b64.slice(0, 6000));
    const bytes = new Uint8Array(sample.length);
    for (let i = 0; i < sample.length; i++) bytes[i] = sample.charCodeAt(i);

    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4E && bytes[3] === 0x47) {
      const w = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
      const h = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];
      if (w > 0 && h > 0) return { w, h };
    }
    // JPEG signature: FF D8
    if (bytes.length >= 4 && bytes[0] === 0xFF && bytes[1] === 0xD8) {
      let i = 2;
      while (i < bytes.length - 9) {
        if (bytes[i] !== 0xFF) { i++; continue; }
        const marker = bytes[i + 1];
        if (marker === 0xC0 || marker === 0xC1 || marker === 0xC2 || marker === 0xC3) {
          const h = (bytes[i + 5] << 8) | bytes[i + 6];
          const w = (bytes[i + 7] << 8) | bytes[i + 8];
          if (w > 0 && h > 0) return { w, h };
        }
        const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
        if (segLen < 2) break;
        i += 2 + segLen;
      }
    }
  } catch (_) {}
  return null;
}

function toRomanLower(num) {
  const map = [
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let n = num;
  let out = '';
  for (const [val, sym] of map) {
    while (n >= val) {
      out += sym;
      n -= val;
    }
  }
  return out || 'i';
}

function renderRichHtml(text, xrefMap, refMap, citedSeen, autoItalic = true, customForeign = []) {
  if (!text) return '';
  // Protect math tokens ($$...$$ and $...$) before auto-italic and markdown parsing
  const mathTokens = [];
  let safeText = text.replace(/\$\$([^$]+)\$\$|\$([^$\n]+)\$/g, (_, blkMath, inlMath) => {
    const idx = mathTokens.length;
    mathTokens.push({ raw: (blkMath ?? inlMath).trim(), displayMode: Boolean(blkMath) });
    return `@@MATH${idx}@@`;
  });

  let processed = autoItalic ? autoItalicizeForeign(safeText, customForeign) : safeText;
  processed = processed.replace(/\[@xref:([^\]]+)\]/g, (_, id) => xrefMap[id] || '[Rujukan]');

  // Merge adjacent parenthetical citations: [@ref:a|parenthetical] [@ref:b|parenthetical] -> (A, 2022; B, 2024) sorted A-Z (UPI hlm. 37)
  processed = processed.replace(
    /(?:\[@ref:[^\]|]+(?:\|parenthetical(?:\|[^\]]*)?)?\])(?:\s*;?\s*\[@ref:[^\]|]+(?:\|parenthetical(?:\|[^\]]*)?)?\])+/g,
    (group) => {
      const innerParts = [];
      const tokRe = /\[@ref:([^\]]+)\]/g;
      let m;
      while ((m = tokRe.exec(group)) !== null) {
        const [rid, style = 'parenthetical', page = ''] = m[1].split('|');
        const isSub = citedSeen.has(rid);
        citedSeen.add(rid);
        const full = formatInTextCitation(refMap[rid], { style, page, isSubsequent: isSub });
        innerParts.push(full.replace(/^\(|\)$/g, ''));
      }
      innerParts.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'id'));
      return `(${innerParts.join('; ')})`;
    }
  );

  // Remaining single citations (parenthetical or narrative)
  processed = processed.replace(/\[@ref:([^\]]+)\]/g, (_, spec) => {
    const [rid, style = 'parenthetical', page = ''] = spec.split('|');
    const isSub = citedSeen.has(rid);
    citedSeen.add(rid);
    return formatInTextCitation(refMap[rid], { style, page, isSubsequent: isSub });
  });

  let html = esc(processed);
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  if (mathTokens.length) {
    html = html.replace(/@@MATH(\d+)@@/g, (_, idxStr) => {
      const mt = mathTokens[Number(idxStr)];
      if (!mt) return '';
      const latex = plainMathToLatex(mt.raw);
      let rendered = `<em>${esc(mt.raw)}</em>`;
      if (window.katex && latex) {
        try {
          rendered = window.katex.renderToString(latex, { throwOnError: false, displayMode: mt.displayMode });
        } catch (_) {}
      }
      return mt.displayMode ? `<span style="display:block;text-align:center;margin:6pt 0">${rendered}</span>` : rendered;
    });
  }
  return html;
}

function buildBlockElements(blocks, chapNum, counters, xrefMap, refMap, citedSeen, bodyLine, autoItalic, customForeign, printableWidthMm = 140) {
  const els = [];
  for (const blk of blocks || []) {
    if (blk.type === 'paragraph') {
      const txt = (blk.text || '').trim();
      if (!txt) continue;
      for (const p of txt.split(/\n{2,}/)) {
        if (!p.trim()) continue;
        els.push({
          kind: 'para',
          rawHtml: renderRichHtml(p.trim(), xrefMap, refMap, citedSeen, autoItalic, customForeign),
          lineHeight: bodyLine,
          cls: 'body-para',
        });
      }
    } else if (blk.type === 'blockquote') {
      const txt = (blk.text || '').trim();
      if (!txt) continue;
      const wc = txt.split(/\s+/).filter(Boolean).length;
      if (wc >= 40) {
        els.push({
          kind: 'para',
          rawHtml: renderRichHtml(txt, xrefMap, refMap, citedSeen, false, []),
          lineHeight: 1.0,
          cls: 'long-quote',
        });
      } else {
        const q = `"${txt.replace(/^"|"$/g, '')}"`;
        els.push({
          kind: 'para',
          rawHtml: renderRichHtml(q, xrefMap, refMap, citedSeen, false, []),
          lineHeight: bodyLine,
          cls: 'body-para',
        });
      }
    } else if (blk.type === 'list') {
      // Emit each list item individually (plus optional explanation paragraphs beneath each number)
      // aligned flush-left (0cm) with hanging indent (0.75cm) matching standard UPI thesis format!
      const listStyle = blk.listStyle || 'ordered';
      const startNum = Math.max(1, Number(blk.listStart) || 1);
      let itemNo = 0;
      for (const rawItem of blk.listItems || []) {
        const textVal = (typeof rawItem === 'string' ? rawItem : rawItem?.text || '').trim();
        const detailVal = (typeof rawItem === 'string' ? '' : rawItem?.detail || '').trim();
        if (!textVal && !detailVal) continue;
        itemNo += 1;
        const idxNum = startNum + itemNo - 1;
        const marker =
          listStyle === 'unordered'
            ? '•'
            : listStyle === 'alpha'
            ? `${String.fromCharCode(97 + ((idxNum - 1) % 26))}.`
            : `${idxNum}.`;
        const itemHtml = renderRichHtml(textVal, xrefMap, refMap, citedSeen, autoItalic, customForeign);
        els.push({
          kind: 'html',
          html: `<div class="list-row" style="line-height:${bodyLine}"><div class="list-marker">${marker}</div><div class="list-body">${itemHtml}</div></div>`,
        });
        if (detailVal) {
          for (const dPara of detailVal.split(/\n+/)) {
            if (!dPara.trim()) continue;
            els.push({
              kind: 'para',
              rawHtml: renderRichHtml(dPara.trim(), xrefMap, refMap, citedSeen, autoItalic, customForeign),
              lineHeight: bodyLine,
              cls: 'list-detail-para',
            });
          }
        }
      }
    } else if (blk.type === 'table') {
      counters.tbl += 1;
      const td = blk.tableData || {};
      const cap = (td.caption || 'Tanpa Judul').trim().replace(/\.$/, '');
      const ths = (td.headers || []).map((h) => `<th>${esc(h)}</th>`).join('');
      const trs = (td.rows || [])
        .map((r) => `<tr>${r.map((c) => `<td>${renderRichHtml(c, xrefMap, refMap, citedSeen, autoItalic, customForeign)}</td>`).join('')}</tr>`)
        .join('');
      els.push({
        kind: 'html',
        html: `<div style="margin:10pt 0">
          <div style="text-align:center;font-weight:700;font-size:11pt;margin-bottom:4pt">Tabel ${chapNum}.${counters.tbl} ${esc(cap)}</div>
          <table class="academic-table">
            ${ths ? `<thead><tr>${ths}</tr></thead>` : ''}
            <tbody>${trs}</tbody>
          </table>
        </div>`,
      });
      if ((td.note || '').trim()) {
        for (const nPara of td.note.trim().split(/\n+/)) {
          if (!nPara.trim()) continue;
          els.push({
            kind: 'para',
            rawHtml: renderRichHtml(nPara.trim(), xrefMap, refMap, citedSeen, autoItalic, customForeign),
            lineHeight: bodyLine,
            cls: 'body-para',
          });
        }
      }
    } else if (blk.type === 'figure') {
      counters.fig += 1;
      const fd = blk.figureData || {};
      const cap = (fd.caption || 'Tanpa Keterangan').trim().replace(/\.$/, '');
      const pct = Math.max(20, Math.min(100, Number(fd.widthPercent) || 80));
      let imgTag = `<div style="border:1px dashed #94a3b8;padding:18pt;color:#64748b;font-size:10pt">[Belum ada gambar diunggah]</div>`;
      if (fd.imageDataUrl) {
        let targetW = +(printableWidthMm * (pct / 100)).toFixed(1);
        const dims = getDataUrlDimensionsSync(fd.imageDataUrl);
        let sizeStyle = `width:${targetW}mm;max-height:135mm;object-fit:contain;margin:0 auto;display:block`;
        if (dims) {
          let targetH = targetW * (dims.h / dims.w);
          if (targetH > 135) {
            targetH = 135;
            targetW = targetH * (dims.w / dims.h);
          }
          sizeStyle = `width:${targetW.toFixed(1)}mm;height:${targetH.toFixed(1)}mm;object-fit:contain;margin:0 auto;display:block`;
        }
        imgTag = `<img src="${fd.imageDataUrl}" alt="${esc(cap)}" style="${sizeStyle}" />`;
      }
      els.push({
        kind: 'html',
        html: `<div style="text-align:center;margin:10pt 0">
          ${imgTag}
          <div style="font-size:11pt;margin-top:4pt">Gambar ${chapNum}.${counters.fig} ${esc(cap)}</div>
          ${fd.source ? `<div style="font-size:10pt;font-style:italic;color:#334155">Sumber: ${esc(fd.source)}</div>` : ''}
        </div>`,
      });
    } else if (blk.type === 'equation') {
      const latex = plainMathToLatex(blk.equationLatex || '');
      if (latex) {
        let eqHtml = `<em>${esc(latex)}</em>`;
        if (window.katex) {
          try {
            eqHtml = window.katex.renderToString(latex, { throwOnError: false, displayMode: true });
          } catch (_) {}
        }
        els.push({ kind: 'html', html: `<div style="text-align:center;margin:10pt 0">${eqHtml}</div>` });
      }
    }
  }
  return els;
}

/**
 * Paginates atomic elements into fixed-height 297mm A4 sheets.
 * Uses class="a4-sheet" on the offscreen measurer so CSS (text-indent, justify, margins) matches 1:1.
 */
function paginateElements(elements, fmt) {
  const m = fmt.marginsCm || { top: 4, bottom: 3, left: 4, right: 3 };
  const printableWidthMm = Math.max(80, 210 - m.left * 10 - m.right * 10);
  const printableHeightMm = Math.max(120, 297 - m.top * 10 - m.bottom * 10);

  // Use exact .a4-sheet class so every descendant CSS selector matches identically!
  const measurer = document.createElement('div');
  measurer.className = 'a4-sheet';
  measurer.style.cssText = `
    position: fixed; left: -99999px; top: 0; visibility: hidden; pointer-events: none;
    width: ${printableWidthMm}mm; height: auto; min-height: 0; overflow: visible;
    padding: 0; margin: 0; box-shadow: none; transform: none;
    font-family: '${fmt.fontFamily || 'Times New Roman'}', Times, serif;
    font-size: ${fmt.bodyFontSizePt || 12}pt;
    line-height: ${fmt.bodyLineSpacing || 1.5};
  `;
  document.body.appendChild(measurer);

  const ruler = document.createElement('div');
  ruler.style.height = `${printableHeightMm}mm`;
  document.body.appendChild(ruler);
  const maxPagePx = ruler.getBoundingClientRect().height - 4;
  ruler.remove();

  // Measure single line height for widow/orphan detection
  measurer.innerHTML = `<p class="body-para" style="line-height:${fmt.bodyLineSpacing || 1.5}">Ag</p>`;
  const oneLinePx = measurer.scrollHeight;

  const pages = [];
  let curHtmlParts = [];

  const measureHeight = (html) => {
    measurer.innerHTML = html;
    return measurer.scrollHeight;
  };

  const fits = (html) => measureHeight(html) <= maxPagePx;

  const flushPage = () => {
    if (curHtmlParts.length) {
      pages.push(curHtmlParts.join(''));
      curHtmlParts = [];
    }
  };

  const makeParaHtml = (cls, lh, inner, isSplitEnd = false) =>
    `<p class="${cls}${isSplitEnd ? ' para-split-end' : ''}" style="line-height:${lh}">${inner}</p>`;

  const addParagraphWithSplit = (item) => {
    const fullHtml = makeParaHtml(item.cls, item.lineHeight, item.rawHtml, false);
    if (fits(curHtmlParts.join('') + fullHtml)) {
      curHtmlParts.push(fullHtml);
      return;
    }

    const tokens = item.rawHtml.match(/(<[^>]+>|[^\s<]+|\s+)/g) || [item.rawHtml];
    let remaining = tokens;
    let isContinuation = false;

    while (remaining.length > 0) {
      const cls = isContinuation && item.cls === 'body-para' ? 'body-para-cont' : item.cls;
      const baseHtml = curHtmlParts.join('');
      const remStr = remaining.join('').trim();
      if (!remStr) break;

      if (fits(baseHtml + makeParaHtml(cls, item.lineHeight, remStr, false))) {
        curHtmlParts.push(makeParaHtml(cls, item.lineHeight, remStr, false));
        break;
      }

      // Binary search max tokens that fit on current page
      let lo = 1;
      let hi = remaining.length;
      let best = 0;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const sliceStr = remaining.slice(0, mid).join('');
        if (fits(baseHtml + makeParaHtml(cls, item.lineHeight, sliceStr, false))) {
          best = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }

      // Back off any partial final line!
      // Look at height at `best`: if trimming trailing words keeps the same height, that means
      // the last line wasn't full (e.g. just "Selain"). Only keep complete lines by stepping back
      // until height drops by 1 line (or if we already filled the line right before wrapping).
      if (best > 0 && best < remaining.length) {
        // Check if adding the very next non-space token increases height:
        // If yes, `best` is at a natural line break!
        // Also check how many words are on that last line so we never leave a 1-3 word dangling line
        const hAtBest = measureHeight(baseHtml + makeParaHtml(cls, item.lineHeight, remaining.slice(0, best).join(''), false));
        let lineStartIdx = best;
        while (lineStartIdx > 0) {
          const prevH = measureHeight(baseHtml + makeParaHtml(cls, item.lineHeight, remaining.slice(0, lineStartIdx - 1).join(''), false));
          if (prevH < hAtBest - 2) break;
          lineStartIdx -= 1;
        }
        const wordsOnLastLine = remaining
          .slice(lineStartIdx, best)
          .filter((t) => !/^\s+$/.test(t) && !/^<[^>]+>$/.test(t)).length;

        // If the last line has fewer than 4 words, push that whole incomplete line to the next page!
        if (wordsOnLastLine < 4 && lineStartIdx > 0) {
          best = lineStartIdx;
          while (best > 0 && /^\s+$/.test(remaining[best - 1])) best -= 1;
        }

        // Orphan control: if this is the start of a paragraph on a non-empty page and fewer than 2 lines fit,
        // move the entire paragraph to the next page!
        const baseH = curHtmlParts.length ? measureHeight(baseHtml) : 0;
        const addedH = measureHeight(baseHtml + makeParaHtml(cls, item.lineHeight, remaining.slice(0, best).join(''), false)) - baseH;
        if (curHtmlParts.length > 0 && addedH < oneLinePx * 1.8) {
          flushPage();
          continue;
        }
      }

      if (best <= 0) {
        if (curHtmlParts.length > 0) {
          flushPage();
          continue;
        }
        curHtmlParts.push(makeParaHtml(cls, item.lineHeight, remStr, false));
        break;
      }

      const chunk = remaining.slice(0, best).join('');
      const openEm = (chunk.match(/<em>/g) || []).length - (chunk.match(/<\/em>/g) || []).length;
      const openStrong = (chunk.match(/<strong>/g) || []).length - (chunk.match(/<\/strong>/g) || []).length;
      let chunkClosed = chunk;
      let nextPrefix = '';
      if (openEm > 0) { chunkClosed += '</em>'; nextPrefix += '<em>'; }
      if (openStrong > 0) { chunkClosed += '</strong>'; nextPrefix += '<strong>'; }

      curHtmlParts.push(makeParaHtml(cls, item.lineHeight, chunkClosed.trimEnd(), true));
      flushPage();
      remaining = remaining.slice(best);
      while (remaining.length && /^\s+$/.test(remaining[0])) remaining.shift();
      if (nextPrefix && remaining.length) remaining.unshift(nextPrefix);
      isContinuation = true;
    }
  };

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (el.kind === 'para') {
      addParagraphWithSplit(el);
    } else if (el.keepWithNext && i + 1 < elements.length) {
      // Keep headings with the start of the following element so a heading is never stranded at bottom of page
      const nextPreview = elements[i + 1].kind === 'para'
        ? makeParaHtml(elements[i + 1].cls, elements[i + 1].lineHeight, elements[i + 1].rawHtml.slice(0, 120), false)
        : elements[i + 1].html;
      if (curHtmlParts.length > 0 && !fits(curHtmlParts.join('') + el.html + nextPreview)) {
        flushPage();
      }
      curHtmlParts.push(el.html);
    } else {
      const candidate = curHtmlParts.join('') + el.html;
      if (fits(candidate) || curHtmlParts.length === 0) {
        curHtmlParts.push(el.html);
      } else {
        flushPage();
        curHtmlParts.push(el.html);
      }
    }
  }
  flushPage();

  measurer.remove();
  return pages.length ? pages : [''];
}

export function renderA4PreviewHtml(project, zoom = 0.62) {
  const fmt = project.format || {};
  const m = fmt.marginsCm || { top: 4, bottom: 3, left: 4, right: 3 };
  const meta = project.metadata || {};
  const fm = project.frontMatter || {};
  const modeInfo = DOCUMENT_MODES[project.mode] || DOCUMENT_MODES.skripsi;
  const docIndex = computeDocumentIndex(project);
  const refMap = Object.fromEntries((project.references || []).map((r) => [r.id, r]));
  const citedSeen = new Set();
  const bodyLine = fmt.bodyLineSpacing || 1.5;
  const autoItalic = fmt.autoItalicForeign !== false;
  const customForeign = fmt.customForeignTerms || [];

  const sheetStyle = `padding:${m.top}cm ${m.right}cm ${m.bottom}cm ${m.left}cm;font-family:'${esc(fmt.fontFamily || 'Times New Roman')}',Times,serif;font-size:${fmt.bodyFontSizePt || 12}pt;line-height:${bodyLine};`;
  const printableWidthMm = Math.max(80, 210 - m.left * 10 - m.right * 10);

  const sheets = [];
  const pushSheet = (innerHtml, pageNum = '', pageNumPos = 'bottom', anchorId = '') => {
    const numEl =
      pageNum && pageNumPos === 'bottom'
        ? `<div class="a4-page-num-bottom">${pageNum}</div>`
        : pageNum && pageNumPos === 'top-right'
        ? `<div class="a4-page-num-top-right">${pageNum}</div>`
        : '';
    sheets.push(`<div ${anchorId ? `id="prev-${anchorId}"` : ''} class="a4-sheet" style="${sheetStyle}"><div style="height:100%;overflow:hidden">${innerHtml}</div>${numEl}</div>`);
  };

  // 1. COVER (No Page Number) — Judul Title Case UPI + Auto-Italic Istilah Asing
  const formattedTitleHtml = renderRichHtml(toUpiTitleCase(meta.title || ''), docIndex.xrefMap, refMap, citedSeen, autoItalic, customForeign);
  const logoSrc = meta.logoDataUrl || '/assets/logo-upi.png';
  const degreeLine = modeInfo.degreePrefix ? `${modeInfo.degreePrefix} ${meta.degreeLabel || ''}` : '';
  pushSheet(
    `<div style="display:flex;flex-direction:column;justify-content:space-between;height:100%;text-align:center">
      <div>
        <div style="font-size:${fmt.chapterTitleSizePt || 14}pt;font-weight:700;line-height:1.4">${formattedTitleHtml}</div>
        <div style="margin:28pt auto 24pt auto">
          <img src="${logoSrc}" alt="Logo UPI" style="width:3.8cm;height:auto;margin:0 auto;display:block" />
        </div>
        <div style="font-size:${fmt.chapterTitleSizePt || 14}pt;font-weight:700;margin-bottom:8pt">${esc(modeInfo.coverType)}</div>
        ${degreeLine ? `<div style="font-size:12pt;line-height:1.25;max-width:13cm;margin:0 auto">${esc(degreeLine)}</div>` : ''}
      </div>
      <div style="margin:24pt 0">
        <div>Oleh:</div>
        <div style="font-weight:700">${esc(meta.authorName)}</div>
        <div>${esc(meta.nim)}</div>
      </div>
      <div style="font-weight:700;line-height:1.35;text-transform:uppercase">
        <div>PROGRAM STUDI ${esc(meta.studyProgram)}</div>
        <div>${esc(meta.facultyOrCampus)}</div>
        <div>${esc(meta.university)}</div>
        <div>${esc(meta.year)}</div>
      </div>
    </div>`,
    '',
    'none',
    'identity'
  );

  let romanPage = 1;

  // 2. LEMBAR PENGESAHAN
  const advisorsHtml = (meta.advisors || [])
    .map(
      (a) => `
      <div style="margin:14pt 0">
        <div>${esc(a.role)}</div>
        <div style="height:32pt"></div>
        <div style="font-weight:700">${esc(a.name)}</div>
        <div>NIP. ${esc(a.nip || '-')}</div>
      </div>`
    )
    .join('');

  pushSheet(
    `<div style="text-align:center;line-height:1.3">
      <div class="heading-1">LEMBAR PENGESAHAN</div>
      <div style="font-weight:700;text-transform:uppercase">${esc(meta.authorName)}</div>
      <div style="font-weight:700;margin:6pt 0 14pt 0">${formattedTitleHtml}</div>
      <div style="margin-bottom:10pt">${project.mode === 'disertasi' ? 'disetujui dan disahkan oleh panitia disertasi:' : 'disetujui dan disahkan oleh pembimbing:'}</div>
      ${advisorsHtml}
      <div style="margin-top:16pt">
        <div>Mengetahui,</div>
        <div>Ketua Program Studi ${esc(meta.studyProgram)}</div>
        <div style="height:32pt"></div>
        <div style="font-weight:700">${esc(meta.headOfProgram?.name || '')}</div>
        <div>NIP. ${esc(meta.headOfProgram?.nip || '-')}</div>
      </div>
    </div>`,
    toRomanLower(romanPage++),
    'bottom'
  );

  // 3. PERNYATAAN BEBAS PLAGIARISME
  if (project.mode !== 'proposal') {
    pushSheet(
      `<div>
        <div class="heading-1">PERNYATAAN BEBAS PLAGIARISME</div>
        <p style="margin-bottom:8pt">Saya yang bertanda tangan di bawah ini:</p>
        <table style="width:100%;margin-bottom:14pt;line-height:1.35">
          <tr><td style="width:110pt">Nama</td><td style="width:12pt">:</td><td>${esc(meta.authorName)}</td></tr>
          <tr><td>NIM</td><td>:</td><td>${esc(meta.nim)}</td></tr>
          <tr><td>Program Studi</td><td>:</td><td>${esc(meta.studyProgram)}</td></tr>
          <tr><td style="vertical-align:top">Judul Karya</td><td style="vertical-align:top">:</td><td>${formattedTitleHtml}</td></tr>
        </table>
        <p class="body-para">Dengan ini menyatakan bahwa karya tulis ini merupakan hasil kerja saya sendiri. Saya menjamin bahwa seluruh isi karya ini, baik sebagian maupun keseluruhan, bukan merupakan plagiarisme dari karya orang lain, kecuali pada bagian yang telah dinyatakan dan disebutkan sumbernya dengan jelas.</p>
        <p class="body-para">Jika di kemudian hari ditemukan pelanggaran terhadap etika akademik atau unsur plagiarisme, saya bersedia menerima sanksi sesuai peraturan yang berlaku di ${esc(meta.university || 'Universitas Pendidikan Indonesia')}.</p>
        <div style="margin-top:32pt;text-align:right">
          <div>${esc(meta.city || 'Bandung')}, ${esc(meta.dateText || '')}</div>
          <div style="height:40pt"></div>
          <div style="font-weight:700">(${esc(meta.authorName)})</div>
        </div>
      </div>`,
      toRomanLower(romanPage++),
      'bottom'
    );
  }

  // 4. KATA PENGANTAR
  if (project.mode !== 'proposal' && (fm.kataPengantar || '').trim()) {
    const kpEls = [
      { kind: 'html', html: `<div class="heading-1">KATA PENGANTAR</div>` },
      ...fm.kataPengantar
        .trim()
        .split(/\n{2,}/)
        .filter((x) => x.trim())
        .map((p) => ({ kind: 'para', rawHtml: renderRichHtml(p.trim(), docIndex.xrefMap, refMap, citedSeen, autoItalic, customForeign), lineHeight: bodyLine, cls: 'body-para' })),
      {
        kind: 'html',
        html: `<div style="margin-top:24pt;text-align:right"><div>${esc(meta.city || 'Bandung')}, ${esc(meta.dateText || '')}</div><div style="height:36pt"></div><div>Penulis,</div></div>`,
      },
    ];
    paginateElements(kpEls, fmt).forEach((pageHtml, idx) => {
      pushSheet(pageHtml, toRomanLower(romanPage++), 'bottom', idx === 0 ? 'preface' : '');
    });
  }

  // 5. ABSTRAK ID & EN
  if (project.mode !== 'proposal') {
    if ((fm.abstrakId || '').trim()) {
      pushSheet(
        `<div>
          <div class="heading-1">ABSTRAK</div>
          <div style="text-align:center;font-weight:700;line-height:1.15;margin-bottom:6pt">${formattedTitleHtml}</div>
          <div style="text-align:center;line-height:1.15;margin-bottom:14pt">Oleh: ${esc(meta.authorName)} (${esc(meta.nim)})</div>
          <p style="text-align:justify;line-height:1.0;margin-bottom:10pt">${renderRichHtml(fm.abstrakId.trim(), docIndex.xrefMap, refMap, citedSeen, autoItalic, customForeign)}</p>
          ${(fm.keywordsId || []).length ? `<p style="line-height:1.0"><strong>Kata Kunci:</strong> ${esc(fm.keywordsId.join(', '))}</p>` : ''}
        </div>`,
        toRomanLower(romanPage++),
        'bottom',
        'abstract'
      );
    }
    if ((fm.abstrakEn || '').trim()) {
      pushSheet(
        `<div style="font-style:italic">
          <div class="heading-1">ABSTRACT</div>
          <p style="text-align:justify;line-height:1.0;margin-bottom:10pt">${esc(fm.abstrakEn.trim())}</p>
          ${(fm.keywordsEn || []).length ? `<p style="line-height:1.0"><strong>Keywords:</strong> ${esc(fm.keywordsEn.join(', '))}</p>` : ''}
        </div>`,
        toRomanLower(romanPage++),
        'bottom'
      );
    }
  }

  // 6. CHAPTERS
  let bodyPage = 1;
  const chapStartPage = {};
  const chapterSheets = [];
  const subStyle = fmt.subHeadingStyle || 'numeric';

  (project.chapters || []).forEach((chap, cIdx) => {
    const chapNum = cIdx + 1;
    const counters = { tbl: 0, fig: 0 };
    const els = [
      { kind: 'html', html: `<div class="heading-1">BAB ${esc(chap.romanNumber)}<br/>${esc(chap.title.toUpperCase())}</div>`, keepWithNext: true },
      ...buildBlockElements(chap.introBlocks, chapNum, counters, docIndex.xrefMap, refMap, citedSeen, bodyLine, autoItalic, customForeign, printableWidthMm),
    ];

    const walkSec = (secs, parentIdx = []) => {
      (secs || []).forEach((sec, sIdx) => {
        const cur = [...parentIdx, sIdx];
        const numStr = getSectionNumber(cIdx, cur, subStyle);
        const lvl = Math.min(4, cur.length + 1);
        els.push({ kind: 'html', html: `<div class="heading-${lvl}">${esc(numStr)} ${esc(sec.title.replace(/\.$/, ''))}</div>`, keepWithNext: true });
        els.push(...buildBlockElements(sec.blocks, chapNum, counters, docIndex.xrefMap, refMap, citedSeen, bodyLine, autoItalic, customForeign, printableWidthMm));
        if (sec.children?.length) walkSec(sec.children, cur);
      });
    };
    walkSec(chap.sections);

    chapStartPage[chap.id] = bodyPage;
    const pages = paginateElements(els, fmt);
    pages.forEach((pageHtml, pIdx) => {
      chapterSheets.push({
        html: pageHtml,
        pageNum: String(bodyPage++),
        pos: pIdx === 0 ? 'bottom' : 'top-right',
        anchor: pIdx === 0 ? chap.id : '',
      });
    });
  });

  // 7. DAFTAR PUSTAKA
  const sortedRefs = sortReferencesApa(project.references || []);
  const bibStartPage = bodyPage;
  const bibEls = [{ kind: 'html', html: `<div class="heading-1">DAFTAR PUSTAKA</div>`, keepWithNext: true }];
  if (sortedRefs.length) {
    sortedRefs.forEach((r) => {
      bibEls.push({ kind: 'html', html: `<p class="bib-entry">${formatApaUpiHtml(r)}</p>` });
    });
  } else {
    bibEls.push({ kind: 'html', html: `<p style="color:#64748b;font-style:italic;text-align:center">Belum ada referensi ditambahkan.</p>` });
  }
  const bibSheets = paginateElements(bibEls, fmt).map((pageHtml, pIdx) => ({
    html: pageHtml,
    pageNum: String(bodyPage++),
    pos: pIdx === 0 ? 'bottom' : 'top-right',
    anchor: pIdx === 0 ? 'references' : '',
  }));

  // 8. LAMPIRAN
  const appStartPage = bodyPage;
  const appSheets = [];
  if ((project.appendices || []).length) {
    const appEls = [{ kind: 'html', html: `<div class="heading-1">LAMPIRAN</div>`, keepWithNext: true }];
    project.appendices.forEach((app, idx) => {
      appEls.push({ kind: 'html', html: `<div class="heading-2">Lampiran ${idx + 1}: ${esc(app.title)}</div>`, keepWithNext: true });
      appEls.push(...buildBlockElements(app.blocks, idx + 1, { tbl: 0, fig: 0 }, docIndex.xrefMap, refMap, citedSeen, bodyLine, autoItalic, customForeign, printableWidthMm));
    });
    paginateElements(appEls, fmt).forEach((pageHtml, pIdx) => {
      appSheets.push({
        html: pageHtml,
        pageNum: String(bodyPage++),
        pos: pIdx === 0 ? 'bottom' : 'top-right',
        anchor: pIdx === 0 ? 'appendices' : '',
      });
    });
  }

  // DAFTAR ISI
  const tocLines = [];
  (project.chapters || []).forEach((chap, cIdx) => {
    tocLines.push(`<div style="font-weight:700;margin-top:6pt;display:flex;justify-content:space-between"><span>BAB ${esc(chap.romanNumber)} ${esc(chap.title.toUpperCase())}</span><span>${chapStartPage[chap.id] || ''}</span></div>`);
    const walkToc = (secs, parentIdx = []) => {
      (secs || []).forEach((s, sIdx) => {
        const cur = [...parentIdx, sIdx];
        const num = getSectionNumber(cIdx, cur, subStyle);
        const pad = cur.length * 14;
        tocLines.push(`<div style="padding-left:${pad}pt;display:flex;justify-content:space-between"><span>${esc(num)} ${esc(s.title)}</span><span>${chapStartPage[chap.id] || ''}</span></div>`);
        if (s.children?.length) walkToc(s.children, cur);
      });
    };
    walkToc(chap.sections);
  });
  tocLines.push(`<div style="font-weight:700;margin-top:6pt;display:flex;justify-content:space-between"><span>DAFTAR PUSTAKA</span><span>${bibStartPage}</span></div>`);
  if ((project.appendices || []).length) {
    tocLines.push(`<div style="font-weight:700;margin-top:4pt;display:flex;justify-content:space-between"><span>LAMPIRAN</span><span>${appStartPage}</span></div>`);
  }

  pushSheet(
    `<div>
      <div class="heading-1">DAFTAR ISI</div>
      <div style="line-height:1.3;font-size:11.5pt">${tocLines.join('')}</div>
      <div style="margin-top:16pt;font-size:9.5pt;color:#64748b;font-style:italic">* Saat dibuka di Microsoft Word, klik Yes (Update Fields) agar seluruh nomor halaman terisi 100% akurat otomatis.</div>
    </div>`,
    toRomanLower(romanPage++),
    'bottom'
  );

  for (const s of [...chapterSheets, ...bibSheets, ...appSheets]) {
    pushSheet(s.html, s.pageNum, s.pos, s.anchor);
  }

  return `<div style="transform:scale(${zoom});transform-origin:top center;width:210mm;margin:0 auto">${sheets.join('')}</div>`;
}
