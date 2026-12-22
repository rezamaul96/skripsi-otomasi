// Main Application Controller for SkripsiFormat (UPI 2024 Auto-Formatter)

import {
  DOCUMENT_MODES,
  createAiLogbookAppendix,
  createDefaultChapters,
  createDefaultFormatConfig,
  createNewProject,
  generateKataPengantarTemplate,
  uid,
} from './presets.js';
import { plainMathToLatex } from './mathHelper.js';
import {
  deleteProject,
  deleteSnapshot,
  exportAllProjectsJson,
  exportProjectJson,
  getProject,
  listProjects,
  listSnapshots,
  saveProject,
  saveSnapshot,
} from './db.js';
import {
  cloudDeleteProject,
  cloudDeleteSnapshot,
  cloudListProjects,
  cloudListSnapshots,
  cloudSaveProject,
  cloudSaveSnapshot,
  getCurrentUser,
  initCloud,
  isCloudConfigured,
  migrateLocalProjectsToCloud,
  signInWithEmail,
  signOutCloud,
  signUpWithEmail,
} from './cloud.js';
import { computeDocumentIndex, getSectionNumber } from './numbering.js';
import { exportReferencesToRIS, fetchDoiMetadata, formatApaUpiHtml, formatInTextCitation, parseMendeleyFile, sortReferencesApa } from './citation.js';
import { applyFindingToProject, scanProjectForTypos } from './typoEngine.js';
import { runComplianceChecks } from './compliance.js';
import { renderA4PreviewHtml } from './preview.js';
import {
  esc,
  renderAbbreviationsEditor,
  renderAbstractEditor,
  renderAppendicesEditor,
  renderBlocksEditor,
  renderFormatSettingsEditor,
  renderIdentityEditor,
  renderPrefaceEditor,
  renderReferencesEditor,
} from './editors.js';

const state = {
  view: 'dashboard', // 'dashboard' | 'workspace'
  projects: [],
  project: null,
  activeNav: 'identity', // 'identity' | 'preface' | 'abstract' | 'abbreviations' | 'references' | 'appendices' | 'format' | chapterId | sectionId | 'app:id'
  rightTab: 'preview', // 'preview' | 'typo' | 'compliance'
  showRightPanel: true,
  previewZoom: 0.58,
  saveStatus: 'Tersimpan',
  typoFindings: [],
  selectedTypoIds: new Set(),
  draftRef: createEmptyRef(),
  caretMap: {}, // blockId -> { start, end }
  cloudConfigured: false,
  user: null,
  localOnlyDrafts: [],
};

async function loadAllProjects() {
  const localItems = await listProjects();
  if (state.user && isCloudConfigured()) {
    try {
      const cloudItems = await cloudListProjects();
      const cloudIds = new Set(cloudItems.map((p) => p.id));
      state.localOnlyDrafts = localItems.filter((p) => !cloudIds.has(p.id));
      return cloudItems;
    } catch (err) {
      showToast(`Gagal memuat Cloud (${err.message}), menampilkan cache lokal.`, 'warning');
      return localItems;
    }
  }
  state.localOnlyDrafts = [];
  return localItems;
}

async function persistProject(proj) {
  await saveProject(proj);
  if (state.user && isCloudConfigured()) {
    await cloudSaveProject(proj);
  }
}

async function removeProject(id) {
  await deleteProject(id);
  if (state.user && isCloudConfigured()) {
    await cloudDeleteProject(id);
  }
}

async function loadSnapshots(projectId) {
  if (state.user && isCloudConfigured()) {
    return cloudListSnapshots(projectId);
  }
  return listSnapshots(projectId);
}

async function persistSnapshot(proj, label) {
  if (state.user && isCloudConfigured()) {
    return cloudSaveSnapshot(proj, label);
  }
  return saveSnapshot(proj, label);
}

async function removeSnapshot(snapId) {
  if (state.user && isCloudConfigured()) {
    return cloudDeleteSnapshot(snapId);
  }
  return deleteSnapshot(snapId);
}

let saveTimer = null;

function resolveTextTarget(targetKey) {
  const blocks = getActiveBlocksArray() || [];
  if (typeof targetKey === 'string' && targetKey.startsWith('list-detail:')) {
    const [, bid, idxStr] = targetKey.split(':');
    const blk = blocks.find((b) => b.id === bid);
    const idx = Number(idxStr);
    if (!blk || !Array.isArray(blk.listItems) || idx < 0 || idx >= blk.listItems.length) return null;
    if (typeof blk.listItems[idx] === 'string') {
      blk.listItems[idx] = { text: blk.listItems[idx], detail: '', showDetail: true };
    }
    return {
      key: targetKey,
      get: () => blk.listItems[idx].detail || '',
      set: (val) => {
        blk.listItems[idx].detail = val;
        blk.listItems[idx].showDetail = true;
      },
      getEl: () => document.querySelector(`[data-list-item-detail="${bid}:${idx}"]`),
    };
  }
  if (typeof targetKey === 'string' && targetKey.startsWith('tbl-note:')) {
    const bid = targetKey.slice('tbl-note:'.length);
    const blk = blocks.find((b) => b.id === bid);
    if (!blk || !blk.tableData) return null;
    return {
      key: targetKey,
      get: () => blk.tableData.note || '',
      set: (val) => {
        blk.tableData.note = val;
        blk.tableData.showNote = true;
      },
      getEl: () => document.querySelector(`[data-tbl-note="${bid}"]`),
    };
  }
  const blk = blocks.find((b) => b.id === targetKey);
  if (!blk) return null;
  return {
    key: targetKey,
    get: () => blk.text || '',
    set: (val) => {
      blk.text = val;
    },
    getEl: () => document.querySelector(`[data-blk-text="${targetKey}"]`),
  };
}

function insertTokenAtCaret(targetKey, token, { isParentheticalCitation = false } = {}) {
  const target = resolveTextTarget(targetKey);
  if (!target) return;
  const text = target.get();
  const caret = state.caretMap[target.key];
  const start = caret && typeof caret.start === 'number' ? Math.min(caret.start, text.length) : text.length;
  const end = caret && typeof caret.end === 'number' ? Math.min(caret.end, text.length) : start;

  let before = text.slice(0, start);
  let after = text.slice(end);
  let nextText = '';
  let nextPos = 0;

  // Auto-merge if inserting a parenthetical citation right next to an existing "(...)" citation!
  const prevCiteMatch = isParentheticalCitation && before.match(/\(([^()]+?\b(?:\d{4}|t\.t\.)[^()]*)\)\s*$/);
  if (prevCiteMatch) {
    const existingInner = prevCiteMatch[1];
    const newInner = token.replace(/^\(|\)$/g, '');
    const mergedParts = [...existingInner.split(/\s*;\s*/), newInner]
      .map((s) => s.trim())
      .filter(Boolean)
      .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'id'));
    const merged = `(${mergedParts.join('; ')})`;
    const prefixBeforePrev = before.slice(0, prevCiteMatch.index);
    const needSpaceAfter = after.length > 0 && !/^[\s.,;:?!)\]"']/.test(after);
    nextText = prefixBeforePrev + merged + (needSpaceAfter ? ' ' : '') + after;
    nextPos = prefixBeforePrev.length + merged.length;
  } else {
    const needSpaceBefore = before.length > 0 && !/[\s(\["']$/.test(before);
    const needSpaceAfter = after.length > 0 && !/^[\s.,;:?!)\]"']/.test(after);
    const inserted = `${needSpaceBefore ? ' ' : ''}${token}${needSpaceAfter ? ' ' : ''}`;
    nextText = before + inserted + after;
    nextPos = before.length + inserted.length;
  }

  target.set(nextText);
  state.caretMap[target.key] = { start: nextPos, end: nextPos };

  closeModal();

  // Update textarea IN-PLACE without re-rendering the workspace -> ZERO scroll jump!
  const ta = target.getEl();
  if (ta) {
    const taScroll = ta.scrollTop;
    ta.value = nextText;
    ta.scrollTop = taScroll;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(nextPos, nextPos);
  }
  scheduleSave();
}

/**
 * Converts any legacy [@ref:...] or [@xref:...] codes in existing drafts into clean human-readable text.
 */
function humanizeLegacyTokensInProject(project) {
  if (!project) return false;
  const refMap = Object.fromEntries((project.references || []).map((r) => [r.id, r]));
  const docIdx = computeDocumentIndex(project);
  let changed = false;

  const cleanStr = (str) => {
    if (!str || (!str.includes('[@ref:') && !str.includes('[@xref:'))) return str;
    let out = str.replace(/\[@xref:([^\]]+)\]/g, (_, id) => docIdx.xrefMap[id] || '[Rujukan]');
    out = out.replace(
      /(?:\[@ref:[^\]|]+(?:\|parenthetical(?:\|[^\]]*)?)?\])(?:\s*;?\s*\[@ref:[^\]|]+(?:\|parenthetical(?:\|[^\]]*)?)?\])+/g,
      (group) => {
        const parts = [];
        const re = /\[@ref:([^\]]+)\]/g;
        let m;
        while ((m = re.exec(group)) !== null) {
          const [rid, style = 'parenthetical', page = ''] = m[1].split('|');
          parts.push(formatInTextCitation(refMap[rid], { style, page }).replace(/^\(|\)$/g, ''));
        }
        parts.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase(), 'id'));
        return `(${parts.join('; ')})`;
      }
    );
    out = out.replace(/\[@ref:([^\]]+)\]/g, (_, spec) => {
      const [rid, style = 'parenthetical', page = ''] = spec.split('|');
      return formatInTextCitation(refMap[rid], { style, page });
    });
    if (out !== str) changed = true;
    return out;
  };

  const cleanBlocks = (blocks) => {
    for (const b of blocks || []) {
      if (b.text) b.text = cleanStr(b.text);
      if (b.listItems) {
        b.listItems = b.listItems.map((it) =>
          typeof it === 'string'
            ? cleanStr(it)
            : { ...it, text: cleanStr(it?.text || ''), detail: cleanStr(it?.detail || '') }
        );
      }
    }
  };

  for (const chap of project.chapters || []) {
    cleanBlocks(chap.introBlocks);
    const walk = (secs) => {
      for (const s of secs || []) {
        cleanBlocks(s.blocks);
        walk(s.children);
      }
    };
    walk(chap.sections);
  }
  for (const app of project.appendices || []) cleanBlocks(app.blocks);
  return changed;
}

function createEmptyRef() {
  return {
    id: '',
    type: 'book',
    authors: [{ firstName: '', lastName: '', isInstitution: false }],
    year: '',
    title: '',
    sourceName: '',
    volume: '',
    issue: '',
    pages: '',
    edition: '',
    city: '',
    publisher: '',
    doi: '',
    url: '',
    thesisType: 'Skripsi',
  };
}

function showToast(message, type = 'info') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const colors = {
    info: 'bg-slate-900 text-white',
    success: 'bg-emerald-600 text-white',
    warning: 'bg-amber-600 text-white',
    error: 'bg-rose-600 text-white',
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-2.5 rounded-xl shadow-lg text-xs font-semibold transition-all ${colors[type] || colors.info}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

function scheduleSave() {
  if (!state.project) return;
  state.saveStatus = state.user ? 'Menyimpan ke Cloud...' : 'Menyimpan...';
  const badge = document.getElementById('save-status-badge');
  if (badge) badge.textContent = state.saveStatus;

  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await persistProject(state.project);
      state.saveStatus = state.user ? 'Tersimpan di Cloud ✓' : 'Tersimpan lokal';
    } catch (err) {
      state.saveStatus = 'Tersimpan lokal (Cloud offline)';
    }
    const b = document.getElementById('save-status-badge');
    if (b) b.textContent = state.saveStatus;
    refreshRightPanel();
  }, 550);
}

function findNodeById(project, id) {
  for (const chap of project.chapters || []) {
    if (chap.id === id) return { kind: 'chapter', node: chap, chapter: chap };
    const walk = (secs, parentArr) => {
      for (let i = 0; i < (secs || []).length; i++) {
        if (secs[i].id === id) return { kind: 'section', node: secs[i], chapter: chap, parentArr, index: i };
        const found = walk(secs[i].children, secs[i].children);
        if (found) return found;
      }
      return null;
    };
    const res = walk(chap.sections, chap.sections);
    if (res) return res;
  }
  return null;
}

function getActiveBlocksArray() {
  if (!state.project) return null;
  if (state.activeNav.startsWith('app:')) {
    const appId = state.activeNav.slice(4);
    const app = (state.project.appendices || []).find((a) => a.id === appId);
    return app ? app.blocks : null;
  }
  const found = findNodeById(state.project, state.activeNav);
  if (!found) return null;
  return found.kind === 'chapter' ? found.node.introBlocks : found.node.blocks;
}

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

// ---------- DASHBOARD ----------
function renderDashboard() {
  const cards = state.projects
    .map((p) => {
      const modeInfo = DOCUMENT_MODES[p.mode] || DOCUMENT_MODES.skripsi;
      const dt = new Date(p.updatedAt || Date.now()).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
      return `
        <div class="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm hover:shadow-md hover:border-indigo-300 transition flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-center justify-between gap-2 mb-2">
              <span class="px-2.5 py-0.5 text-[11px] font-bold bg-indigo-50 text-indigo-700 rounded-full">${esc(modeInfo.label)}</span>
              <span class="text-[11px] text-slate-400">${dt}</span>
            </div>
            <h3 class="font-bold text-slate-900 line-clamp-2 leading-snug">${esc(p.metadata?.title || 'Tanpa Judul')}</h3>
            <p class="text-xs text-slate-500 mt-1">${esc(p.metadata?.authorName || '')} · ${esc(p.metadata?.nim || '')}</p>
          </div>
          <div class="flex items-center justify-between pt-3 border-t border-slate-100">
            <button type="button" data-open-proj="${p.id}" class="px-4 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Buka Editor</button>
            <div class="flex items-center gap-1">
              <button type="button" data-backup-proj="${p.id}" class="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg" title="Backup JSON"><i data-lucide="download" class="w-4 h-4"></i></button>
              <button type="button" data-del-proj="${p.id}" class="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg" title="Hapus Draft"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            </div>
          </div>
        </div>`;
    })
    .join('');

  return `
    <div class="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50/40">
      <header class="border-b border-slate-200 bg-white/80 backdrop-blur sticky top-0 z-20">
        <div class="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
          <div class="flex items-center gap-3">
            <img src="/assets/logo-upi.png" alt="UPI" class="w-9 h-9 object-contain" />
            <div>
              <div class="font-extrabold text-lg tracking-tight text-slate-900">LayOutin.id </div>
              <div class="text-xs text-slate-500">Auto-Formatter Skripsi, Heading, Daftar Pustaka APA & Export .docx Asli</div>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            ${
              state.projects.length
                ? `<button type="button" id="btn-backup-all-json" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50" title="Unduh semua draft dalam 1 file backup .json untuk dipindah ke akun Cloud / Vercel">
                    <i data-lucide="download" class="w-3.5 h-3.5"></i> Backup Semua (.json)
                  </button>`
                : ''
            }
            <label class="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 shadow-sm" title="Upload file Microsoft Word (.docx) yang sudah ada — otomatis deteksi Bab, Sub-bab, Paragraf, Daftar, Tabel, Gambar, & Daftar Pustaka">
              <i data-lucide="file-up" class="w-3.5 h-3.5"></i> Upload Word (.docx)
              <input type="file" id="import-docx-input" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" class="hidden" />
            </label>
            <label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50">
              <i data-lucide="upload" class="w-3.5 h-3.5"></i> Import (.json)
              <input type="file" id="import-json-input" accept=".json" class="hidden" />
            </label>
            ${
              state.user
                ? `<div class="inline-flex items-center gap-2 pl-3 pr-2 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl">
                    <span class="text-xs font-semibold text-emerald-800 max-w-[160px] truncate">${esc(state.user.user_metadata?.full_name || state.user.email)}</span>
                    <button type="button" id="btn-logout-cloud" class="px-2 py-1 text-[11px] font-semibold bg-white text-slate-600 hover:text-rose-600 rounded-lg border border-slate-200">Keluar</button>
                  </div>`
                : `<button type="button" id="btn-open-auth" class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm">
                    <i data-lucide="user-circle" class="w-3.5 h-3.5"></i> Masuk / Daftar Akun
                  </button>`
            }
          </div>
        </div>
      </header>

      <main class="max-w-6xl mx-auto px-6 py-10 space-y-8">
        ${
          state.user && state.localOnlyDrafts.length > 0
            ? `<div class="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div class="text-xs text-emerald-900">
                  <strong>Ditemukan ${state.localOnlyDrafts.length} draft lokal</strong> di browser ini yang belum ada di akun Cloud Anda.
                </div>
                <button type="button" id="btn-migrate-local-cloud" class="px-4 py-2 text-xs font-bold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 shadow-sm">
                  Simpan Progress Lokal ke Akun Saya
                </button>
              </div>`
            : ''
        }
        <section class="bg-slate-900 text-white rounded-3xl p-8 md:p-10 shadow-xl relative overflow-hidden">
          <div class="max-w-2xl relative z-10 space-y-4">
            <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
              Standar Peraturan Rektor UPI No. 68 Tahun 2024
            </span>
            <h1 class="text-3xl md:text-4xl font-extrabold tracking-tight leading-tight">Fokus ke isi penelitian, biar format skripsi rapi otomatis.</h1>
            <p class="text-sm text-slate-300 leading-relaxed">Margin 4-4-3-3, Times New Roman 12/14pt, Heading 1–4 Word asli, penomoran halaman awal bab bawah tengah & lanjutan kanan atas, referensi manual APA, sampai cek typo KBBI dengan persetujuan Anda.</p>
            <div class="flex flex-wrap gap-2.5 pt-2">
              <button type="button" data-new-mode="skripsi" class="px-5 py-2.5 text-sm font-bold bg-indigo-500 hover:bg-indigo-400 text-white rounded-xl shadow-lg shadow-indigo-500/25">+ Buat Skripsi (S1)</button>
              <button type="button" data-new-mode="proposal" class="px-4 py-2.5 text-sm font-semibold bg-white/10 hover:bg-white/20 text-white rounded-xl border border-white/15">+ Proposal Skripsi</button>
              <button type="button" data-new-mode="tesis" class="px-4 py-2.5 text-sm font-semibold bg-white/10 hover:bg-white/20 text-white rounded-xl border border-white/15">+ Tesis (S2)</button>
              <button type="button" data-new-mode="disertasi" class="px-4 py-2.5 text-sm font-semibold bg-white/10 hover:bg-white/20 text-white rounded-xl border border-white/15">+ Disertasi (S3)</button>
            </div>
          </div>
        </section>

        <section class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-lg font-bold text-slate-900">${state.user ? `Draft di Akun Cloud Anda (${state.projects.length})` : `Draft Tersimpan di Perangkat Ini (${state.projects.length})`}</h2>
            <span class="text-xs text-slate-500">${state.user ? `Tersinkron ke akun ${esc(state.user.email)} (Private RLS)` : 'Mode Lokal (IndexedDB) · Login untuk simpan lintas perangkat'}</span>
          </div>
          ${
            state.projects.length
              ? `<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">${cards}</div>`
              : `<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-10 text-center space-y-2">
                  <p class="text-sm font-medium text-slate-600">Belum ada draft skripsi tersimpan.</p>
                  <p class="text-xs text-slate-400">Klik tombol <strong>+ Buat Skripsi (S1)</strong> di atas untuk langsung mulai.</p>
                </div>`
          }
        </section>
      </main>
    </div>`;
}

// ---------- WORKSPACE ----------
function renderSidebar() {
  const p = state.project;
  const subStyle = p.format?.subHeadingStyle || 'numeric';
  const navBtn = (id, icon, label, badge = '') => {
    const active = state.activeNav === id;
    return `
      <button type="button" data-nav="${id}" class="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-xl transition ${active ? 'bg-indigo-600 text-white shadow-sm' : 'text-slate-700 hover:bg-slate-100'}">
        <span class="flex items-center gap-2 truncate"><i data-lucide="${icon}" class="w-3.5 h-3.5 shrink-0"></i><span class="truncate">${esc(label)}</span></span>
        ${badge ? `<span class="text-[10px] px-1.5 py-0.5 rounded-full ${active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-600'}">${badge}</span>` : ''}
      </button>`;
  };

  const renderSectionsTree = (sections, chapIdx, parentIndices = []) =>
    (sections || [])
      .map((sec, sIdx) => {
        const cur = [...parentIndices, sIdx];
        const num = getSectionNumber(chapIdx, cur, subStyle);
        const active = state.activeNav === sec.id;
        const pad = cur.length === 1 ? 'pl-5' : cur.length === 2 ? 'pl-8' : 'pl-11';
        return `
          <div class="group flex items-center">
            <button type="button" data-nav="${sec.id}" class="flex-1 flex items-center gap-1.5 ${pad} pr-2 py-1.5 text-xs rounded-lg truncate transition ${active ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-600 hover:bg-slate-100'}">
              <span class="text-[11px] font-mono opacity-70">${esc(num)}</span>
              <span class="truncate">${esc(sec.title)}</span>
            </button>
            <button type="button" data-del-sec="${sec.id}" class="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-rose-600" title="Hapus Sub-bab">×</button>
          </div>
          ${sec.children?.length ? renderSectionsTree(sec.children, chapIdx, cur) : ''}`;
      })
      .join('');

  const chaptersHtml = (p.chapters || [])
    .map((chap, cIdx) => {
      const active = state.activeNav === chap.id;
      return `
        <div class="space-y-0.5">
          <div class="flex items-center justify-between group">
            <button type="button" data-nav="${chap.id}" class="flex-1 flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold rounded-lg truncate ${active ? 'bg-indigo-600 text-white' : 'text-slate-800 hover:bg-slate-100'}">
              <span class="truncate">BAB ${esc(chap.romanNumber)} ${esc(chap.title)}</span>
            </button>
            <button type="button" data-quick-add-sec="${chap.id}" class="p-1 text-slate-400 hover:text-indigo-600" title="Tambah Sub-bab">+</button>
          </div>
          ${renderSectionsTree(chap.sections, cIdx)}
        </div>`;
    })
    .join('');

  return `
    <aside class="w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col h-[calc(100vh-57px)] overflow-y-auto p-3 space-y-4">
      <div class="space-y-1">
        <div class="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Bagian Awal</div>
        ${navBtn('identity', 'id-card', 'Identitas & Cover')}
        ${p.mode !== 'proposal' ? navBtn('preface', 'file-text', 'Kata Pengantar') : ''}
        ${p.mode !== 'proposal' ? navBtn('abstract', 'languages', 'Abstrak (ID & EN)') : ''}
      </div>

      <div class="space-y-1.5">
        <div class="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Bagian Isi (Heading 1–4)</div>
        ${chaptersHtml}
      </div>

      <div class="space-y-1 pt-2 border-t border-slate-100">
        <div class="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">Bagian Akhir & Format</div>
        ${navBtn('references', 'book-open', 'Daftar Pustaka', String((p.references || []).length))}
        ${navBtn('appendices', 'paperclip', 'Lampiran & Logbook AI', String((p.appendices || []).length))}
        ${navBtn('format', 'sliders-horizontal', 'Pengaturan Format')}
      </div>
    </aside>`;
}

function renderCenterEditor() {
  const p = state.project;
  const nav = state.activeNav;
  if (nav === 'identity') return renderIdentityEditor(p);
  if (nav === 'preface') return renderPrefaceEditor(p);
  if (nav === 'abstract') return renderAbstractEditor(p);
  if (nav === 'abbreviations') return renderAbbreviationsEditor(p);
  if (nav === 'references') return renderReferencesEditor(p, state.draftRef);
  if (nav === 'appendices') return renderAppendicesEditor(p);
  if (nav === 'format') return renderFormatSettingsEditor(p);

  if (nav.startsWith('app:')) {
    const appId = nav.slice(4);
    const app = (p.appendices || []).find((a) => a.id === appId);
    if (app) {
      return `
        <div class="mb-3"><button type="button" data-nav="appendices" class="text-xs font-semibold text-indigo-600 hover:underline">← Kembali ke Daftar Lampiran</button></div>
        ${renderBlocksEditor(app.blocks, app.title, 'Lampiran Dokumen', p, { canEditTitle: true, titleValue: app.title, headingBadge: 'LAMPIRAN' })}`;
    }
  }

  const found = findNodeById(p, nav);
  if (found) {
    const docIndex = computeDocumentIndex(p);
    if (found.kind === 'chapter') {
      return renderBlocksEditor(
        found.node.introBlocks,
        `BAB ${found.node.romanNumber} ${found.node.title}`,
        'Paragraf pengantar bab (opsional) sebelum sub-bab pertama',
        p,
        { canEditTitle: true, titleValue: found.node.title, headingBadge: `Heading 1 · BAB ${found.node.romanNumber}`, addSubSectionBtn: true }
      );
    }
    const numLabel = docIndex.sectionLabels[found.node.id] || '';
    const lvl = found.node.level || 2;
    return renderBlocksEditor(
      found.node.blocks,
      found.node.title,
      `BAB ${found.chapter.romanNumber} ${found.chapter.title}`,
      p,
      { canEditTitle: true, titleValue: found.node.title, headingBadge: `Heading ${lvl} · ${numLabel}`, addSubSectionBtn: lvl < 4 }
    );
  }
  return renderIdentityEditor(p);
}

function renderRightPanelContent() {
  const p = state.project;
  if (state.rightTab === 'preview') {
    return `
      <div class="flex items-center justify-between px-4 py-2 bg-white border-b border-slate-200 text-xs">
        <span class="font-semibold text-slate-600">Pratinjau A4 (${p.format.marginsCm.left}-${p.format.marginsCm.top}-${p.format.marginsCm.right}-${p.format.marginsCm.bottom} cm)</span>
        <div class="flex items-center gap-1.5">
          <button type="button" id="btn-zoom-out" class="px-2 py-0.5 bg-slate-100 rounded hover:bg-slate-200">−</button>
          <span class="w-10 text-center font-mono">${Math.round(state.previewZoom * 100)}%</span>
          <button type="button" id="btn-zoom-in" class="px-2 py-0.5 bg-slate-100 rounded hover:bg-slate-200">+</button>
        </div>
      </div>
      <div id="print-preview-area" class="flex-1 overflow-auto a4-canvas p-4">
        ${renderA4PreviewHtml(p, state.previewZoom)}
      </div>`;
  }

  if (state.rightTab === 'typo') {
    state.typoFindings = scanProjectForTypos(p);
    const findings = state.typoFindings;
    const ruleBadge = {
      kbbi: 'bg-rose-100 text-rose-700',
      punctuation: 'bg-amber-100 text-amber-800',
      duplicate: 'bg-orange-100 text-orange-800',
      foreign: 'bg-indigo-100 text-indigo-700',
    };
    const cards = findings
      .map((f) => {
        const checked = state.selectedTypoIds.has(f.id) ? 'checked' : '';
        return `
          <div class="p-3.5 bg-white rounded-xl border border-slate-200 space-y-2 shadow-sm">
            <div class="flex items-start justify-between gap-2">
              <label class="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" data-typo-select="${esc(f.id)}" ${checked} class="rounded accent-indigo-600" />
                <span class="px-2 py-0.5 text-[10px] font-bold uppercase rounded-full ${ruleBadge[f.ruleType] || 'bg-slate-100'}">${f.ruleType}</span>
              </label>
              <span class="text-[11px] text-slate-400 truncate max-w-[160px]">${esc(f.locationLabel)}</span>
            </div>
            <div class="text-xs text-slate-500 bg-slate-50 px-2.5 py-1.5 rounded-lg font-mono break-words">${esc(f.snippet)}</div>
            <div class="flex items-center gap-2 text-xs">
              <span class="line-through text-rose-600 font-semibold">${esc(f.original)}</span>
              <span class="text-slate-400">→</span>
              <span class="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded">${esc(f.suggestion)}</span>
            </div>
            <p class="text-[11px] text-slate-600">${esc(f.reason)}</p>
            <div class="flex flex-wrap gap-1.5 pt-1">
              <button type="button" data-typo-approve="${esc(f.id)}" class="px-2.5 py-1 text-xs font-semibold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700">✓ Terima</button>
              <button type="button" data-typo-reject="${esc(f.id)}" class="px-2.5 py-1 text-xs font-semibold bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200">✕ Tolak</button>
              ${f.ruleType === 'kbbi' || f.ruleType === 'foreign' ? `<button type="button" data-typo-dict="${esc(f.original)}" class="px-2.5 py-1 text-xs font-medium text-indigo-700 bg-indigo-50 rounded-lg hover:bg-indigo-100">+ Kamus Saya</button>` : ''}
            </div>
          </div>`;
      })
      .join('');

    return `
      <div class="p-4 border-b border-slate-200 bg-white space-y-2">
        <div class="flex items-center justify-between">
          <div class="text-xs font-bold text-slate-800">Cek Typo, KBBI & Tanda Baca UPI (${findings.length})</div>
          ${findings.length ? `<button type="button" id="btn-typo-select-all" class="text-[11px] font-semibold text-indigo-600 hover:underline">Pilih Semua</button>` : ''}
        </div>
        <p class="text-[11px] text-slate-500">Sistem <strong>tidak pernah</strong> mengubah tulisan otomatis tanpa persetujuan Anda. Kutipan langsung dilewati otomatis.</p>
        ${state.selectedTypoIds.size > 0 ? `<button type="button" id="btn-typo-batch-approve" class="w-full py-1.5 text-xs font-bold bg-emerald-600 text-white rounded-lg hover:bg-emerald-700">Terima ${state.selectedTypoIds.size} Saran Terpilih</button>` : ''}
      </div>
      <div class="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50">
        ${cards || `<div class="p-8 text-center bg-white rounded-2xl border border-emerald-200 text-emerald-700 space-y-1"><div class="text-sm font-bold">✓ Naskah Bersih!</div><div class="text-xs text-slate-500">Tidak ditemukan typo, kata tidak baku, atau kesalahan tanda baca UPI.</div></div>`}
      </div>`;
  }

  // Pre-Flight Compliance Checker
  const checks = runComplianceChecks(p);
  const sevMap = {
    pass: { cls: 'border-emerald-200 bg-emerald-50/50', badge: 'bg-emerald-600 text-white', label: 'LOLOS' },
    warning: { cls: 'border-amber-200 bg-amber-50/50', badge: 'bg-amber-500 text-white', label: 'PERINGATAN' },
    error: { cls: 'border-rose-200 bg-rose-50/50', badge: 'bg-rose-600 text-white', label: 'WAJIB FIX' },
  };
  const checkCards = checks
    .map((c) => {
      const s = sevMap[c.severity] || sevMap.warning;
      return `
        <button type="button" data-nav="${c.navTarget}" class="w-full text-left p-3.5 rounded-xl border ${s.cls} hover:shadow-sm transition space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="px-2 py-0.5 text-[10px] font-bold rounded-full ${s.badge}">${s.label}</span>
            <span class="text-[10px] font-mono text-slate-500">${esc(c.ruleRef)}</span>
          </div>
          <div class="text-xs font-bold text-slate-900">${esc(c.title)}</div>
          <div class="text-[11px] text-slate-600">${esc(c.detail)}</div>
        </button>`;
    })
    .join('');

  return `
    <div class="p-4 border-b border-slate-200 bg-white">
      <div class="text-xs font-bold text-slate-800">Pre-Flight Audit Pedoman UPI 2024</div>
      <p class="text-[11px] text-slate-500 mt-0.5">Klik kartu temuan untuk langsung melompat ke bagian yang perlu diperbaiki.</p>
    </div>
    <div class="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-slate-50">${checkCards}</div>`;
}

function refreshRightPanel() {
  const container = document.getElementById('right-panel-body');
  if (container && state.project && state.showRightPanel) {
    const prevScroll = container.querySelector('#print-preview-area')?.scrollTop ?? container.querySelector('.overflow-y-auto')?.scrollTop ?? 0;
    container.innerHTML = renderRightPanelContent();
    const newScrollEl = container.querySelector('#print-preview-area') || container.querySelector('.overflow-y-auto');
    if (newScrollEl) newScrollEl.scrollTop = prevScroll;
    refreshIcons();
    bindRightPanelDynamic();
  }
}

function renderWorkspace() {
  const p = state.project;
  const modeInfo = DOCUMENT_MODES[p.mode] || DOCUMENT_MODES.skripsi;
  const typoCount = scanProjectForTypos(p).length;

  return `
    <div class="h-screen flex flex-col overflow-hidden bg-slate-50">
      <!-- Top Bar -->
      <header class="h-14 shrink-0 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 z-20">
        <div class="flex items-center gap-3 min-w-0">
          <button type="button" id="btn-back-dash" class="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg" title="Kembali ke Dashboard"><i data-lucide="arrow-left" class="w-4 h-4"></i></button>
          <img src="/assets/logo-upi.png" alt="UPI" class="w-7 h-7 object-contain shrink-0" />
          <div class="min-w-0">
            <div class="flex items-center gap-2">
              <span class="font-bold text-sm text-slate-900 truncate max-w-[240px]">${esc(p.metadata.title)}</span>
              <span class="px-2 py-0.5 text-[10px] font-bold bg-indigo-50 text-indigo-700 rounded-full shrink-0">${esc(modeInfo.label)}</span>
            </div>
            <div id="save-status-badge" class="text-[11px] text-slate-400">${esc(state.saveStatus)}</div>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button type="button" id="btn-toggle-auto-italic" class="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl border transition ${p.format?.autoItalicForeign !== false ? 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100' : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'}" title="Otomatis cetak miring istilah bahasa asing di Preview & .docx">
            <span class="italic font-serif font-bold">I</span> Auto-Italic Asing: ${p.format?.autoItalicForeign !== false ? 'ON' : 'OFF'}
          </button>
          ${
            p.mode === 'proposal'
              ? `<button type="button" id="btn-upgrade-skripsi" class="hidden sm:inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl hover:bg-emerald-100">Lanjut ke Skripsi Full →</button>`
              : ''
          }
          <button type="button" id="btn-open-snapshots" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 text-slate-700 rounded-xl hover:bg-slate-200" title="Riwayat Versi / Snapshot">
            <i data-lucide="history" class="w-3.5 h-3.5"></i> <span class="hidden md:inline">Versi</span>
          </button>
          <button type="button" id="btn-open-export" class="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm">
            <i data-lucide="file-down" class="w-3.5 h-3.5"></i> Export .docx / PDF
          </button>
        </div>
      </header>

      <!-- 3-Column Body -->
      <div class="flex-1 flex overflow-hidden">
        ${renderSidebar()}

        <!-- Center Editor -->
        <main class="flex-1 overflow-y-auto p-5 md:p-7">
          <div class="max-w-3xl mx-auto pb-16">${renderCenterEditor()}</div>
        </main>

        <!-- Right Panel: Live A4 Preview / Typo Checker / Compliance -->
        ${
          state.showRightPanel
            ? `
          <section class="hidden lg:flex w-[440px] xl:w-[500px] shrink-0 border-l border-slate-200 bg-white flex-col overflow-hidden">
            <div class="flex border-b border-slate-200 bg-slate-50 px-2 pt-2 gap-1">
              <button type="button" data-rtab="preview" class="flex-1 py-2 text-xs font-semibold rounded-t-lg transition ${state.rightTab === 'preview' ? 'bg-white text-indigo-700 border-t border-x border-slate-200' : 'text-slate-500 hover:text-slate-800'}">Preview A4</button>
              <button type="button" data-rtab="typo" class="flex-1 py-2 text-xs font-semibold rounded-t-lg transition flex items-center justify-center gap-1.5 ${state.rightTab === 'typo' ? 'bg-white text-indigo-700 border-t border-x border-slate-200' : 'text-slate-500 hover:text-slate-800'}">
                Cek Typo ${typoCount > 0 ? `<span class="px-1.5 py-0.2 text-[10px] rounded-full bg-rose-500 text-white">${typoCount}</span>` : ''}
              </button>
              <button type="button" data-rtab="compliance" class="flex-1 py-2 text-xs font-semibold rounded-t-lg transition ${state.rightTab === 'compliance' ? 'bg-white text-indigo-700 border-t border-x border-slate-200' : 'text-slate-500 hover:text-slate-800'}">Cek UPI</button>
            </div>
            <div id="right-panel-body" class="flex-1 flex flex-col overflow-hidden">${renderRightPanelContent()}</div>
          </section>`
            : ''
        }
      </div>
    </div>`;
}

// ---------- MODALS ----------
function closeModal() {
  document.getElementById('modal-root').innerHTML = '';
}

function openModal(html) {
  document.getElementById('modal-root').innerHTML = `
    <div id="modal-backdrop" class="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div class="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[85vh] overflow-y-auto p-6 space-y-4">${html}</div>
    </div>`;
  refreshIcons();
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });
}

function openExportModal() {
  const p = state.project;
  const chapChecks = (p.chapters || [])
    .map(
      (c) => `
      <label class="flex items-center gap-2 text-xs text-slate-700">
        <input type="checkbox" class="exp-chap-cb accent-indigo-600" value="${c.id}" checked />
        BAB ${esc(c.romanNumber)} — ${esc(c.title)}
      </label>`
    )
    .join('');

  openModal(`
    <div class="flex items-center justify-between">
      <h3 class="text-base font-bold text-slate-900">Export Dokumen Skripsi</h3>
      <button type="button" id="modal-close-btn" class="text-slate-400 hover:text-slate-700 text-lg">×</button>
    </div>
    <div class="space-y-3 text-xs">
      <div class="p-3 bg-indigo-50 rounded-xl border border-indigo-200 text-indigo-900 leading-relaxed">
        <strong>Info Daftar Isi Word:</strong> File <code>.docx</code> dilengkapi <em>Native Word TOC, Daftar Tabel & Daftar Gambar</em>. Saat pertama dibuka di Microsoft Word, klik <strong>Yes</strong> pada dialog Update Fields (atau tekan <code>Ctrl+A</code> lalu <code>F9</code>) agar nomor halaman terisi 100% akurat.
      </div>
      <div class="space-y-1.5">
        <div class="font-semibold text-slate-700">Cakupan Export (.docx):</div>
        <label class="flex items-center gap-2"><input type="radio" name="exp-scope" value="full" checked class="accent-indigo-600" /> <strong>Full Skripsi</strong> (Cover, Bagian Awal, Semua Bab, Daftar Pustaka, Lampiran)</label>
        <label class="flex items-center gap-2"><input type="radio" name="exp-scope" value="partial" class="accent-indigo-600" /> <strong>Parsial / Per Bab</strong> (Cocok untuk kirim bimbingan per bab)</label>
      </div>
      <div id="partial-options" class="hidden pl-5 space-y-2 border-l-2 border-indigo-200">
        <label class="flex items-center gap-2"><input type="checkbox" id="exp-inc-cover" checked class="accent-indigo-600" /> Sertakan Cover</label>
        <label class="flex items-center gap-2"><input type="checkbox" id="exp-inc-front" class="accent-indigo-600" /> Sertakan Bagian Awal (Pengesahan, Abstrak, Daftar Isi)</label>
        <div class="space-y-1 pt-1">${chapChecks}</div>
        <label class="flex items-center gap-2 pt-1"><input type="checkbox" id="exp-inc-refs" checked class="accent-indigo-600" /> Sertakan Daftar Pustaka</label>
        <label class="flex items-center gap-2"><input type="checkbox" id="exp-inc-apps" class="accent-indigo-600" /> Sertakan Lampiran</label>
      </div>
    </div>
    <div class="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100">
      <button type="button" id="btn-do-print-pdf" class="px-4 py-2 text-xs font-semibold bg-slate-100 text-slate-700 rounded-xl hover:bg-slate-200">Cetak / Simpan PDF</button>
      <button type="button" id="btn-do-export-docx" class="px-5 py-2 text-xs font-bold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm">Download .docx (Word)</button>
    </div>`);

  document.getElementById('modal-close-btn').onclick = closeModal;
  document.querySelectorAll('input[name="exp-scope"]').forEach((r) => {
    r.addEventListener('change', () => {
      const isPartial = document.querySelector('input[name="exp-scope"]:checked').value === 'partial';
      document.getElementById('partial-options').classList.toggle('hidden', !isPartial);
    });
  });

  document.getElementById('btn-do-print-pdf').onclick = () => {
    closeModal();
    state.rightTab = 'preview';
    state.showRightPanel = true;
    render();
    setTimeout(() => window.print(), 200);
  };

  document.getElementById('btn-do-export-docx').onclick = async () => {
    const btn = document.getElementById('btn-do-export-docx');
    btn.disabled = true;
    btn.textContent = 'Memproses .docx...';
    const scope = document.querySelector('input[name="exp-scope"]:checked').value;
    const options =
      scope === 'full'
        ? { mode: 'full' }
        : {
            mode: 'partial',
            includeCover: document.getElementById('exp-inc-cover').checked,
            includeFrontMatter: document.getElementById('exp-inc-front').checked,
            chapterIds: [...document.querySelectorAll('.exp-chap-cb:checked')].map((c) => c.value),
            includeReferences: document.getElementById('exp-inc-refs').checked,
            includeAppendices: document.getElementById('exp-inc-apps').checked,
          };
    try {
      const res = await fetch('/api/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ project: state.project, options }),
      });
      if (!res.ok) throw new Error('Server gagal membuat .docx');
      const blob = await res.blob();
      const disp = res.headers.get('Content-Disposition') || '';
      const fnMatch = disp.match(/filename="([^"]+)"/);
      const fname = fnMatch ? fnMatch[1] : 'Skripsi_UPI_2024.docx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fname;
      a.click();
      URL.revokeObjectURL(url);
      closeModal();
      showToast(`Berhasil download ${fname}!`, 'success');
    } catch (err) {
      showToast(err.message || 'Gagal export .docx', 'error');
      btn.disabled = false;
      btn.textContent = 'Download .docx (Word)';
    }
  };
}

async function openSnapshotsModal() {
  const snaps = await loadSnapshots(state.project.id);
  const rows = snaps
    .map(
      (s) => `
      <div class="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2">
        <div>
          <div class="text-xs font-bold text-slate-800">${esc(s.label)}</div>
          <div class="text-[11px] text-slate-400">${new Date(s.createdAt).toLocaleString('id-ID')}</div>
        </div>
        <div class="flex gap-1.5">
          <button type="button" data-restore-snap="${s.id}" class="px-2.5 py-1 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700">Pulihkan</button>
          <button type="button" data-del-snap="${s.id}" class="px-2 py-1 text-xs text-slate-500 hover:text-rose-600">×</button>
        </div>
      </div>`
    )
    .join('');

  openModal(`
    <div class="flex items-center justify-between">
      <h3 class="text-base font-bold text-slate-900">Riwayat Versi (Snapshot) & Backup</h3>
      <button type="button" id="modal-close-btn" class="text-slate-400 hover:text-slate-700 text-lg">×</button>
    </div>
    <div class="flex gap-2">
      <input type="text" id="input-snap-label" placeholder="Nama versi (misal: Sebelum Revisi Pembimbing 1)" class="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-xl" />
      <button type="button" id="btn-create-snap" class="px-4 py-2 text-xs font-bold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700">Simpan Versi</button>
    </div>
    <div class="space-y-2 max-h-60 overflow-y-auto">${rows || '<p class="text-xs text-slate-400 text-center py-4">Belum ada snapshot tersimpan.</p>'}</div>
    <div class="pt-3 border-t border-slate-100 flex justify-between items-center">
      <button type="button" id="btn-modal-backup-json" class="text-xs font-semibold text-indigo-600 hover:underline">Download Backup Proyek (.json)</button>
      <button type="button" id="modal-done-btn" class="px-4 py-1.5 text-xs font-semibold bg-slate-100 rounded-lg">Tutup</button>
    </div>`);

  document.getElementById('modal-close-btn').onclick = closeModal;
  document.getElementById('modal-done-btn').onclick = closeModal;
  document.getElementById('btn-modal-backup-json').onclick = () => exportProjectJson(state.project);
  document.getElementById('btn-create-snap').onclick = async () => {
    const label = document.getElementById('input-snap-label').value.trim();
    await persistSnapshot(state.project, label);
    showToast('Snapshot versi tersimpan!', 'success');
    openSnapshotsModal();
  };
  document.querySelectorAll('[data-restore-snap]').forEach((btn) => {
    btn.onclick = async () => {
      const snap = snaps.find((s) => s.id === btn.dataset.restoreSnap);
      if (!snap) return;
      state.project = JSON.parse(JSON.stringify(snap.data));
      await persistProject(state.project);
      closeModal();
      showToast(`Dipulihkan ke versi "${snap.label}"`, 'success');
      render();
    };
  });
  document.querySelectorAll('[data-del-snap]').forEach((btn) => {
    btn.onclick = async () => {
      await removeSnapshot(btn.dataset.delSnap);
      openSnapshotsModal();
    };
  });
}

function openAuthModal(defaultMode = 'login') {
  if (!state.cloudConfigured) {
    openModal(`
      <div class="flex items-center justify-between">
        <h3 class="text-base font-bold text-slate-900">Aktifkan Akun Cloud (Supabase + Vercel)</h3>
        <button type="button" id="modal-close-btn" class="text-slate-400 text-lg">×</button>
      </div>
      <div class="space-y-3 text-xs text-slate-600 leading-relaxed">
        <p>Fitur akun multi-user sudah siap di kode, tinggal menghubungkan <strong>Supabase URL & Anon Key</strong>:</p>
        <ol class="list-decimal pl-5 space-y-1.5">
          <li>Buat proyek gratis di <strong>supabase.com</strong> → jalankan <code>supabase_schema.sql</code> di SQL Editor.</li>
          <li>Di <strong>Vercel</strong> (Environment Variables) atau file <code>.env</code> lokal, isi <code>SUPABASE_URL</code> dan <code>SUPABASE_ANON_KEY</code>.</li>
          <li>Untuk memindahkan progress skripsi Anda saat ini, klik <strong>Backup Semua (.json)</strong> lalu <strong>Import (.json)</strong> setelah login di akun Anda!</li>
        </ol>
        <p class="text-[11px] text-slate-400">Panduan lengkap ada di file <code>DEPLOY_VERCEL.md</code> di folder proyek.</p>
      </div>
      <div class="flex justify-end pt-2">
        <button type="button" id="modal-ok-btn" class="px-4 py-2 text-xs font-bold bg-indigo-600 text-white rounded-xl">Mengerti</button>
      </div>`);
    document.getElementById('modal-close-btn').onclick = closeModal;
    document.getElementById('modal-ok-btn').onclick = closeModal;
    return;
  }

  let authMode = defaultMode;
  const renderForm = () => {
    const isReg = authMode === 'register';
    openModal(`
      <div class="flex items-center justify-between">
        <h3 class="text-base font-bold text-slate-900">${isReg ? 'Daftar Akun SkripsiFormat' : 'Masuk ke Akun Anda'}</h3>
        <button type="button" id="modal-close-btn" class="text-slate-400 text-lg">×</button>
      </div>
      <p class="text-xs text-slate-500">${isReg ? 'Simpan draft skripsi Anda secara aman di cloud dan akses dari perangkat mana saja.' : 'Masuk untuk mengakses seluruh draft skripsi di akun Anda.'}</p>
      <form id="auth-form" class="space-y-3">
        ${isReg ? `<div><label class="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label><input type="text" id="auth-name" required placeholder="Nama Mahasiswa" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500" /></div>` : ''}
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Email</label>
          <input type="email" id="auth-email" required placeholder="nama@upi.edu atau email aktif" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Password (min. 6 karakter)</label>
          <input type="password" id="auth-pass" required minlength="6" placeholder="••••••••" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
        <div id="auth-err" class="hidden text-xs text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5"></div>
        <button type="submit" id="auth-submit-btn" class="w-full py-2.5 text-sm font-bold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm">${isReg ? 'Daftar Sekarang' : 'Masuk'}</button>
      </form>
      <div class="text-center text-xs text-slate-500 pt-2 border-t border-slate-100">
        ${isReg ? 'Sudah punya akun?' : 'Belum punya akun?'}
        <button type="button" id="btn-switch-auth-mode" class="font-bold text-indigo-600 hover:underline ml-1">${isReg ? 'Masuk di sini' : 'Daftar gratis'}</button>
      </div>`);

    document.getElementById('modal-close-btn').onclick = closeModal;
    document.getElementById('btn-switch-auth-mode').onclick = () => {
      authMode = isReg ? 'login' : 'register';
      renderForm();
    };
    document.getElementById('auth-form').onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById('auth-submit-btn');
      const errBox = document.getElementById('auth-err');
      errBox.classList.add('hidden');
      btn.disabled = true;
      btn.textContent = 'Memproses...';
      try {
        const email = document.getElementById('auth-email').value;
        const pass = document.getElementById('auth-pass').value;
        if (isReg) {
          const name = document.getElementById('auth-name').value;
          const res = await signUpWithEmail(email, pass, name);
          if (!res.session) {
            closeModal();
            showToast('Akun terdaftar! Cek email Anda untuk konfirmasi lalu login.', 'success');
            return;
          }
          showToast('Akun berhasil dibuat & masuk!', 'success');
        } else {
          await signInWithEmail(email, pass);
          showToast('Berhasil masuk ke akun Anda!', 'success');
        }
        state.user = getCurrentUser();
        state.projects = await loadAllProjects();
        closeModal();
        render();
      } catch (err) {
        errBox.textContent = err.message || 'Autentikasi gagal. Periksa email dan password Anda.';
        errBox.classList.remove('hidden');
        btn.disabled = false;
        btn.textContent = isReg ? 'Daftar Sekarang' : 'Masuk';
      }
    };
  };
  renderForm();
}

function openInsertCitationModal(blockId, targetField = 'text') {
  const refs = sortReferencesApa(state.project.references || []);
  if (!refs.length) {
    showToast('Daftar Pustaka masih kosong. Tambahkan referensi di tab Referensi dulu.', 'warning');
    return;
  }

  const isFigSource = targetField === 'figureSource';
  openModal(`
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">${isFigSource ? 'Sisipkan Sitasi ke Sumber Gambar' : 'Sisipkan Sitasi dalam Teks (APA UPI)'}</h3>
      <button type="button" id="modal-close-btn" class="text-slate-400 hover:text-slate-700 text-lg">×</button>
    </div>
    <div class="relative">
      <input type="text" id="cite-search-in" placeholder="Cari nama penulis, tahun, atau judul... (misal: A)" class="w-full px-3 py-2 text-xs border border-indigo-200 bg-indigo-50/40 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500" />
      <span id="cite-search-count" class="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">${refs.length} referensi</span>
    </div>
    <div class="grid grid-cols-2 gap-2 text-xs">
      <select id="cite-style-sel" class="px-2.5 py-1.5 border border-slate-300 rounded-lg">
        <option value="parenthetical" ${!isFigSource ? 'selected' : ''}>Dalam kurung: (Nama, 2020)</option>
        <option value="narrative" ${isFigSource ? 'selected' : ''}>Tanpa kurung luar: Nama (2020)</option>
      </select>
      <input type="text" id="cite-page-in" placeholder="Nomor halaman (opsional, misal: 45)" class="px-2.5 py-1.5 border border-slate-300 rounded-lg" />
    </div>
    <div id="cite-list-box" class="space-y-2 max-h-64 overflow-y-auto"></div>`);

  document.getElementById('modal-close-btn').onclick = closeModal;
  const searchIn = document.getElementById('cite-search-in');
  const countEl = document.getElementById('cite-search-count');
  const listBox = document.getElementById('cite-list-box');

  const getAuthorNames = (r) =>
    (r.authors || []).map((a) => `${a.lastName || ''} ${a.firstName || ''}`.trim().toLowerCase()).filter(Boolean);

  const renderFilteredCitations = (query = '') => {
    const q = query.trim().toLowerCase();
    let filtered = refs;
    if (q) {
      const scored = [];
      for (const r of refs) {
        const authors = getAuthorNames(r);
        const firstAuthor = authors[0] || '';
        const yearStr = String(r.year || '').toLowerCase();
        const titleStr = (r.title || '').toLowerCase();
        const journalStr = (r.journal || r.publisher || '').toLowerCase();
        const fullHaystack = `${authors.join(' ')} ${yearStr} ${titleStr} ${journalStr}`;

        // Prioritize author starting with query (e.g. typing "A" immediately surfaces AL-Najjar, Anam, etc.)
        let score = 0;
        if (firstAuthor.startsWith(q)) score = 4;
        else if (authors.some((a) => a.startsWith(q) || a.split(/\s+/).some((w) => w.startsWith(q)))) score = 3;
        else if (yearStr.startsWith(q) || titleStr.startsWith(q)) score = 2;
        else if (q.length >= 2 && fullHaystack.includes(q)) score = 1;
        else if (q.length === 1 && titleStr.split(/\s+/).some((w) => w.startsWith(q))) score = 1;

        if (score > 0) scored.push({ r, score });
      }
      scored.sort((a, b) => b.score - a.score);
      filtered = scored.map((x) => x.r);
    }

    countEl.textContent = q ? `${filtered.length} / ${refs.length}` : `${refs.length} referensi`;
    listBox.innerHTML = filtered.length
      ? filtered
          .map(
            (r) => `
            <div class="p-2.5 bg-slate-50 hover:bg-indigo-50/60 rounded-xl border border-slate-200 flex items-center justify-between gap-2 transition">
              <div class="text-xs text-slate-700 line-clamp-2" style="font-family:'Times New Roman',serif">${formatApaUpiHtml(r)}</div>
              <button type="button" data-pick-cite="${r.id}" class="px-3 py-1 text-xs font-semibold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg shrink-0">Sisipkan</button>
            </div>`
          )
          .join('')
      : `<div class="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">Tidak ada referensi yang cocok dengan "<strong>${esc(query)}</strong>".</div>`;

    listBox.querySelectorAll('[data-pick-cite]').forEach((btn) => {
      btn.onclick = () => {
        const style = document.getElementById('cite-style-sel').value;
        const page = document.getElementById('cite-page-in').value.trim();
        const refObj = (state.project.references || []).find((r) => r.id === btn.dataset.pickCite);
        const cleanCite = formatInTextCitation(refObj, { style, page });

        if (isFigSource) {
          const blocks = getActiveBlocksArray();
          const blk = (blocks || []).find((b) => b.id === blockId);
          if (blk && blk.figureData) {
            const cur = (blk.figureData.source || '').trim();
            blk.figureData.source = cur ? `${cur}; ${cleanCite}` : cleanCite;
            const inp = document.querySelector(`[data-fig-source="${blockId}"]`);
            if (inp) inp.value = blk.figureData.source;
            closeModal();
            scheduleSave();
          }
          return;
        }

        insertTokenAtCaret(blockId, cleanCite, { isParentheticalCitation: style === 'parenthetical' });
      };
    });
  };

  renderFilteredCitations('');
  searchIn.oninput = () => renderFilteredCitations(searchIn.value);
  setTimeout(() => searchIn.focus(), 20);
}

function openInsertXrefModal(blockId) {
  const idx = computeDocumentIndex(state.project);
  const all = [
    ...idx.tables.map((it) => ({ ...it, kind: 'table' })),
    ...idx.figures.map((it) => ({ ...it, kind: 'figure' })),
  ];
  if (!all.length) {
    showToast('Belum ada Tabel atau Gambar di dokumen untuk dirujuk.', 'warning');
    return;
  }

  openModal(`
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">Sisipkan Rujukan Tabel / Gambar Otomatis</h3>
      <button type="button" id="modal-close-btn" class="text-slate-400 hover:text-slate-700 text-lg">×</button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <div class="relative flex-1 min-w-[180px]">
        <input type="text" id="xref-search-in" placeholder="Cari nomor atau judul (misal: 1.2, Tabel, atau Gambar)..." class="w-full px-3 py-2 text-xs border border-indigo-200 bg-indigo-50/40 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500" />
        <span id="xref-search-count" class="absolute right-3 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">${all.length} item</span>
      </div>
      <div class="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
        <button type="button" data-xref-filter="all" class="px-2 py-1 rounded-md font-semibold bg-indigo-600 text-white">Semua</button>
        <button type="button" data-xref-filter="table" class="px-2 py-1 rounded-md font-semibold text-slate-600">Tabel</button>
        <button type="button" data-xref-filter="figure" class="px-2 py-1 rounded-md font-semibold text-slate-600">Gambar</button>
      </div>
    </div>
    <div id="xref-list-box" class="space-y-2 max-h-64 overflow-y-auto"></div>`);

  document.getElementById('modal-close-btn').onclick = closeModal;
  const searchIn = document.getElementById('xref-search-in');
  const countEl = document.getElementById('xref-search-count');
  const listBox = document.getElementById('xref-list-box');
  let activeKind = 'all';

  const renderFilteredXrefs = () => {
    const q = searchIn.value.trim().toLowerCase();
    const filtered = all.filter((it) => {
      if (activeKind !== 'all' && it.kind !== activeKind) return false;
      if (!q) return true;
      const lbl = (it.label || '').toLowerCase();
      const cap = (it.caption || '').toLowerCase();
      return lbl.includes(q) || cap.includes(q);
    });

    countEl.textContent = q || activeKind !== 'all' ? `${filtered.length} / ${all.length}` : `${all.length} item`;
    listBox.innerHTML = filtered.length
      ? filtered
          .map(
            (it) => `
            <button type="button" data-pick-xref="${it.blockId}" class="w-full text-left p-2.5 bg-slate-50 hover:bg-indigo-50 rounded-xl border border-slate-200 flex items-center justify-between gap-2 text-xs transition">
              <span><strong class="${it.kind === 'figure' ? 'text-emerald-700' : 'text-indigo-700'}">${esc(it.label)}</strong> — ${esc(it.caption)}</span>
              <span class="text-indigo-600 font-semibold shrink-0">Pilih</span>
            </button>`
          )
          .join('')
      : `<div class="p-6 text-center text-xs text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">Tidak ada tabel/gambar yang cocok dengan "<strong>${esc(searchIn.value)}</strong>".</div>`;

    listBox.querySelectorAll('[data-pick-xref]').forEach((btn) => {
      btn.onclick = () => {
        const cleanLabel = idx.xrefMap[btn.dataset.pickXref] || 'Tabel';
        insertTokenAtCaret(blockId, cleanLabel);
      };
    });
  };

  document.querySelectorAll('[data-xref-filter]').forEach((btn) => {
    btn.onclick = () => {
      activeKind = btn.dataset.xrefFilter;
      document.querySelectorAll('[data-xref-filter]').forEach((b) => {
        b.className =
          b.dataset.xrefFilter === activeKind
            ? 'px-2 py-1 rounded-md font-semibold bg-indigo-600 text-white'
            : 'px-2 py-1 rounded-md font-semibold text-slate-600';
      });
      renderFilteredXrefs();
    };
  });

  renderFilteredXrefs();
  searchIn.oninput = renderFilteredXrefs;
  setTimeout(() => searchIn.focus(), 20);
}

function openInsertMathModal(targetKey) {
  openModal(`
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-bold text-slate-900">Sisipkan Rumus Matematika</h3>
      <button type="button" id="modal-close-btn" class="text-slate-400 hover:text-slate-700 text-lg">×</button>
    </div>
    <div class="space-y-2.5">
      <input type="text" id="math-modal-in" placeholder="Ketik rumus biasa (misal: 2^2, x_1 + y^2, a/b, sqrt(x))" class="w-full px-3 py-2 text-sm font-mono border border-indigo-200 bg-indigo-50/30 rounded-xl outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500" />
      <div class="text-[11px] text-slate-400">Otomatis format: <code class="bg-slate-100 px-1 rounded text-slate-600">2^2</code> → 2², <code class="bg-slate-100 px-1 rounded text-slate-600">x_1</code> → x₁, <code class="bg-slate-100 px-1 rounded text-slate-600">a/b</code> → pecahan, <code class="bg-slate-100 px-1 rounded text-slate-600">sqrt(x)</code> → √x</div>
      <div id="math-modal-preview" class="p-3 bg-slate-50 rounded-xl border border-slate-200 text-center min-h-[52px] flex items-center justify-center text-xs text-slate-400">Pratinjau rumus muncul di sini...</div>
      <div class="flex items-center justify-between gap-2 pt-1">
        <select id="math-modal-mode" class="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg">
          <option value="inline" selected>Sebaris dengan teks ($...$)</option>
          <option value="block">Tengah / baris tersendiri ($$...$$)</option>
        </select>
        <button type="button" id="math-modal-insert" class="px-4 py-1.5 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg">Sisipkan Rumus</button>
      </div>
    </div>`);

  document.getElementById('modal-close-btn').onclick = closeModal;
  const inp = document.getElementById('math-modal-in');
  const prev = document.getElementById('math-modal-preview');
  const modeSel = document.getElementById('math-modal-mode');
  const btnInsert = document.getElementById('math-modal-insert');

  const updatePreview = () => {
    const raw = inp.value.trim();
    const latex = plainMathToLatex(raw);
    if (!latex) {
      prev.innerHTML = '<span class="text-xs text-slate-400">Pratinjau rumus muncul di sini...</span>';
      return;
    }
    if (window.katex) {
      try {
        prev.innerHTML = window.katex.renderToString(latex, {
          throwOnError: false,
          displayMode: modeSel.value === 'block',
        });
        return;
      } catch (_) {}
    }
    prev.textContent = raw;
  };

  inp.oninput = updatePreview;
  modeSel.onchange = updatePreview;

  const doInsert = () => {
    const raw = inp.value.trim();
    if (!raw) return;
    const token = modeSel.value === 'block' ? `$$${raw}$$` : `$${raw}$`;
    insertTokenAtCaret(targetKey, token);
  };

  btnInsert.onclick = doInsert;
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      doInsert();
    }
  });
  setTimeout(() => inp.focus(), 20);
}

// ---------- EVENT BINDINGS ----------
function bindDashboardEvents() {
  const authBtn = document.getElementById('btn-open-auth');
  if (authBtn) authBtn.onclick = () => openAuthModal('login');

  const logoutBtn = document.getElementById('btn-logout-cloud');
  if (logoutBtn) {
    logoutBtn.onclick = async () => {
      await signOutCloud();
      state.user = null;
      state.projects = await loadAllProjects();
      render();
      showToast('Anda telah keluar dari akun.', 'info');
    };
  }

  const backupAllBtn = document.getElementById('btn-backup-all-json');
  if (backupAllBtn) {
    backupAllBtn.onclick = () => {
      exportAllProjectsJson(state.projects);
      showToast(`Berhasil mengunduh backup ${state.projects.length} draft (.json)!`, 'success');
    };
  }

  const migrateBtn = document.getElementById('btn-migrate-local-cloud');
  if (migrateBtn) {
    migrateBtn.onclick = async () => {
      migrateBtn.disabled = true;
      migrateBtn.textContent = 'Mengunggah ke Akun...';
      try {
        const cnt = await migrateLocalProjectsToCloud(state.localOnlyDrafts);
        state.projects = await loadAllProjects();
        render();
        showToast(`${cnt} draft lokal berhasil disimpan ke akun Cloud Anda!`, 'success');
      } catch (err) {
        showToast(`Gagal migrasi: ${err.message}`, 'error');
        migrateBtn.disabled = false;
        migrateBtn.textContent = 'Simpan Progress Lokal ke Akun Saya';
      }
    };
  }

  document.querySelectorAll('[data-new-mode]').forEach((btn) => {
    btn.onclick = async () => {
      const proj = createNewProject(btn.dataset.newMode);
      await persistProject(proj);
      state.projects = await loadAllProjects();
      state.project = proj;
      state.activeNav = 'identity';
      state.view = 'workspace';
      render();
      showToast(`Draft ${DOCUMENT_MODES[proj.mode].label} siap digunakan!`, 'success');
    };
  });

  document.querySelectorAll('[data-open-proj]').forEach((btn) => {
    btn.onclick = async () => {
      const proj = state.projects.find((x) => x.id === btn.dataset.openProj) || (await getProject(btn.dataset.openProj));
      if (!proj) return;
      if (humanizeLegacyTokensInProject(proj)) {
        await persistProject(proj);
      }
      state.project = proj;
      state.activeNav = 'identity';
      state.view = 'workspace';
      render();
    };
  });

  document.querySelectorAll('[data-backup-proj]').forEach((btn) => {
    btn.onclick = async () => {
      const proj = state.projects.find((x) => x.id === btn.dataset.backupProj) || (await getProject(btn.dataset.backupProj));
      if (proj) exportProjectJson(proj);
    };
  });

  document.querySelectorAll('[data-del-proj]').forEach((btn) => {
    btn.onclick = async () => {
      if (!confirm('Hapus draft skripsi ini secara permanen?')) return;
      await removeProject(btn.dataset.delProj);
      state.projects = await loadAllProjects();
      render();
      showToast('Draft dihapus.', 'info');
    };
  });

  const impDocx = document.getElementById('import-docx-input');
  if (impDocx) {
    impDocx.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.name.toLowerCase().endsWith('.docx')) {
        showToast('Harap pilih file Microsoft Word (.docx).', 'warning');
        impDocx.value = '';
        return;
      }
      if (file.size > 4.4 * 1024 * 1024) {
        showToast('Ukuran file maksimal ~4.4 MB agar bisa diproses server. Kompres gambar di Word dulu jika terlalu besar.', 'warning');
        impDocx.value = '';
        return;
      }
      showToast('Membaca struktur Word (.docx): Bab, Tabel, Gambar, Paragraf...', 'info');
      try {
        const res = await fetch('/api/import-docx', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'X-Filename': encodeURIComponent(file.name),
          },
          body: file,
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.project) {
          throw new Error(data.error || `Server error (${res.status})`);
        }
        const proj = data.project;
        const s = data.summary || {};
        await persistProject(proj);
        state.projects = await loadAllProjects();
        state.project = proj;
        state.activeNav = proj.chapters?.[0]?.sections?.[0]?.id || proj.chapters?.[0]?.id || 'identity';
        state.view = 'workspace';
        render();
        showToast(
          `✓ Import Word berhasil! Terdeteksi: ${s.chapters || 0} Bab, ${s.sections || 0} Sub-bab, ${s.paragraphs || 0} Paragraf, ${s.lists || 0} Daftar, ${s.tables || 0} Tabel, ${s.figures || 0} Gambar, ${s.references || 0} Referensi.`,
          'success'
        );
      } catch (err) {
        showToast(err.message || 'Gagal membaca file .docx', 'error');
      }
      impDocx.value = '';
    };
  }

  const imp = document.getElementById('import-json-input');
  if (imp) {
    imp.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const parsed = JSON.parse(await file.text());
        const itemsToImport =
          parsed.bundleType === 'skripsiformat-backup-all' && Array.isArray(parsed.projects)
            ? parsed.projects
            : parsed.metadata && parsed.chapters
            ? [parsed]
            : null;
        if (!itemsToImport || !itemsToImport.length) throw new Error('Format JSON backup tidak valid');

        for (const item of itemsToImport) {
          if (!item.id) item.id = uid('proj');
          humanizeLegacyTokensInProject(item);
          await persistProject(item);
        }
        state.projects = await loadAllProjects();
        render();
        showToast(
          `${itemsToImport.length} draft berhasil di-import${state.user ? ' & disimpan ke akun Cloud Anda' : ''}!`,
          'success'
        );
      } catch (err) {
        showToast(err.message || 'Gagal import JSON', 'error');
      }
    };
  }
}

function bindWorkspaceEvents() {
  const p = state.project;

  // Top bar
  const backBtn = document.getElementById('btn-back-dash');
  if (backBtn) {
    backBtn.onclick = async () => {
      await persistProject(p);
      state.projects = await loadAllProjects();
      state.view = 'dashboard';
      render();
    };
  }

  const upgBtn = document.getElementById('btn-upgrade-skripsi');
  if (upgBtn) {
    upgBtn.onclick = () => {
      if (!confirm('Lanjutkan Proposal ini menjadi Skripsi Full (menambahkan BAB IV–V & Pernyataan Bebas Plagiarisme)? BAB I–III Anda tetap utuh.')) return;
      p.mode = 'skripsi';
      const fullChaps = createDefaultChapters('skripsi');
      if (p.chapters.length < 4) p.chapters.push(fullChaps[3]);
      if (p.chapters.length < 5) p.chapters.push(fullChaps[4]);
      if (p.metadata.advisors.length < 2) {
        p.metadata.advisors = [
          { role: 'Pembimbing I', name: p.metadata.advisors[0]?.name || 'Nama Pembimbing I, M.Pd.', nip: p.metadata.advisors[0]?.nip || '' },
          { role: 'Pembimbing II', name: 'Nama Pembimbing II, M.Pd.', nip: '' },
        ];
      }
      scheduleSave();
      render();
      showToast('Berhasil upgrade ke Skripsi Full (BAB I–V)!', 'success');
    };
  }

  const snapBtn = document.getElementById('btn-open-snapshots');
  if (snapBtn) snapBtn.onclick = openSnapshotsModal;
  const expBtn = document.getElementById('btn-open-export');
  if (expBtn) expBtn.onclick = openExportModal;
  const autoItBtn = document.getElementById('btn-toggle-auto-italic');
  if (autoItBtn) {
    autoItBtn.onclick = () => {
      p.format.autoItalicForeign = p.format.autoItalicForeign === false ? true : false;
      scheduleSave();
      render();
      showToast(`Auto-Italic Bahasa Asing: ${p.format.autoItalicForeign ? 'AKTIF' : 'NONAKTIF'}`, 'info');
    };
  }
  const chkAutoIt = document.getElementById('chk-auto-italic-foreign');
  if (chkAutoIt) {
    chkAutoIt.onchange = () => {
      p.format.autoItalicForeign = chkAutoIt.checked;
      scheduleSave();
      render();
    };
  }
  const customForeignIn = document.getElementById('input-custom-foreign-terms');
  if (customForeignIn) {
    customForeignIn.oninput = () => {
      p.format.customForeignTerms = customForeignIn.value.split(',').map((s) => s.trim()).filter(Boolean);
      scheduleSave();
    };
  }

  // Navigation
  document.querySelectorAll('[data-nav]').forEach((el) => {
    el.onclick = () => {
      state.activeNav = el.dataset.nav;
      render();
    };
  });

  // Right tabs
  document.querySelectorAll('[data-rtab]').forEach((el) => {
    el.onclick = () => {
      state.rightTab = el.dataset.rtab;
      render();
    };
  });

  // Quick add/delete sub-bab
  document.querySelectorAll('[data-quick-add-sec]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const chap = p.chapters.find((c) => c.id === btn.dataset.quickAddSec);
      if (!chap) return;
      const newSec = { id: uid('sec'), title: 'Sub-bab Baru', level: 2, blocks: [{ id: uid('blk'), type: 'paragraph', text: '' }], children: [] };
      chap.sections.push(newSec);
      state.activeNav = newSec.id;
      scheduleSave();
      render();
    };
  });

  document.querySelectorAll('[data-del-sec]').forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const found = findNodeById(p, btn.dataset.delSec);
      if (!found || found.kind !== 'section') return;
      if (!confirm(`Hapus sub-bab "${found.node.title}"?`)) return;
      found.parentArr.splice(found.index, 1);
      if (state.activeNav === found.node.id) state.activeNav = found.chapter.id;
      scheduleSave();
      render();
    };
  });

  const addChildBtn = document.getElementById('btn-add-child-section');
  if (addChildBtn) {
    addChildBtn.onclick = () => {
      const found = findNodeById(p, state.activeNav);
      if (!found) return;
      const lvl = found.kind === 'chapter' ? 2 : Math.min(4, (found.node.level || 2) + 1);
      const newSec = { id: uid('sec'), title: 'Sub-bab Baru', level: lvl, blocks: [{ id: uid('blk'), type: 'paragraph', text: '' }], children: [] };
      if (found.kind === 'chapter') found.node.sections.push(newSec);
      else found.node.children.push(newSec);
      state.activeNav = newSec.id;
      scheduleSave();
      render();
    };
  }

  // Identity bindings
  document.querySelectorAll('[data-meta]').forEach((el) => {
    el.oninput = () => {
      p.metadata[el.dataset.meta] = el.value;
      scheduleSave();
    };
  });
  document.querySelectorAll('[data-advisor-idx]').forEach((el) => {
    el.oninput = () => {
      p.metadata.advisors[Number(el.dataset.advisorIdx)][el.dataset.advisorField] = el.value;
      scheduleSave();
    };
  });
  document.querySelectorAll('[data-kaprodi]').forEach((el) => {
    el.oninput = () => {
      p.metadata.headOfProgram[el.dataset.kaprodi] = el.value;
      scheduleSave();
    };
  });
  const addAdv = document.getElementById('btn-add-advisor');
  if (addAdv) {
    addAdv.onclick = () => {
      p.metadata.advisors.push({ role: `Pembimbing ${p.metadata.advisors.length + 1}`, name: '', nip: '' });
      scheduleSave();
      render();
    };
  }
  const logoIn = document.getElementById('logo-upload-input');
  if (logoIn) {
    logoIn.onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        p.metadata.logoDataUrl = reader.result;
        scheduleSave();
        render();
      };
      reader.readAsDataURL(file);
    };
  }
  const resetLogo = document.getElementById('btn-reset-logo');
  if (resetLogo) {
    resetLogo.onclick = () => {
      p.metadata.logoDataUrl = '';
      scheduleSave();
      render();
    };
  }

  // Preface & Abstract & Abbreviations
  const kpIn = document.getElementById('input-kata-pengantar');
  if (kpIn) kpIn.oninput = () => { p.frontMatter.kataPengantar = kpIn.value; scheduleSave(); };
  const fillKp = document.getElementById('btn-fill-preface-tpl');
  if (fillKp) {
    fillKp.onclick = () => {
      p.frontMatter.kataPengantar = generateKataPengantarTemplate({ ...p.metadata, mode: p.mode });
      scheduleSave();
      render();
      showToast('Template Kata Pengantar UPI berhasil diisi!', 'success');
    };
  }

  const absId = document.getElementById('input-abstrak-id');
  if (absId) absId.oninput = () => { p.frontMatter.abstrakId = absId.value; scheduleSave(); };
  const absEn = document.getElementById('input-abstrak-en');
  if (absEn) absEn.oninput = () => { p.frontMatter.abstrakEn = absEn.value; scheduleSave(); };
  const kwId = document.getElementById('input-kw-id');
  if (kwId) kwId.oninput = () => { p.frontMatter.keywordsId = kwId.value.split(',').map((s) => s.trim()).filter(Boolean); scheduleSave(); };
  const kwEn = document.getElementById('input-kw-en');
  if (kwEn) kwEn.oninput = () => { p.frontMatter.keywordsEn = kwEn.value.split(',').map((s) => s.trim()).filter(Boolean); scheduleSave(); };

  const addAbbr = document.getElementById('btn-add-abbr');
  if (addAbbr) {
    addAbbr.onclick = () => {
      p.frontMatter.abbreviations.push({ short: '', full: '' });
      scheduleSave();
      render();
    };
  }
  document.querySelectorAll('[data-abbr-idx]').forEach((el) => {
    el.oninput = () => {
      p.frontMatter.abbreviations[Number(el.dataset.abbrIdx)][el.dataset.abbrField] = el.value;
      scheduleSave();
    };
  });
  document.querySelectorAll('[data-del-abbr]').forEach((btn) => {
    btn.onclick = () => {
      p.frontMatter.abbreviations.splice(Number(btn.dataset.delAbbr), 1);
      scheduleSave();
      render();
    };
  });

  // Active chapter/section/appendix title
  const titleIn = document.getElementById('input-active-node-title');
  if (titleIn) {
    titleIn.oninput = () => {
      if (state.activeNav.startsWith('app:')) {
        const app = p.appendices.find((a) => a.id === state.activeNav.slice(4));
        if (app) app.title = titleIn.value;
      } else {
        const found = findNodeById(p, state.activeNav);
        if (found) found.node.title = titleIn.value;
      }
      scheduleSave();
    };
  }

  // Block Editor actions
  const blocks = getActiveBlocksArray();
  if (blocks) {
    document.querySelectorAll('[data-add-blk]').forEach((btn) => {
      btn.onclick = () => {
        const t = btn.dataset.addBlk;
        const nb = { id: uid('blk'), type: t };
        if (t === 'paragraph' || t === 'blockquote') nb.text = '';
        else if (t === 'list') { nb.listStyle = 'ordered'; nb.listStart = 1; nb.listItems = [{ text: '', detail: '', showDetail: false }]; }
        else if (t === 'table') nb.tableData = { caption: 'Judul Tabel', headers: ['No', 'Aspek', 'Keterangan'], rows: [['1', '', '']] };
        else if (t === 'figure') nb.figureData = { caption: 'Keterangan Gambar', source: '', imageDataUrl: '', widthPercent: 80 };
        else if (t === 'equation') nb.equationLatex = '\\bar{x} = \\frac{\\sum x_i}{n}';
        blocks.push(nb);
        scheduleSave();
        render();
      };
    });

    document.querySelectorAll('[data-blk-text]').forEach((ta) => {
      const bid = ta.dataset.blkText;
      const saveCaret = () => {
        state.caretMap[bid] = { start: ta.selectionStart, end: ta.selectionEnd };
      };
      ta.addEventListener('keyup', saveCaret);
      ta.addEventListener('click', saveCaret);
      ta.addEventListener('select', saveCaret);
      ta.addEventListener('blur', saveCaret);
      ta.oninput = () => {
        saveCaret();
        const blk = blocks.find((b) => b.id === bid);
        if (blk) { blk.text = ta.value; scheduleSave(); }
      };
      // Smart Paste Cleanup
      ta.addEventListener('paste', (e) => {
        const plain = e.clipboardData?.getData('text/plain');
        if (!plain) return;
        e.preventDefault();
        const cleaned = plain
          .replace(/\r\n/g, '\n')
          .replace(/[ \t]{2,}/g, ' ')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        ta.value = ta.value.slice(0, start) + cleaned + ta.value.slice(end);
        const blk = blocks.find((b) => b.id === ta.dataset.blkText);
        if (blk) { blk.text = ta.value; scheduleSave(); }
      });
    });

    document.querySelectorAll('[data-fmt-wrap]').forEach((btn) => {
      btn.onclick = () => {
        const targetKey = btn.dataset.fmtTarget || btn.dataset.blkId;
        const target = resolveTextTarget(targetKey);
        if (!target) return;
        const ta = target.getEl();
        if (!ta) return;
        const marker = btn.dataset.fmtWrap === 'bold' ? '**' : '*';
        const caret = state.caretMap[target.key];
        const s = typeof ta.selectionStart === 'number' ? ta.selectionStart : (caret?.start ?? ta.value.length);
        const e = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : (caret?.end ?? s);
        const sel = ta.value.slice(s, e) || 'teks';
        const nextVal = ta.value.slice(0, s) + marker + sel + marker + ta.value.slice(e);
        const nextPos = s + marker.length + sel.length + marker.length;
        ta.value = nextVal;
        target.set(nextVal);
        state.caretMap[target.key] = { start: nextPos, end: nextPos };
        ta.focus({ preventScroll: true });
        ta.setSelectionRange(nextPos, nextPos);
        scheduleSave();
      };
    });

    document.querySelectorAll('[data-open-cite]').forEach((btn) => {
      btn.onclick = () => openInsertCitationModal(btn.dataset.openCite, 'text');
    });
    document.querySelectorAll('[data-open-fig-cite]').forEach((btn) => {
      btn.onclick = () => openInsertCitationModal(btn.dataset.openFigCite, 'figureSource');
    });
    document.querySelectorAll('[data-open-xref]').forEach((btn) => {
      btn.onclick = () => openInsertXrefModal(btn.dataset.openXref);
    });
    document.querySelectorAll('[data-open-math]').forEach((btn) => {
      btn.onclick = () => openInsertMathModal(btn.dataset.openMath);
    });

    const ensureNormalizedListItems = (blk) => {
      if (!Array.isArray(blk.listItems) || !blk.listItems.length) {
        blk.listItems = [{ text: '', detail: '', showDetail: false }];
        return blk.listItems;
      }
      blk.listItems = blk.listItems.map((it) =>
        typeof it === 'string'
          ? { text: it, detail: '', showDetail: false }
          : { text: it?.text || '', detail: it?.detail || '', showDetail: Boolean(it?.showDetail || (it?.detail && it.detail.trim())) }
      );
      return blk.listItems;
    };

    document.querySelectorAll('[data-blk-liststyle]').forEach((sel) => {
      sel.onchange = () => {
        const blk = blocks.find((b) => b.id === sel.dataset.blkListstyle);
        if (blk) { blk.listStyle = sel.value; scheduleSave(); render(); }
      };
    });
    document.querySelectorAll('[data-blk-liststart]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.blkListstart);
        if (blk) { blk.listStart = Math.max(1, Number(inp.value) || 1); scheduleSave(); }
      };
      inp.onchange = () => render();
    });
    document.querySelectorAll('[data-list-item-text]').forEach((inp) => {
      inp.oninput = () => {
        const [bid, idxStr] = inp.dataset.listItemText.split(':');
        const blk = blocks.find((b) => b.id === bid);
        if (!blk) return;
        const items = ensureNormalizedListItems(blk);
        const idx = Number(idxStr);
        if (items[idx]) { items[idx].text = inp.value; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-list-item-detail]').forEach((ta) => {
      const targetKey = `list-detail:${ta.dataset.listItemDetail}`;
      const saveCaret = () => {
        state.caretMap[targetKey] = { start: ta.selectionStart, end: ta.selectionEnd };
      };
      ta.addEventListener('keyup', saveCaret);
      ta.addEventListener('click', saveCaret);
      ta.addEventListener('select', saveCaret);
      ta.addEventListener('blur', saveCaret);
      ta.oninput = () => {
        saveCaret();
        const [bid, idxStr] = ta.dataset.listItemDetail.split(':');
        const blk = blocks.find((b) => b.id === bid);
        if (!blk) return;
        const items = ensureNormalizedListItems(blk);
        const idx = Number(idxStr);
        if (items[idx]) { items[idx].detail = ta.value; items[idx].showDetail = true; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-list-toggle-detail]').forEach((btn) => {
      btn.onclick = () => {
        const [bid, idxStr] = btn.dataset.listToggleDetail.split(':');
        const blk = blocks.find((b) => b.id === bid);
        if (!blk) return;
        const items = ensureNormalizedListItems(blk);
        const idx = Number(idxStr);
        if (!items[idx]) return;
        if (items[idx].showDetail || (items[idx].detail && items[idx].detail.trim())) {
          items[idx].showDetail = false;
          items[idx].detail = '';
        } else {
          items[idx].showDetail = true;
        }
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-list-add-item]').forEach((btn) => {
      btn.onclick = () => {
        const blk = blocks.find((b) => b.id === btn.dataset.listAddItem);
        if (!blk) return;
        const items = ensureNormalizedListItems(blk);
        items.push({ text: '', detail: '', showDetail: false });
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-list-del-item]').forEach((btn) => {
      btn.onclick = () => {
        const [bid, idxStr] = btn.dataset.listDelItem.split(':');
        const blk = blocks.find((b) => b.id === bid);
        if (!blk) return;
        const items = ensureNormalizedListItems(blk);
        if (items.length <= 1) return;
        items.splice(Number(idxStr), 1);
        scheduleSave();
        render();
      };
    });

    document.querySelectorAll('[data-blk-eq]').forEach((inp) => {
      inp.oninput = () => {
        const bid = inp.dataset.blkEq;
        const blk = blocks.find((b) => b.id === bid);
        if (blk) {
          blk.equationLatex = inp.value;
          const prevBox = document.getElementById(`eq-preview-${bid}`);
          if (prevBox) {
            const latex = plainMathToLatex(inp.value);
            if (latex && window.katex) {
              try {
                prevBox.innerHTML = window.katex.renderToString(latex, { throwOnError: false, displayMode: true });
                prevBox.classList.remove('hidden');
              } catch (_) {}
            } else if (!latex) {
              prevBox.innerHTML = '';
              prevBox.classList.add('hidden');
            }
          }
          scheduleSave();
        }
      };
    });

    // Table controls
    document.querySelectorAll('[data-tbl-caption]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.tblCaption);
        if (blk) { blk.tableData.caption = inp.value; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-tbl-h]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.tblId);
        if (blk) { blk.tableData.headers[Number(inp.dataset.tblH)] = inp.value; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-tbl-r]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.tblId);
        if (blk) { blk.tableData.rows[Number(inp.dataset.tblR)][Number(inp.dataset.tblC)] = inp.value; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-tbl-addrow]').forEach((btn) => {
      btn.onclick = () => {
        const blk = blocks.find((b) => b.id === btn.dataset.tblAddrow);
        if (!blk) return;
        blk.tableData.rows.push(new Array(blk.tableData.headers.length).fill(''));
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-addcol]').forEach((btn) => {
      btn.onclick = () => {
        const blk = blocks.find((b) => b.id === btn.dataset.tblAddcol);
        if (!blk) return;
        blk.tableData.headers.push(`Kolom ${blk.tableData.headers.length + 1}`);
        blk.tableData.rows.forEach((r) => r.push(''));
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-delrow]').forEach((btn) => {
      btn.onclick = () => {
        const [bid, ri] = btn.dataset.tblDelrow.split(':');
        const blk = blocks.find((b) => b.id === bid);
        if (!blk || (blk.tableData.rows || []).length <= 1) return;
        blk.tableData.rows.splice(Number(ri), 1);
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-delrow-last]').forEach((btn) => {
      btn.onclick = () => {
        const blk = blocks.find((b) => b.id === btn.dataset.tblDelrowLast);
        if (!blk || (blk.tableData.rows || []).length <= 1) return;
        blk.tableData.rows.pop();
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-delcol]').forEach((btn) => {
      btn.onclick = () => {
        const [bid, ciStr] = btn.dataset.tblDelcol.split(':');
        const blk = blocks.find((b) => b.id === bid);
        if (!blk || (blk.tableData.headers || []).length <= 1) return;
        const ci = Number(ciStr);
        blk.tableData.headers.splice(ci, 1);
        (blk.tableData.rows || []).forEach((r) => r.splice(ci, 1));
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-delcol-last]').forEach((btn) => {
      btn.onclick = () => {
        const blk = blocks.find((b) => b.id === btn.dataset.tblDelcolLast);
        if (!blk || (blk.tableData.headers || []).length <= 1) return;
        blk.tableData.headers.pop();
        (blk.tableData.rows || []).forEach((r) => r.pop());
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-paste]').forEach((btn) => {
      btn.onclick = () => {
        const raw = prompt('Tempel data tabel yang disalin dari Excel / Google Sheets (dipisahkan Tab):');
        if (!raw) return;
        const lines = raw.trim().split(/\r?\n/).map((l) => l.split('\t'));
        const blk = blocks.find((b) => b.id === btn.dataset.tblPaste);
        if (blk && lines.length) {
          blk.tableData.headers = lines[0];
          blk.tableData.rows = lines.slice(1).length ? lines.slice(1) : [new Array(lines[0].length).fill('')];
          scheduleSave();
          render();
          showToast('Data tabel dari Excel berhasil di-import!', 'success');
        }
      };
    });
    document.querySelectorAll('[data-tbl-toggle-note]').forEach((btn) => {
      btn.onclick = () => {
        const blk = blocks.find((b) => b.id === btn.dataset.tblToggleNote);
        if (!blk || !blk.tableData) return;
        if (blk.tableData.showNote || (blk.tableData.note && blk.tableData.note.trim())) {
          blk.tableData.showNote = false;
          blk.tableData.note = '';
        } else {
          blk.tableData.showNote = true;
        }
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-tbl-note]').forEach((ta) => {
      const targetKey = `tbl-note:${ta.dataset.tblNote}`;
      const saveCaret = () => {
        state.caretMap[targetKey] = { start: ta.selectionStart, end: ta.selectionEnd };
      };
      ta.addEventListener('keyup', saveCaret);
      ta.addEventListener('click', saveCaret);
      ta.addEventListener('select', saveCaret);
      ta.addEventListener('blur', saveCaret);
      ta.oninput = () => {
        saveCaret();
        const blk = blocks.find((b) => b.id === ta.dataset.tblNote);
        if (blk && blk.tableData) {
          blk.tableData.note = ta.value;
          blk.tableData.showNote = true;
          scheduleSave();
        }
      };
    });

    // Figure controls
    document.querySelectorAll('[data-fig-upload]').forEach((inp) => {
      inp.onchange = (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          const blk = blocks.find((b) => b.id === inp.dataset.figUpload);
          if (blk) {
            blk.figureData.imageDataUrl = reader.result;
            scheduleSave();
            render();
          }
        };
        reader.readAsDataURL(file);
      };
    });
    document.querySelectorAll('[data-fig-caption]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.figCaption);
        if (blk) { blk.figureData.caption = inp.value; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-fig-source]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.figSource);
        if (blk) { blk.figureData.source = inp.value; scheduleSave(); }
      };
    });
    document.querySelectorAll('[data-fig-width]').forEach((inp) => {
      inp.oninput = () => {
        const blk = blocks.find((b) => b.id === inp.dataset.figWidth);
        if (blk) { blk.figureData.widthPercent = Number(inp.value); scheduleSave(); }
      };
    });

    // Move & Delete block
    document.querySelectorAll('[data-blk-move]').forEach((btn) => {
      btn.onclick = () => {
        const [bid, dir] = btn.dataset.blkMove.split(':');
        const idx = blocks.findIndex((b) => b.id === bid);
        const target = idx + Number(dir);
        if (idx < 0 || target < 0 || target >= blocks.length) return;
        [blocks[idx], blocks[target]] = [blocks[target], blocks[idx]];
        scheduleSave();
        render();
      };
    });
    document.querySelectorAll('[data-blk-del]').forEach((btn) => {
      btn.onclick = () => {
        const idx = blocks.findIndex((b) => b.id === btn.dataset.blkDel);
        if (idx >= 0) { blocks.splice(idx, 1); scheduleSave(); render(); }
      };
    });
  }

  // References Manual + DOI + BibTeX
  document.querySelectorAll('[data-ref-field]').forEach((el) => {
    const handler = () => {
      state.draftRef[el.dataset.refField] = el.value;
      if (el.dataset.refField === 'type') render();
      else {
        const prev = document.getElementById('live-apa-preview');
        if (prev) prev.innerHTML = formatApaUpiHtml(state.draftRef);
      }
    };
    el.oninput = handler;
    el.onchange = handler;
  });
  document.querySelectorAll('[data-ref-auth-idx]').forEach((el) => {
    const handler = () => {
      const idx = Number(el.dataset.refAuthIdx);
      const field = el.dataset.refAuthF;
      state.draftRef.authors[idx][field] = el.type === 'checkbox' ? el.checked : el.value;
      if (field === 'isInstitution') render();
      else {
        const prev = document.getElementById('live-apa-preview');
        if (prev) prev.innerHTML = formatApaUpiHtml(state.draftRef);
      }
    };
    el.oninput = handler;
    el.onchange = handler;
  });
  const addRefAuth = document.getElementById('btn-add-ref-author');
  if (addRefAuth) {
    addRefAuth.onclick = () => {
      state.draftRef.authors.push({ firstName: '', lastName: '', isInstitution: false });
      render();
    };
  }
  document.querySelectorAll('[data-del-ref-auth]').forEach((btn) => {
    btn.onclick = () => {
      state.draftRef.authors.splice(Number(btn.dataset.delRefAuth), 1);
      render();
    };
  });
  const saveRefBtn = document.getElementById('btn-save-ref');
  if (saveRefBtn) {
    saveRefBtn.onclick = () => {
      if (!state.draftRef.title.trim()) {
        showToast('Judul referensi wajib diisi.', 'warning');
        return;
      }
      if (state.draftRef.id) {
        const idx = p.references.findIndex((r) => r.id === state.draftRef.id);
        if (idx >= 0) p.references[idx] = JSON.parse(JSON.stringify(state.draftRef));
      } else {
        const item = JSON.parse(JSON.stringify(state.draftRef));
        item.id = uid('ref');
        p.references.push(item);
      }
      state.draftRef = createEmptyRef();
      scheduleSave();
      render();
      showToast('Referensi tersimpan & otomatis diurutkan A–Z!', 'success');
    };
  }
  const cancelEditRef = document.getElementById('btn-cancel-edit-ref');
  if (cancelEditRef) cancelEditRef.onclick = () => { state.draftRef = createEmptyRef(); render(); };
  document.querySelectorAll('[data-edit-ref]').forEach((btn) => {
    btn.onclick = () => {
      const found = p.references.find((r) => r.id === btn.dataset.editRef);
      if (found) { state.draftRef = JSON.parse(JSON.stringify(found)); render(); }
    };
  });
  document.querySelectorAll('[data-del-ref]').forEach((btn) => {
    btn.onclick = () => {
      p.references = p.references.filter((r) => r.id !== btn.dataset.delRef);
      scheduleSave();
      render();
    };
  });
  const doiBtn = document.getElementById('btn-fetch-doi');
  if (doiBtn) {
    doiBtn.onclick = async () => {
      const doiVal = document.getElementById('input-doi-lookup').value.trim();
      if (!doiVal) return;
      doiBtn.disabled = true;
      doiBtn.textContent = 'Mencari...';
      try {
        const item = await fetchDoiMetadata(doiVal);
        state.draftRef = { ...createEmptyRef(), ...item };
        render();
        showToast('Metadata DOI ditemukan! Cek form lalu klik Simpan.', 'success');
      } catch (err) {
        showToast(err.message, 'warning');
        doiBtn.disabled = false;
        doiBtn.textContent = 'Cari DOI';
      }
    };
  }
  const expRisBtn = document.getElementById('btn-export-ris');
  if (expRisBtn) {
    expRisBtn.onclick = () => {
      if (!(p.references || []).length) {
        showToast('Daftar Pustaka masih kosong.', 'warning');
        return;
      }
      const risText = exportReferencesToRIS(p.references);
      const blob = new Blob([risText], { type: 'application/x-research-info-systems' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Referensi_Mendeley_${(p.metadata?.authorName || 'Skripsi').replace(/[^a-z0-9]/gi, '_')}.ris`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('File .ris siap di-import ke Mendeley (Add New → Import Library → RIS)!', 'success');
    };
  }
  const bibIn = document.getElementById('bib-upload-input');
  if (bibIn) {
    bibIn.onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const items = parseMendeleyFile(file.name, await file.text());
        if (!items.length) {
          showToast('Tidak ada referensi valid ditemukan di file tersebut.', 'warning');
          return;
        }
        // Auto-deduplicate by normalized title + year so re-importing from Mendeley never duplicates!
        const existingKeys = new Set(
          (p.references || []).map((r) => `${(r.title || '').trim().toLowerCase()}|${(r.year || '').trim()}`)
        );
        const fresh = items.filter((it) => {
          const k = `${(it.title || '').trim().toLowerCase()}|${(it.year || '').trim()}`;
          if (existingKeys.has(k)) return false;
          existingKeys.add(k);
          return true;
        });
        p.references.push(...fresh);
        scheduleSave();
        render();
        const skipped = items.length - fresh.length;
        showToast(
          `Import Mendeley selesai: +${fresh.length} referensi baru${skipped ? ` (${skipped} duplikat dilewati)` : ''}!`,
          'success'
        );
      } catch (err) {
        showToast(`Gagal membaca file: ${err.message}`, 'error');
      }
    };
  }

  // Appendices
  const addApp = document.getElementById('btn-add-appendix');
  if (addApp) {
    addApp.onclick = () => {
      const na = { id: uid('app'), title: 'Lampiran Baru', blocks: [{ id: uid('blk'), type: 'paragraph', text: '' }] };
      p.appendices.push(na);
      state.activeNav = `app:${na.id}`;
      scheduleSave();
      render();
    };
  }
  const addAiLog = document.getElementById('btn-add-ai-logbook');
  if (addAiLog) {
    addAiLog.onclick = () => {
      const logApp = createAiLogbookAppendix();
      p.appendices.push(logApp);
      state.activeNav = `app:${logApp.id}`;
      scheduleSave();
      render();
      showToast('Template Logbook AI UPI 2024 ditambahkan!', 'success');
    };
  }
  document.querySelectorAll('[data-open-app]').forEach((btn) => {
    btn.onclick = () => { state.activeNav = `app:${btn.dataset.openApp}`; render(); };
  });
  document.querySelectorAll('[data-del-app]').forEach((btn) => {
    btn.onclick = () => {
      p.appendices = p.appendices.filter((a) => a.id !== btn.dataset.delApp);
      scheduleSave();
      render();
    };
  });

  // Format Settings
  document.querySelectorAll('[data-fmt-margin]').forEach((el) => {
    el.oninput = () => { p.format.marginsCm[el.dataset.fmtMargin] = Number(el.value) || 3; scheduleSave(); };
  });
  document.querySelectorAll('[data-fmt-field]').forEach((el) => {
    el.onchange = () => {
      const k = el.dataset.fmtField;
      p.format[k] = ['bodyFontSizePt', 'chapterTitleSizePt', 'bodyLineSpacing'].includes(k) ? Number(el.value) : el.value;
      scheduleSave();
      render();
    };
  });
  const resetFmt = document.getElementById('btn-reset-upi-format');
  if (resetFmt) {
    resetFmt.onclick = () => {
      p.format = createDefaultFormatConfig();
      scheduleSave();
      render();
      showToast('Format dikembalikan ke Standar UPI 2024.', 'success');
    };
  }

  bindRightPanelDynamic();
}

function bindRightPanelDynamic() {
  const p = state.project;
  if (!p) return;

  const zIn = document.getElementById('btn-zoom-in');
  if (zIn) zIn.onclick = () => { state.previewZoom = Math.min(1.0, +(state.previewZoom + 0.08).toFixed(2)); refreshRightPanel(); };
  const zOut = document.getElementById('btn-zoom-out');
  if (zOut) zOut.onclick = () => { state.previewZoom = Math.max(0.35, +(state.previewZoom - 0.08).toFixed(2)); refreshRightPanel(); };

  document.querySelectorAll('[data-typo-select]').forEach((cb) => {
    cb.onchange = () => {
      if (cb.checked) state.selectedTypoIds.add(cb.dataset.typoSelect);
      else state.selectedTypoIds.delete(cb.dataset.typoSelect);
      refreshRightPanel();
      bindRightPanelDynamic();
    };
  });

  const selAll = document.getElementById('btn-typo-select-all');
  if (selAll) {
    selAll.onclick = () => {
      if (state.selectedTypoIds.size === state.typoFindings.length) state.selectedTypoIds.clear();
      else state.typoFindings.forEach((f) => state.selectedTypoIds.add(f.id));
      refreshRightPanel();
      bindRightPanelDynamic();
    };
  }

  const batchBtn = document.getElementById('btn-typo-batch-approve');
  if (batchBtn) {
    batchBtn.onclick = () => {
      // Apply from end to start per block to preserve indices
      const chosen = state.typoFindings
        .filter((f) => state.selectedTypoIds.has(f.id))
        .sort((a, b) => b.index - a.index);
      chosen.forEach((f) => applyFindingToProject(p, f));
      state.selectedTypoIds.clear();
      scheduleSave();
      render();
      showToast(`${chosen.length} koreksi diterapkan atas persetujuan Anda.`, 'success');
    };
  }

  document.querySelectorAll('[data-typo-approve]').forEach((btn) => {
    btn.onclick = () => {
      const f = state.typoFindings.find((x) => x.id === btn.dataset.typoApprove);
      if (!f) return;
      applyFindingToProject(p, f);
      state.selectedTypoIds.delete(f.id);
      scheduleSave();
      render();
      showToast(`Diubah: "${f.original}" → "${f.suggestion}"`, 'success');
    };
  });

  document.querySelectorAll('[data-typo-reject]').forEach((btn) => {
    btn.onclick = () => {
      const fid = btn.dataset.typoReject;
      if (!p.proofreading) p.proofreading = { customDictionary: [], ignoredFindingIds: [] };
      p.proofreading.ignoredFindingIds.push(fid);
      state.selectedTypoIds.delete(fid);
      scheduleSave();
      render();
      showToast('Saran ditolak & tidak akan ditampilkan lagi.', 'info');
    };
  });

  document.querySelectorAll('[data-typo-dict]').forEach((btn) => {
    btn.onclick = () => {
      const word = btn.dataset.typoDict;
      if (!p.proofreading) p.proofreading = { customDictionary: [], ignoredFindingIds: [] };
      if (!p.proofreading.customDictionary.includes(word)) p.proofreading.customDictionary.push(word);
      scheduleSave();
      render();
      showToast(`"${word}" ditambahkan ke Kamus Saya.`, 'success');
    };
  });
}

function render() {
  const app = document.getElementById('app');
  // Preserve scroll positions across re-renders so editor & A4 preview never jump to top!
  const asideScroll = app.querySelector('aside')?.scrollTop ?? 0;
  const mainScroll = app.querySelector('main')?.scrollTop ?? 0;
  const previewScroll = app.querySelector('#print-preview-area')?.scrollTop ?? 0;

  if (state.view === 'dashboard' || !state.project) {
    app.innerHTML = renderDashboard();
    bindDashboardEvents();
  } else {
    app.innerHTML = renderWorkspace();
    bindWorkspaceEvents();
    const newAside = app.querySelector('aside');
    const newMain = app.querySelector('main');
    const newPrev = app.querySelector('#print-preview-area');
    if (newAside) newAside.scrollTop = asideScroll;
    if (newMain) newMain.scrollTop = mainScroll;
    if (newPrev) newPrev.scrollTop = previewScroll;
  }
  refreshIcons();
}

async function init() {
  const cloudInfo = await initCloud(async (user) => {
    state.user = user;
    if (state.view === 'dashboard') {
      state.projects = await loadAllProjects();
      render();
    }
  });
  state.cloudConfigured = cloudInfo.configured;
  state.user = cloudInfo.user;
  state.projects = await loadAllProjects();
  render();
}

init();
