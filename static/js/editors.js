// Editor Views for SkripsiFormat: Identity, Front Matter, Block Editor, References (Manual + DOI/BibTeX), Appendices, Format Settings

import { DOCUMENT_MODES, UPI_FACULTIES } from './presets.js';
import { computeDocumentIndex, countWords } from './numbering.js';
import { REFERENCE_TYPES, formatApaUpiHtml, sortReferencesApa } from './citation.js';
import { plainMathToLatex } from './mathHelper.js';

export function esc(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderIdentityEditor(project) {
  const m = project.metadata;
  const univWarn = /^upi$/i.test((m.university || '').trim()) || /indonesian education university/i.test(m.university || '');
  const logoSrc = m.logoDataUrl || '/assets/logo-upi.png';

  const advisorCards = (m.advisors || [])
    .map(
      (adv, idx) => `
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200">
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Peran</label>
          <input type="text" data-advisor-idx="${idx}" data-advisor-field="role" value="${esc(adv.role)}" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none" />
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">Nama Lengkap & Gelar</label>
          <input type="text" data-advisor-idx="${idx}" data-advisor-field="name" value="${esc(adv.name)}" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none" />
        </div>
        <div>
          <label class="block text-xs font-medium text-slate-600 mb-1">NIP</label>
          <input type="text" data-advisor-idx="${idx}" data-advisor-field="nip" value="${esc(adv.nip)}" class="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none" />
        </div>
      </div>`
    )
    .join('');

  return `
    <div class="space-y-6">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Identitas Karya Ilmiah</h2>
          <p class="text-sm text-slate-500 mt-0.5">Isi sekali—Cover, Lembar Pengesahan, dan Pernyataan Bebas Plagiarisme otomatis terbentuk sesuai Lampiran 1–4 UPI 2024.</p>
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
        <h3 class="text-sm font-semibold text-slate-800 uppercase tracking-wide">Data Utama & Afiliasi</h3>
        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Judul Penelitian</label>
          <textarea data-meta="title" rows="2" class="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none">${esc(m.title)}</textarea>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap Mahasiswa</label>
            <input type="text" data-meta="authorName" value="${esc(m.authorName)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">NIM</label>
            <input type="text" data-meta="nim" value="${esc(m.nim)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Program Studi</label>
            <input type="text" data-meta="studyProgram" value="${esc(m.studyProgram)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Bidang Gelar (setelah Sarjana/Magister/Doktor)</label>
            <input type="text" data-meta="degreeLabel" value="${esc(m.degreeLabel)}" placeholder="misal: Pendidikan / Sains / Komputer" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Fakultas / Kampus UPI di Daerah</label>
            <input type="text" list="upi-faculties-list" data-meta="facultyOrCampus" value="${esc(m.facultyOrCampus)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
            <datalist id="upi-faculties-list">
              ${UPI_FACULTIES.map((f) => `<option value="${esc(f)}"></option>`).join('')}
            </datalist>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Universitas (Afiliasi Resmi)</label>
            <input type="text" data-meta="university" value="${esc(m.university)}" class="w-full px-3.5 py-2 text-sm border ${univWarn ? 'border-rose-400 bg-rose-50' : 'border-slate-300'} rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
            ${univWarn ? `<p class="text-xs text-rose-600 mt-1">Pedoman UPI 2024 hlm. 46: Afiliasi wajib ditulis lengkap "Universitas Pendidikan Indonesia", tidak boleh disingkat "UPI".</p>` : ''}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Tahun</label>
            <input type="text" data-meta="year" value="${esc(m.year)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Kota</label>
            <input type="text" data-meta="city" value="${esc(m.city)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Tanggal Pernyataan/Pengantar</label>
            <input type="text" data-meta="dateText" value="${esc(m.dateText)}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
        </div>

        <!-- Logo Cover -->
        <div class="flex items-center gap-4 pt-2 border-t border-slate-100">
          <img src="${logoSrc}" alt="Logo" class="w-16 h-16 object-contain rounded-lg border border-slate-200 p-1 bg-white" />
          <div class="space-y-1.5">
            <div class="text-xs font-semibold text-slate-700">Logo Universitas di Cover</div>
            <div class="flex flex-wrap gap-2">
              <label class="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100">
                <i data-lucide="upload" class="w-3.5 h-3.5"></i> Ganti Logo (PNG/JPG)
                <input type="file" id="logo-upload-input" accept="image/png,image/jpeg" class="hidden" />
              </label>
              ${m.logoDataUrl ? `<button type="button" id="btn-reset-logo" class="px-3 py-1.5 text-xs font-medium text-slate-600 bg-slate-100 rounded-lg hover:bg-slate-200">Pakai Logo UPI Default</button>` : '<span class="text-xs text-emerald-700 self-center">✓ Menggunakan Logo Resmi UPI</span>'}
            </div>
          </div>
        </div>
      </div>

      <!-- Pembimbing & Kaprodi -->
      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-semibold text-slate-800 uppercase tracking-wide">Pembimbing & Ketua Program Studi</h3>
          <button type="button" id="btn-add-advisor" class="text-xs font-medium text-indigo-600 hover:text-indigo-800">+ Tambah Pembimbing</button>
        </div>
        <div class="space-y-3">${advisorCards}</div>
        <div class="pt-3 border-t border-slate-100 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Nama Ketua Program Studi</label>
            <input type="text" data-kaprodi="name" value="${esc(m.headOfProgram?.name || '')}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">NIP Ketua Program Studi</label>
            <input type="text" data-kaprodi="nip" value="${esc(m.headOfProgram?.nip || '')}" class="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
          </div>
        </div>
      </div>
    </div>`;
}

export function renderPrefaceEditor(project) {
  return `
    <div class="space-y-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Kata Pengantar</h2>
          <p class="text-sm text-slate-500">Ucapan terima kasih resmi. Pisahkan antar paragraf dengan baris kosong.</p>
        </div>
        <button type="button" id="btn-fill-preface-tpl" class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm">
          <i data-lucide="sparkles" class="w-3.5 h-3.5"></i> Isi Template Standar UPI
        </button>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <textarea id="input-kata-pengantar" rows="16" placeholder="Tuliskan kata pengantar di sini atau klik 'Isi Template Standar UPI'..." class="w-full text-sm leading-relaxed text-slate-800 outline-none resize-y">${esc(project.frontMatter.kataPengantar || '')}</textarea>
      </div>
    </div>`;
}

export function renderAbstractEditor(project) {
  const modeInfo = DOCUMENT_MODES[project.mode] || DOCUMENT_MODES.skripsi;
  const idWords = countWords(project.frontMatter.abstrakId);
  const enWords = countWords(project.frontMatter.abstrakEn);

  const badge = (n) => {
    if (n === 0) return `<span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-600">0 kata</span>`;
    if (n < modeInfo.abstractMin) return `<span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-800">${n} kata (Kurang, min ${modeInfo.abstractMin})</span>`;
    if (n > modeInfo.abstractMax) return `<span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-rose-100 text-rose-800">${n} kata (Berlebih, maks ${modeInfo.abstractMax})</span>`;
    return `<span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-emerald-100 text-emerald-800">✓ ${n} kata (Ideal ${modeInfo.abstractMin}–${modeInfo.abstractMax})</span>`;
  };

  return `
    <div class="space-y-6">
      <div>
        <h2 class="text-xl font-bold text-slate-900">Abstrak Bilingual (ID & EN)</h2>
        <p class="text-sm text-slate-500">Pedoman UPI 2024: ${modeInfo.abstractMin}–${modeInfo.abstractMax} kata, 1 spasi, mencakup tujuan, metode, hasil utama, dan simpulan.</p>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-800">ABSTRAK (Bahasa Indonesia)</h3>
          <div id="badge-abs-id">${badge(idWords)}</div>
        </div>
        <textarea id="input-abstrak-id" rows="8" placeholder="Tulis ringkasan penelitian dalam Bahasa Indonesia..." class="w-full p-3 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none">${esc(project.frontMatter.abstrakId || '')}</textarea>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Kata Kunci (pisahkan dengan koma, 3–5 frasa)</label>
          <input type="text" id="input-kw-id" value="${esc((project.frontMatter.keywordsId || []).join(', '))}" placeholder="misal: pembelajaran digital, literasi, sekolah dasar" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-sm">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-800 italic">ABSTRACT (English)</h3>
          <div id="badge-abs-en">${badge(enWords)}</div>
        </div>
        <textarea id="input-abstrak-en" rows="8" placeholder="Write the English abstract here (automatically italicized & single-spaced in .docx)..." class="w-full p-3 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none">${esc(project.frontMatter.abstrakEn || '')}</textarea>
        <div>
          <label class="block text-xs font-semibold text-slate-600 mb-1">Keywords (comma-separated, 3–5 phrases)</label>
          <input type="text" id="input-kw-en" value="${esc((project.frontMatter.keywordsEn || []).join(', '))}" placeholder="e.g., digital learning, literacy, elementary school" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none" />
        </div>
      </div>
    </div>`;
}

export function renderAbbreviationsEditor(project) {
  const rows = (project.frontMatter.abbreviations || [])
    .map(
      (a, idx) => `
      <div class="flex items-center gap-2">
        <input type="text" data-abbr-idx="${idx}" data-abbr-field="short" value="${esc(a.short)}" placeholder="Singkatan (misal: UPI)" class="w-36 px-3 py-2 text-sm border border-slate-300 rounded-xl" />
        <input type="text" data-abbr-idx="${idx}" data-abbr-field="full" value="${esc(a.full)}" placeholder="Kepanjangan" class="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-xl" />
        <button type="button" data-del-abbr="${idx}" class="p-2 text-slate-400 hover:text-rose-600 rounded-lg"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
      </div>`
    )
    .join('');

  return `
    <div class="space-y-4">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Daftar Singkatan</h2>
          <p class="text-sm text-slate-500">Otomatis diurutkan abjad A–Z saat export ke Word.</p>
        </div>
        <button type="button" id="btn-add-abbr" class="px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700">+ Tambah Singkatan</button>
      </div>
      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 shadow-sm">
        ${rows || '<p class="text-sm text-slate-400 text-center py-6">Belum ada singkatan.</p>'}
      </div>
    </div>`;
}

export function renderBlocksEditor(blocks, contextTitle, contextSubtitle, project, { canEditTitle = false, titleValue = '', headingBadge = '', addSubSectionBtn = false } = {}) {
  const docIndex = computeDocumentIndex(project);
  const refs = sortReferencesApa(project.references || []);

  const blockCards = (blocks || [])
    .map((blk, idx) => {
      let body = '';
      if (blk.type === 'paragraph') {
        body = `
          <div class="flex flex-wrap items-center gap-1.5 mb-2 pb-2 border-b border-slate-100">
            <button type="button" data-fmt-wrap="italic" data-blk-id="${blk.id}" class="px-2 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded italic" title="Cetak Miring (*kata*)">I</button>
            <button type="button" data-fmt-wrap="bold" data-blk-id="${blk.id}" class="px-2 py-1 text-xs font-bold bg-slate-100 hover:bg-slate-200 rounded" title="Cetak Tebal (**kata**)">B</button>
            <button type="button" data-open-cite="${blk.id}" class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded">
              <i data-lucide="quote" class="w-3 h-3"></i> Sisipkan Sitasi (${refs.length})
            </button>
            <button type="button" data-open-xref="${blk.id}" class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded" title="Sisipkan rujukan di posisi kursor aktif">
              <i data-lucide="link-2" class="w-3 h-3"></i> Rujuk Tabel/Gambar (${docIndex.tables.length + docIndex.figures.length})
            </button>
            <button type="button" data-open-math="${blk.id}" class="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-amber-50 text-amber-800 hover:bg-amber-100 rounded" title="Sisipkan rumus matematika (misal: 2^2 → 2²)">
              <i data-lucide="sigma" class="w-3 h-3"></i> Rumus
            </button>
            <span class="ml-auto text-[11px] text-slate-400">${project.format?.autoItalicForeign !== false ? 'Auto-Italic Asing & ' : ''}Smart Paste aktif</span>
          </div>
          <textarea data-blk-text="${blk.id}" rows="5" placeholder="Ketik atau paste (Ctrl+V) paragraf dari Word/Docs/PDF di sini—format otomatis dirapikan..." class="w-full text-sm leading-relaxed text-slate-800 outline-none resize-y">${esc(blk.text || '')}</textarea>`;
      } else if (blk.type === 'blockquote') {
        const wc = countWords(blk.text);
        const isLong = wc >= 40;
        body = `
          <div class="flex items-center justify-between mb-2">
            <span class="text-xs font-semibold ${isLong ? 'text-indigo-700 bg-indigo-50' : 'text-amber-700 bg-amber-50'} px-2.5 py-0.5 rounded-full">
              ${isLong ? `✓ Kutipan Panjang (${wc} kata → 1 spasi, menjorok, tanpa tanda kutip)` : `Kutipan Pendek (${wc} kata → otomatis diapit "tanda kutip")`}
            </span>
            <button type="button" data-open-cite="${blk.id}" class="text-xs font-medium text-indigo-600 hover:underline">+ Sitasi</button>
          </div>
          <textarea data-blk-text="${blk.id}" rows="4" placeholder="Tempel teks kutipan langsung di sini..." class="w-full text-sm leading-relaxed text-slate-700 border-l-4 border-indigo-300 pl-3 outline-none resize-y">${esc(blk.text || '')}</textarea>`;
      } else if (blk.type === 'list') {
        const listStyle = blk.listStyle || 'ordered';
        const startNum = Math.max(1, Number(blk.listStart) || 1);
        const rawItems = Array.isArray(blk.listItems) && blk.listItems.length ? blk.listItems : [{ text: '', detail: '' }];
        const normItems = rawItems.map((it) =>
          typeof it === 'string' ? { text: it, detail: '', showDetail: false } : { text: it?.text || '', detail: it?.detail || '', showDetail: Boolean(it?.showDetail || (it?.detail && it.detail.trim())) }
        );
        const getMarker = (i) => {
          if (listStyle === 'unordered') return '•';
          if (listStyle === 'alpha') return `${String.fromCharCode(97 + ((startNum - 1 + i) % 26))}.`;
          return `${startNum + i}.`;
        };
        const itemsHtml = normItems
          .map((item, i) => {
            const hasDetail = item.showDetail || (item.detail && item.detail.trim().length > 0);
            return `
              <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <div class="flex items-start gap-2">
                  <span class="mt-1.5 w-7 text-xs font-bold text-indigo-700 text-right shrink-0 select-none">${esc(getMarker(i))}</span>
                  <input type="text" data-list-item-text="${blk.id}:${i}" value="${esc(item.text)}" placeholder="Tulis poin ${i + 1} di sini..." class="flex-1 px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
                  <button type="button" data-list-toggle-detail="${blk.id}:${i}" class="px-2 py-1.5 text-[11px] font-medium rounded-lg shrink-0 ${hasDetail ? 'bg-indigo-100 text-indigo-700' : 'bg-white border border-slate-300 text-slate-600 hover:bg-slate-100'}" title="Tambah / sembunyikan paragraf penjelas di bawah poin ini">
                    ${hasDetail ? '− Penjelasan' : '+ Penjelasan'}
                  </button>
                  <button type="button" data-list-del-item="${blk.id}:${i}" ${normItems.length <= 1 ? 'disabled' : ''} class="p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30" title="Hapus poin ini">×</button>
                </div>
                ${
                  hasDetail
                    ? `<div class="pl-9 space-y-1.5">
                        <div class="flex flex-wrap items-center gap-1">
                          <button type="button" data-fmt-wrap="italic" data-fmt-target="list-detail:${blk.id}:${i}" class="px-2 py-0.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 rounded italic" title="Cetak Miring (*kata*)">I</button>
                          <button type="button" data-fmt-wrap="bold" data-fmt-target="list-detail:${blk.id}:${i}" class="px-2 py-0.5 text-[11px] font-bold bg-slate-100 hover:bg-slate-200 rounded" title="Cetak Tebal (**kata**)">B</button>
                          <button type="button" data-open-cite="list-detail:${blk.id}:${i}" class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded">
                            <i data-lucide="quote" class="w-3 h-3"></i> Sisipkan Sitasi (${refs.length})
                          </button>
                          <button type="button" data-open-xref="list-detail:${blk.id}:${i}" class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded">
                            <i data-lucide="link-2" class="w-3 h-3"></i> Rujuk Tabel/Gambar (${docIndex.tables.length + docIndex.figures.length})
                          </button>
                          <button type="button" data-open-math="list-detail:${blk.id}:${i}" class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-800 hover:bg-amber-100 rounded" title="Sisipkan rumus matematika (misal: 2^2 → 2²)">
                            <i data-lucide="sigma" class="w-3 h-3"></i> Rumus
                          </button>
                        </div>
                        <textarea data-list-item-detail="${blk.id}:${i}" rows="3" placeholder="Ketik paragraf penjelas untuk poin ${esc(getMarker(i))} di sini (tekan Enter untuk paragraf penjelas baru tanpa membuat nomor baru)..." class="w-full px-2.5 py-1.5 text-xs leading-relaxed bg-white border border-indigo-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500 resize-y">${esc(item.detail)}</textarea>
                      </div>`
                    : ''
                }
              </div>`;
          })
          .join('');
        body = `
          <div class="space-y-2.5">
            <div class="flex flex-wrap items-center gap-2.5">
              <label class="text-xs font-medium text-slate-600">Gaya Daftar:</label>
              <select data-blk-liststyle="${blk.id}" class="text-xs border border-slate-300 rounded-lg px-2 py-1">
                <option value="ordered" ${listStyle === 'ordered' ? 'selected' : ''}>Bernomor (1, 2, 3)</option>
                <option value="alpha" ${listStyle === 'alpha' ? 'selected' : ''}>Huruf (a, b, c)</option>
                <option value="unordered" ${listStyle === 'unordered' ? 'selected' : ''}>Poin (•)</option>
              </select>
              ${
                listStyle === 'ordered'
                  ? `<label class="text-xs text-slate-500 flex items-center gap-1">Mulai: <input type="number" min="1" max="99" data-blk-liststart="${blk.id}" value="${startNum}" class="w-14 px-1.5 py-0.5 text-xs border border-slate-300 rounded-lg" /></label>`
                  : ''
              }
              <span class="text-[11px] text-slate-400">Klik <strong>+ Penjelasan</strong> untuk paragraf di bawah tiap nomor</span>
            </div>
            <div class="space-y-2">${itemsHtml}</div>
            <button type="button" data-list-add-item="${blk.id}" class="px-3 py-1.5 text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg">+ Tambah Poin (${esc(getMarker(normItems.length))})</button>
          </div>`;
      } else if (blk.type === 'table') {
        const td = blk.tableData || { caption: '', headers: ['Kolom 1', 'Kolom 2'], rows: [['', '']] };
        const label = docIndex.xrefMap[blk.id] || 'Tabel';
        const colCount = (td.headers || []).length;
        const rowCount = (td.rows || []).length;
        const headerCells = (td.headers || [])
          .map(
            (h, ci) =>
              `<th class="p-1 border border-slate-200 bg-slate-50">
                <div class="flex items-center gap-1">
                  <input type="text" data-tbl-id="${blk.id}" data-tbl-h="${ci}" value="${esc(h)}" class="w-full text-xs font-semibold text-center bg-transparent outline-none" />
                  <button type="button" data-tbl-delcol="${blk.id}:${ci}" ${colCount <= 1 ? 'disabled' : ''} class="px-1 text-[11px] font-bold text-slate-400 hover:text-rose-600 disabled:opacity-25 shrink-0" title="Hapus kolom ini">×</button>
                </div>
              </th>`
          )
          .join('');
        const bodyRows = (td.rows || [])
          .map(
            (r, ri) =>
              `<tr>${r
                .map((c, ci) => `<td class="p-1 border border-slate-200"><input type="text" data-tbl-id="${blk.id}" data-tbl-r="${ri}" data-tbl-c="${ci}" value="${esc(c)}" class="w-full text-xs bg-transparent outline-none" /></td>`)
                .join('')}<td class="w-8 text-center border border-slate-200 bg-slate-50/60"><button type="button" data-tbl-delrow="${blk.id}:${ri}" ${rowCount <= 1 ? 'disabled' : ''} class="text-slate-400 hover:text-rose-600 disabled:opacity-25 text-xs font-bold px-1" title="Hapus baris ini">×</button></td></tr>`
          )
          .join('');
        body = `
          <div class="space-y-3">
            <div class="flex items-center gap-2">
              <span class="px-2 py-1 text-xs font-bold bg-indigo-100 text-indigo-800 rounded-lg shrink-0">${esc(label)}</span>
              <input type="text" data-tbl-caption="${blk.id}" value="${esc(td.caption || '')}" placeholder="Judul Tabel (di atas tabel, tanpa titik di akhir)" class="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
            </div>
            <div class="overflow-x-auto">
              <table class="w-full border-collapse">${headerCells ? `<thead><tr>${headerCells}<th class="w-8 text-[10px] text-slate-400 font-normal border border-slate-200 bg-slate-50">Hapus</th></tr></thead>` : ''}<tbody>${bodyRows}</tbody></table>
            </div>
            <div class="flex flex-wrap gap-2">
              <button type="button" data-tbl-addrow="${blk.id}" class="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg">+ Baris</button>
              <button type="button" data-tbl-delrow-last="${blk.id}" ${rowCount <= 1 ? 'disabled' : ''} class="px-2.5 py-1 text-xs font-medium bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-35 rounded-lg">− Hapus Baris</button>
              <button type="button" data-tbl-addcol="${blk.id}" class="px-2.5 py-1 text-xs font-medium bg-slate-100 hover:bg-slate-200 rounded-lg">+ Kolom</button>
              <button type="button" data-tbl-delcol-last="${blk.id}" ${colCount <= 1 ? 'disabled' : ''} class="px-2.5 py-1 text-xs font-medium bg-rose-50 text-rose-700 hover:bg-rose-100 disabled:opacity-35 rounded-lg">− Hapus Kolom</button>
              <button type="button" data-tbl-paste="${blk.id}" class="px-2.5 py-1 text-xs font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded-lg">Paste dari Excel/Sheets</button>
              <button type="button" data-tbl-toggle-note="${blk.id}" class="px-2.5 py-1 text-xs font-medium ${td.showNote || td.note ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'} rounded-lg">${td.showNote || td.note ? '− Penjelasan Tabel' : '+ Penjelasan Tabel'}</button>
            </div>
            ${
              td.showNote || (td.note && td.note.trim())
                ? `<div class="pt-2 border-t border-slate-100 space-y-1.5">
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-fmt-wrap="italic" data-fmt-target="tbl-note:${blk.id}" class="px-2 py-0.5 text-[11px] font-medium bg-slate-100 hover:bg-slate-200 rounded italic" title="Cetak Miring (*kata*)">I</button>
                      <button type="button" data-fmt-wrap="bold" data-fmt-target="tbl-note:${blk.id}" class="px-2 py-0.5 text-[11px] font-bold bg-slate-100 hover:bg-slate-200 rounded" title="Cetak Tebal (**kata**)">B</button>
                      <button type="button" data-open-cite="tbl-note:${blk.id}" class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded">
                        <i data-lucide="quote" class="w-3 h-3"></i> Sisipkan Sitasi (${refs.length})
                      </button>
                      <button type="button" data-open-xref="tbl-note:${blk.id}" class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-emerald-50 text-emerald-700 hover:bg-emerald-100 rounded">
                        <i data-lucide="link-2" class="w-3 h-3"></i> Rujuk Tabel/Gambar (${docIndex.tables.length + docIndex.figures.length})
                      </button>
                      <button type="button" data-open-math="tbl-note:${blk.id}" class="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium bg-amber-50 text-amber-800 hover:bg-amber-100 rounded" title="Sisipkan rumus matematika (misal: 2^2 → 2²)">
                        <i data-lucide="sigma" class="w-3 h-3"></i> Rumus
                      </button>
                    </div>
                    <textarea data-tbl-note="${blk.id}" rows="3" placeholder="Ketik penjelasan / sumber tabel di bawah tabel ini..." class="w-full px-2.5 py-1.5 text-xs leading-relaxed bg-slate-50 border border-slate-200 rounded-lg outline-none focus:bg-white focus:ring-2 focus:ring-indigo-500 resize-y">${esc(td.note || '')}</textarea>
                  </div>`
                : ''
            }
          </div>`;
      } else if (blk.type === 'figure') {
        const fd = blk.figureData || { caption: '', source: '', imageDataUrl: '', widthPercent: 80 };
        const label = docIndex.xrefMap[blk.id] || 'Gambar';
        body = `
          <div class="space-y-3">
            <div class="flex flex-col sm:flex-row items-start gap-4">
              <div class="w-full sm:w-44 shrink-0">
                ${fd.imageDataUrl ? `<img src="${fd.imageDataUrl}" class="w-full h-28 object-contain border border-slate-200 rounded-xl bg-slate-50" />` : `<div class="w-full h-28 flex items-center justify-center border-2 border-dashed border-slate-300 rounded-xl text-xs text-slate-400">Belum ada gambar</div>`}
                <label class="mt-2 cursor-pointer w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100">
                  <i data-lucide="image" class="w-3.5 h-3.5"></i> Pilih Gambar
                  <input type="file" data-fig-upload="${blk.id}" accept="image/png,image/jpeg,image/webp" class="hidden" />
                </label>
              </div>
              <div class="flex-1 space-y-2.5 w-full">
                <div class="flex items-center gap-2">
                  <span class="px-2 py-1 text-xs font-bold bg-emerald-100 text-emerald-800 rounded-lg shrink-0">${esc(label)}</span>
                  <input type="text" data-fig-caption="${blk.id}" value="${esc(fd.caption || '')}" placeholder="Keterangan gambar (otomatis di bawah gambar)" class="flex-1 px-3 py-1.5 text-sm border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
                </div>
                <div class="flex items-center gap-2">
                  <input type="text" data-fig-source="${blk.id}" value="${esc(fd.source || '')}" placeholder="Sumber gambar (opsional, misal: Bank Indonesia, 2026)" class="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
                  <button type="button" data-open-fig-cite="${blk.id}" class="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg shrink-0" title="Sisipkan sitasi dari Daftar Pustaka ke Sumber Gambar">
                    <i data-lucide="quote" class="w-3 h-3"></i> + Sitasi
                  </button>
                </div>
                <div class="flex items-center gap-3">
                  <span class="text-xs text-slate-600">Lebar cetak: <strong>${fd.widthPercent || 80}%</strong></span>
                  <input type="range" min="30" max="100" step="5" value="${fd.widthPercent || 80}" data-fig-width="${blk.id}" class="flex-1 accent-indigo-600" />
                </div>
              </div>
            </div>
          </div>`;
      } else if (blk.type === 'equation') {
        const latexConverted = plainMathToLatex(blk.equationLatex || '');
        let rendered = '';
        if (window.katex && latexConverted) {
          try {
            rendered = window.katex.renderToString(latexConverted, { throwOnError: false, displayMode: true });
          } catch (_) {}
        }
        body = `
          <div class="space-y-2">
            <input type="text" data-blk-eq="${blk.id}" value="${esc(blk.equationLatex || '')}" placeholder="Ketik rumus biasa (misal: 2^2, x_1 + y^2, sqrt(x), (a+b)/n) atau LaTeX" class="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
            <div class="text-[11px] text-slate-400">Otomatis format: <code class="bg-slate-100 px-1 rounded text-slate-600">2^2</code> → 2², <code class="bg-slate-100 px-1 rounded text-slate-600">x_1</code> → x₁, <code class="bg-slate-100 px-1 rounded text-slate-600">a/b</code> → pecahan, <code class="bg-slate-100 px-1 rounded text-slate-600">sqrt(x)</code> → √x</div>
            <div id="eq-preview-${blk.id}" class="p-3 bg-slate-50 rounded-lg text-center overflow-x-auto ${rendered ? '' : 'hidden'}">${rendered}</div>
          </div>`;
      }

      const typeLabel = {
        paragraph: 'Paragraf',
        blockquote: 'Kutipan Langsung',
        list: 'Daftar / Poin',
        table: 'Tabel Akademik',
        figure: 'Gambar',
        equation: 'Rumus Matematika',
      }[blk.type] || blk.type;

      return `
        <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm hover:border-slate-300 transition">
          <div class="flex items-center justify-between mb-2.5">
            <span class="text-[11px] font-semibold uppercase tracking-wider text-slate-400">${typeLabel}</span>
            <div class="flex items-center gap-1">
              <button type="button" data-blk-move="${blk.id}:-1" ${idx === 0 ? 'disabled' : ''} class="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30" title="Naik"><i data-lucide="chevron-up" class="w-4 h-4"></i></button>
              <button type="button" data-blk-move="${blk.id}:1" ${idx === blocks.length - 1 ? 'disabled' : ''} class="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30" title="Turun"><i data-lucide="chevron-down" class="w-4 h-4"></i></button>
              <button type="button" data-blk-del="${blk.id}" class="p-1 text-slate-400 hover:text-rose-600" title="Hapus Blok"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
            </div>
          </div>
          ${body}
        </div>`;
    })
    .join('');

  return `
    <div class="space-y-4">
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div class="flex items-center gap-2">
            ${headingBadge ? `<span class="px-2.5 py-0.5 text-xs font-bold bg-indigo-100 text-indigo-800 rounded-lg">${esc(headingBadge)}</span>` : ''}
            <span class="text-xs text-slate-500">${esc(contextSubtitle)}</span>
          </div>
          ${addSubSectionBtn ? `<button type="button" id="btn-add-child-section" class="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg">+ Tambah Sub-bab</button>` : ''}
        </div>
        ${
          canEditTitle
            ? `<input type="text" id="input-active-node-title" value="${esc(titleValue)}" placeholder="Judul bagian (tanpa nomor & tanpa titik di akhir)" class="w-full text-lg font-bold text-slate-900 bg-slate-50 px-3 py-2 rounded-xl border border-slate-200 focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none" />`
            : `<h2 class="text-xl font-bold text-slate-900">${esc(contextTitle)}</h2>`
        }
      </div>

      <div class="space-y-3">
        ${blockCards || `<div class="bg-white rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-400">Belum ada konten di bagian ini. Tambahkan paragraf, tabel, atau gambar di bawah.</div>`}
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-2">
        <button type="button" data-add-blk="paragraph" class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm"><i data-lucide="align-left" class="w-3.5 h-3.5"></i> + Paragraf</button>
        <button type="button" data-add-blk="blockquote" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50"><i data-lucide="quote" class="w-3.5 h-3.5"></i> + Kutipan</button>
        <button type="button" data-add-blk="list" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50"><i data-lucide="list" class="w-3.5 h-3.5"></i> + Daftar</button>
        <button type="button" data-add-blk="table" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50"><i data-lucide="table" class="w-3.5 h-3.5"></i> + Tabel</button>
        <button type="button" data-add-blk="figure" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50"><i data-lucide="image" class="w-3.5 h-3.5"></i> + Gambar</button>
        <button type="button" data-add-blk="equation" class="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50"><i data-lucide="sigma" class="w-3.5 h-3.5"></i> + Rumus</button>
      </div>
    </div>`;
}

export function renderReferencesEditor(project, draftRef) {
  const sorted = sortReferencesApa(project.references || []);
  const r = draftRef;
  const rtype = r.type || 'book';

  const authorsHtml = (r.authors || [{ firstName: '', lastName: '' }])
    .map(
      (a, idx) => `
      <div class="flex flex-wrap items-center gap-2">
        <input type="text" data-ref-auth-idx="${idx}" data-ref-auth-f="lastName" value="${esc(a.lastName || '')}" placeholder="${a.isInstitution ? 'Nama Institusi / Lembaga' : 'Nama Belakang (misal: Sugiyono)'}" class="flex-1 min-w-[140px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg" />
        ${
          a.isInstitution
            ? ''
            : `<input type="text" data-ref-auth-idx="${idx}" data-ref-auth-f="firstName" value="${esc(a.firstName || '')}" placeholder="Nama Depan / Inisial" class="flex-1 min-w-[130px] px-3 py-1.5 text-sm border border-slate-300 rounded-lg" />`
        }
        <label class="inline-flex items-center gap-1 text-xs text-slate-600 cursor-pointer">
          <input type="checkbox" data-ref-auth-idx="${idx}" data-ref-auth-f="isInstitution" ${a.isInstitution ? 'checked' : ''} /> Institusi
        </label>
        ${(r.authors || []).length > 1 ? `<button type="button" data-del-ref-auth="${idx}" class="p-1 text-slate-400 hover:text-rose-600">×</button>` : ''}
      </div>`
    )
    .join('');

  const listHtml = sorted
    .map(
      (item) => `
      <div class="p-3.5 bg-white rounded-xl border border-slate-200 flex items-start justify-between gap-3">
        <div class="text-sm text-slate-800 leading-relaxed" style="font-family:'Times New Roman',serif;padding-left:1.5rem;text-indent:-1.5rem">${formatApaUpiHtml(item)}</div>
        <div class="flex items-center gap-1 shrink-0">
          <button type="button" data-edit-ref="${item.id}" class="p-1.5 text-slate-400 hover:text-indigo-600 rounded-lg" title="Edit"><i data-lucide="pencil" class="w-4 h-4"></i></button>
          <button type="button" data-del-ref="${item.id}" class="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg" title="Hapus"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </div>`
    )
    .join('');

  return `
    <div class="space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Manajer Referensi & Daftar Pustaka (APA UPI 2024)</h2>
          <p class="text-sm text-slate-500">Input manual lengkap untuk semua jenis sumber (termasuk buku & jurnal tanpa DOI), plus opsi cepat DOI / BibTeX.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <label class="cursor-pointer inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-white border border-slate-300 text-slate-700 rounded-xl hover:bg-slate-50" title="Di Mendeley: Pilih referensi -> Export -> BibTeX (.bib) / RIS (.ris) / CSL JSON (.json)">
            <i data-lucide="file-up" class="w-3.5 h-3.5"></i> Import Mendeley (.bib/.ris/.json)
            <input type="file" id="bib-upload-input" accept=".bib,.ris,.json,.txt" class="hidden" />
          </label>
          <button type="button" id="btn-export-ris" class="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl hover:bg-emerald-100" title="Unduh semua referensi sebagai file .ris untuk langsung di-import ke Mendeley tanpa ketik ulang">
            <i data-lucide="file-down" class="w-3.5 h-3.5"></i> Export ke Mendeley (.ris)
          </button>
        </div>
      </div>

      <!-- Optional DOI Quick Fill -->
      <div class="bg-indigo-50/70 rounded-2xl border border-indigo-200 p-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <div class="text-xs font-semibold text-indigo-900 shrink-0">Auto-Isi via DOI (Opsional):</div>
        <input type="text" id="input-doi-lookup" placeholder="Tempel DOI, misal: 10.17509/ijal.v1i2.83" class="flex-1 px-3 py-1.5 text-sm bg-white border border-indigo-200 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500" />
        <button type="button" id="btn-fetch-doi" class="px-4 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shrink-0">Cari DOI</button>
      </div>

      <!-- Full Manual Input Form -->
      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-sm">
        <div class="flex items-center justify-between">
          <h3 class="text-sm font-bold text-slate-800">${r.id ? 'Edit Referensi' : 'Tambah Referensi Manual'}</h3>
          ${r.id ? `<button type="button" id="btn-cancel-edit-ref" class="text-xs text-slate-500 hover:text-slate-800">Batal Edit</button>` : ''}
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div class="md:col-span-2">
            <label class="block text-xs font-semibold text-slate-700 mb-1">Jenis Sumber</label>
            <select data-ref-field="type" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white">
              ${REFERENCE_TYPES.map((t) => `<option value="${t.id}" ${rtype === t.id ? 'selected' : ''}>${t.label}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Tahun (kosong = t.t.)</label>
            <input type="text" data-ref-field="year" value="${esc(r.year || '')}" placeholder="2024 atau t.t." class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>
        </div>

        <div class="space-y-2">
          <div class="flex items-center justify-between">
            <label class="text-xs font-semibold text-slate-700">Penulis / Lembaga</label>
            <button type="button" id="btn-add-ref-author" class="text-xs font-semibold text-indigo-600 hover:underline">+ Tambah Penulis</button>
          </div>
          ${authorsHtml}
        </div>

        <div>
          <label class="block text-xs font-semibold text-slate-700 mb-1">Judul Buku / Artikel / Karya</label>
          <input type="text" data-ref-field="title" value="${esc(r.title || '')}" placeholder="Tuliskan judul lengkap..." class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
          ${['journal', 'magazine_article', 'book_chapter', 'proceedings', 'encyclopedia_article', 'newspaper', 'thesis', 'statute', 'bill', 'case', 'hearing', 'film', 'television_broadcast', 'website'].includes(rtype) ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">${
              rtype === 'journal'
                ? 'Nama Jurnal'
                : rtype === 'magazine_article'
                ? 'Nama Majalah'
                : rtype === 'encyclopedia_article'
                ? 'Nama Ensiklopedia'
                : rtype === 'thesis'
                ? 'Fakultas / Sekolah Pascasarjana'
                : rtype === 'newspaper'
                ? 'Nama Surat Kabar'
                : rtype === 'website'
                ? 'Nama Website / Portal (opsional)'
                : ['statute', 'bill', 'case', 'hearing'].includes(rtype)
                ? 'Lembaga / Pengadilan / Sumber Hukum'
                : ['film', 'television_broadcast'].includes(rtype)
                ? 'Studio / Stasiun TV / Platform'
                : 'Judul Buku Induk / Prosiding'
            }</label>
            <input type="text" data-ref-field="sourceName" value="${esc(r.sourceName || '')}" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
          ${rtype === 'thesis' ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Jenis Karya</label>
            <select data-ref-field="thesisType" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white">
              <option value="Skripsi" ${r.thesisType === 'Skripsi' ? 'selected' : ''}>Skripsi</option>
              <option value="Tesis" ${r.thesisType === 'Tesis' ? 'selected' : ''}>Tesis</option>
              <option value="Disertasi" ${r.thesisType === 'Disertasi' ? 'selected' : ''}>Disertasi</option>
            </select>
          </div>` : ''}
          ${['journal', 'magazine_article', 'statute', 'bill', 'case'].includes(rtype) ? `
          <div class="grid grid-cols-3 gap-2">
            <div><label class="block text-xs font-semibold text-slate-700 mb-1">Volume</label><input type="text" data-ref-field="volume" value="${esc(r.volume || '')}" class="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl" /></div>
            <div><label class="block text-xs font-semibold text-slate-700 mb-1">Nomor</label><input type="text" data-ref-field="issue" value="${esc(r.issue || '')}" class="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl" /></div>
            <div><label class="block text-xs font-semibold text-slate-700 mb-1">Halaman</label><input type="text" data-ref-field="pages" value="${esc(r.pages || '')}" placeholder="1-12" class="w-full px-2.5 py-2 text-sm border border-slate-300 rounded-xl" /></div>
          </div>` : ''}
          ${['book', 'book_chapter', 'proceedings', 'encyclopedia_article', 'government', 'report', 'working_paper', 'statute', 'bill', 'hearing', 'case', 'computer_program', 'patent', 'film', 'television_broadcast', 'thesis', 'unspecified'].includes(rtype) ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">${
              rtype === 'thesis'
                ? 'Nama Universitas'
                : rtype === 'computer_program'
                ? 'Pengembang / Penerbit'
                : rtype === 'patent'
                ? 'Kantor Paten / Instansi'
                : 'Penerbit / Instansi'
            }</label>
            <input type="text" data-ref-field="publisher" value="${esc(r.publisher || '')}" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
          ${['book', 'book_chapter', 'proceedings', 'encyclopedia_article', 'government', 'report', 'working_paper', 'statute', 'bill', 'hearing', 'case', 'thesis'].includes(rtype) ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Kota Penerbit</label>
            <input type="text" data-ref-field="city" value="${esc(r.city || '')}" placeholder="Bandung" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
          ${['book_chapter', 'proceedings', 'encyclopedia_article', 'newspaper'].includes(rtype) ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Halaman</label>
            <input type="text" data-ref-field="pages" value="${esc(r.pages || '')}" placeholder="196-231" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
          ${['book', 'computer_program', 'patent', 'report', 'working_paper', 'statute', 'bill', 'hearing', 'case'].includes(rtype) ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">${
              rtype === 'computer_program'
                ? 'Versi (misal: 2.1)'
                : rtype === 'patent'
                ? 'Nomor Paten'
                : ['statute', 'bill', 'hearing', 'case'].includes(rtype)
                ? 'Nomor Peraturan / UU / Putusan'
                : 'Edisi / Nomor Laporan (opsional)'
            }</label>
            <input type="text" data-ref-field="edition" value="${esc(r.edition || '')}" placeholder="${rtype === 'statute' ? 'UU No. 20 Tahun 2003' : rtype === 'computer_program' ? '3.12' : 'Edisi Kedua'}" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
          ${['journal', 'proceedings', 'working_paper', 'report'].includes(rtype) ? `
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">DOI (opsional)</label>
            <input type="text" data-ref-field="doi" value="${esc(r.doi || '')}" placeholder="10.17509/..." class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
          ${['website', 'report', 'working_paper', 'statute', 'bill', 'case', 'hearing', 'computer_program', 'patent', 'film', 'television_broadcast', 'magazine_article', 'newspaper', 'encyclopedia_article', 'unspecified', 'thesis'].includes(rtype) ? `
          <div class="${rtype === 'website' ? 'md:col-span-2' : ''}">
            <label class="block text-xs font-semibold text-slate-700 mb-1">URL ${rtype === 'website' ? 'Lengkap' : '(opsional)'}</label>
            <input type="text" data-ref-field="url" value="${esc(r.url || '')}" placeholder="https://..." class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>` : ''}
        </div>

        <!-- Live APA Preview -->
        <div class="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
          <div class="text-[11px] font-semibold uppercase text-slate-400 mb-1">Live Preview Format APA UPI 2024:</div>
          <div id="live-apa-preview" class="text-sm text-slate-900" style="font-family:'Times New Roman',serif;padding-left:1.5rem;text-indent:-1.5rem">${formatApaUpiHtml(r)}</div>
        </div>

        <div class="flex justify-end">
          <button type="button" id="btn-save-ref" class="px-5 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 shadow-sm">
            ${r.id ? 'Simpan Perubahan' : '+ Simpan ke Daftar Pustaka'}
          </button>
        </div>
      </div>

      <!-- Saved References -->
      <div class="space-y-2.5">
        <div class="text-xs font-bold uppercase tracking-wider text-slate-500">Daftar Pustaka Tersimpan (${sorted.length} Sumber, Otomatis A–Z)</div>
        ${listHtml || '<div class="p-6 text-center text-sm text-slate-400 bg-white rounded-2xl border border-dashed border-slate-300">Belum ada referensi. Tambahkan lewat form manual di atas.</div>'}
      </div>
    </div>`;
}

export function renderAppendicesEditor(project) {
  const items = (project.appendices || [])
    .map(
      (app, idx) => `
      <div class="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex items-center justify-between gap-3">
        <div>
          <div class="text-xs font-bold text-indigo-600">Lampiran ${idx + 1}</div>
          <div class="text-sm font-semibold text-slate-900">${esc(app.title)}</div>
          <div class="text-xs text-slate-500">${(app.blocks || []).length} blok konten</div>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" data-open-app="${app.id}" class="px-3 py-1.5 text-xs font-semibold bg-indigo-50 text-indigo-700 rounded-lg hover:bg-indigo-100">Edit Isi</button>
          <button type="button" data-del-app="${app.id}" class="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
        </div>
      </div>`
    )
    .join('');

  return `
    <div class="space-y-4">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Daftar Lampiran</h2>
          <p class="text-sm text-slate-500">Tambahkan kuesioner, transkrip, dokumentasi, atau Logbook AI sesuai Pedoman UPI 2024.</p>
        </div>
        <div class="flex gap-2">
          <button type="button" id="btn-add-ai-logbook" class="px-3.5 py-2 text-xs font-semibold bg-emerald-600 text-white rounded-xl hover:bg-emerald-700">+ Logbook AI UPI 2024</button>
          <button type="button" id="btn-add-appendix" class="px-3.5 py-2 text-xs font-semibold bg-indigo-600 text-white rounded-xl hover:bg-indigo-700">+ Lampiran Baru</button>
        </div>
      </div>
      <div class="space-y-3">${items || '<div class="p-8 text-center text-sm text-slate-400 bg-white rounded-2xl border border-dashed border-slate-300">Belum ada lampiran.</div>'}</div>
    </div>`;
}

export function renderFormatSettingsEditor(project) {
  const f = project.format;
  return `
    <div class="space-y-5">
      <div class="flex items-center justify-between">
        <div>
          <h2 class="text-xl font-bold text-slate-900">Pengaturan Format Dokumen</h2>
          <p class="text-sm text-slate-500">Default terkunci ke <strong>Pedoman UPI Edisi 2024</strong>. Ubah hanya jika prodi/kampus meminta variasi khusus.</p>
        </div>
        <button type="button" id="btn-reset-upi-format" class="px-3.5 py-2 text-xs font-semibold bg-slate-100 text-slate-700 rounded-xl hover:bg-slate-200">Reset ke Standar UPI 2024</button>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200 p-5 space-y-5 shadow-sm">
        <div>
          <h3 class="text-sm font-bold text-slate-800 mb-3">Margin Kertas A4 (cm)</h3>
          <div class="grid grid-cols-2 md:grid-cols-4 gap-3">
            ${['top:Atas', 'left:Kiri', 'right:Kanan', 'bottom:Bawah']
              .map((pair) => {
                const [k, lbl] = pair.split(':');
                return `<div><label class="block text-xs font-medium text-slate-600 mb-1">${lbl} (cm)</label><input type="number" step="0.5" min="1" max="6" data-fmt-margin="${k}" value="${f.marginsCm[k]}" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" /></div>`;
              })
              .join('')}
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-100">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Jenis Font</label>
            <select data-fmt-field="fontFamily" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white">
              <option value="Times New Roman" ${f.fontFamily === 'Times New Roman' ? 'selected' : ''}>Times New Roman (Standar UPI)</option>
              <option value="Calibri" ${f.fontFamily === 'Calibri' ? 'selected' : ''}>Calibri</option>
              <option value="Arial" ${f.fontFamily === 'Arial' ? 'selected' : ''}>Arial</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Ukuran Isi Utama (pt)</label>
            <input type="number" min="10" max="14" data-fmt-field="bodyFontSizePt" value="${f.bodyFontSizePt}" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Ukuran Judul Bab (pt)</label>
            <input type="number" min="12" max="18" data-fmt-field="chapterTitleSizePt" value="${f.chapterTitleSizePt}" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl" />
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Spasi Isi Utama</label>
            <select data-fmt-field="bodyLineSpacing" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white">
              <option value="1.5" ${Number(f.bodyLineSpacing) === 1.5 ? 'selected' : ''}>1,5 Spasi (Standar UPI 2024)</option>
              <option value="2" ${Number(f.bodyLineSpacing) === 2 ? 'selected' : ''}>2,0 Spasi (Ganda)</option>
              <option value="1.15" ${Number(f.bodyLineSpacing) === 1.15 ? 'selected' : ''}>1,15 Spasi</option>
            </select>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Gaya Penomoran Sub-bab</label>
            <select data-fmt-field="subHeadingStyle" class="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl bg-white">
              <option value="numeric" ${f.subHeadingStyle === 'numeric' ? 'selected' : ''}>Angka Bertingkat (1.1, 1.1.1 — Template UPI)</option>
              <option value="alpha" ${f.subHeadingStyle === 'alpha' ? 'selected' : ''}>Huruf & Angka (A., 1., a.)</option>
            </select>
          </div>
        </div>

        <div class="pt-3 border-t border-slate-100 space-y-3">
          <div class="flex items-center justify-between gap-4">
            <div>
              <div class="text-xs font-semibold text-slate-800">Auto-Italic Istilah Bahasa Asing (Pedoman UPI hlm. 29)</div>
              <p class="text-xs text-slate-500">Otomatis mencetak miring istilah asing (misal <em>Logistic Regression, Random Forest, XGBoost, Platt Scaling, churn, threshold, merchant</em>) di Preview A4 dan hasil Export <code>.docx</code> — terpisah dari Cek Typo.</p>
            </div>
            <label class="inline-flex items-center gap-2 cursor-pointer shrink-0">
              <input type="checkbox" id="chk-auto-italic-foreign" ${f.autoItalicForeign !== false ? 'checked' : ''} class="w-4 h-4 accent-indigo-600 rounded" />
              <span class="text-xs font-semibold ${f.autoItalicForeign !== false ? 'text-indigo-700' : 'text-slate-500'}">${f.autoItalicForeign !== false ? 'Aktif' : 'Nonaktif'}</span>
            </label>
          </div>
          <div>
            <label class="block text-xs font-semibold text-slate-700 mb-1">Istilah Asing Tambahan Khusus Skripsi Anda (pisahkan dengan koma)</label>
            <input type="text" id="input-custom-foreign-terms" value="${esc((f.customForeignTerms || []).join(', '))}" placeholder="misal: calibration plot, reliability diagram, credit risk, paylater" class="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
        </div>
      </div>
    </div>`;
}
