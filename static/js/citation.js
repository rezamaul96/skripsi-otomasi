// APA Style Citation & Bibliography Engine (Pedoman Karya Ilmiah UPI Edisi 2024, hlm. 35-41)
// Supports full manual input (8 source types), DOI auto-fetch, BibTeX/RIS import, and in-text citations.

export const REFERENCE_TYPES = [
  { id: 'book', label: 'Buku' },
  { id: 'book_chapter', label: 'Bab Buku (Book Chapter)' },
  { id: 'journal', label: 'Artikel Jurnal' },
  { id: 'thesis', label: 'Skripsi / Tesis / Disertasi' },
  { id: 'proceedings', label: 'Makalah Prosiding / Seminar' },
  { id: 'government', label: 'Publikasi Pemerintah / Lembaga' },
  { id: 'newspaper', label: 'Artikel Surat Kabar' },
  { id: 'website', label: 'Sumber dari Internet / Website' },
];

// Kata tugas (preposisi, konjungsi, partikel) sesuai Pedoman UPI 2024 hlm. 28 & 39-40
const MINOR_WORDS = new Set([
  // Bahasa Indonesia
  'di', 'ke', 'dari', 'dan', 'yang', 'untuk', 'pada', 'dalam', 'dengan', 'atau',
  'serta', 'tentang', 'oleh', 'sebagai', 'terhadap', 'atas', 'bagi', 'guna', 'demi',
  'hingga', 'sampai', 'karena', 'sebab', 'agar', 'supaya', 'namun', 'tetapi',
  'melainkan', 'sedangkan', 'bila', 'jika', 'apabila', 'bahwa', 'antara', 'melalui',
  'secara', 'para', 'sang', 'si', 'pun', 'per',
  // English
  'a', 'an', 'the', 'and', 'or', 'but', 'nor', 'for', 'yet', 'so',
  'at', 'by', 'in', 'of', 'on', 'to', 'up', 'as', 'via', 'from', 'into', 'onto', 'with', 'over',
]);

const KNOWN_MIXED_CASE = {
  xgboost: 'XGBoost',
  lightgbm: 'LightGBM',
  catboost: 'CatBoost',
  youtube: 'YouTube',
  github: 'GitHub',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  mysql: 'MySQL',
  postgresql: 'PostgreSQL',
  mongodb: 'MongoDB',
  ios: 'iOS',
  macos: 'macOS',
  iphone: 'iPhone',
  ipad: 'iPad',
  ecommerce: 'E-Commerce',
  elearning: 'E-Learning',
};

/**
 * Formats a title in UPI 2024 Title Case (hlm. 28 poin 16 & hlm. 39-40):
 * - Capitalizes first letter of every major word (including hyphenated/kata ulang)
 * - Keeps kata tugas (di, ke, dari, dan, yang, untuk, pada, of, the, in, etc.) lowercase unless first word or after ':'
 * - Preserves acronyms (QRIS, BNPL, UPI, AI, EYL) and known mixed-case terms (XGBoost)
 */
export function toUpiTitleCase(str = '') {
  const trimmed = String(str || '').trim();
  if (!trimmed) return '';
  // Detect if entire input is ALL CAPS (e.g. from CrossRef DOI or user CapsLock)
  const letters = trimmed.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const isAllUpper = letters.length > 4 && letters === letters.toUpperCase();

  const words = trimmed.split(/\s+/);
  let afterColon = true;

  const formatSingleWord = (w, forceCap) => {
    // Handle hyphenated words / kata ulang (e.g. Dasar-Dasar, E-Learning, ROC-AUC)
    if (w.includes('-')) {
      return w
        .split('-')
        .map((part, idx) => formatSingleWord(part, forceCap || idx === 0 || true))
        .join('-');
    }

    const m = w.match(/^([^A-Za-zÀ-ÿ0-9]*)([A-Za-zÀ-ÿ0-9]+)([^A-Za-zÀ-ÿ0-9]*)$/);
    if (!m) return w;
    const [, lead, core, trail] = m;
    const lower = core.toLowerCase();

    if (KNOWN_MIXED_CASE[lower]) {
      return lead + KNOWN_MIXED_CASE[lower] + trail;
    }

    // Preserve short acronyms (2-5 uppercase letters) when not whole-string ALL CAPS, or well-known acronyms
    const knownAcronyms = new Set(['upi', 'qris', 'bnpl', 'ai', 'ml', 'dl', 'eyl', 'efl', 'sd', 'smp', 'sma', 'smk', 'pgsd', 'smote', 'roc', 'auc', 'ece', 'nlp', 'iot', 'lms', 'api', 'sql', 'spss', 'wcu', 'iku', 'pkm', 'kti', 'doi', 'ojk', 'bi']);
    if (knownAcronyms.has(lower)) {
      return lead + core.toUpperCase() + trail;
    }
    if (!isAllUpper && core.length >= 2 && core.length <= 5 && core === core.toUpperCase() && /[A-Z]/.test(core)) {
      return lead + core + trail;
    }
    // Preserve intentional mixed case (e.g. iPhone, eLearning) if not ALL CAPS
    if (!isAllUpper && /[a-z]/.test(core) && /[A-Z]/.test(core.slice(1))) {
      return lead + core + trail;
    }

    if (!forceCap && MINOR_WORDS.has(lower)) {
      return lead + lower + trail;
    }
    return lead + lower.charAt(0).toUpperCase() + lower.slice(1) + trail;
  };

  return words
    .map((w, idx) => {
      const forceCap = idx === 0 || afterColon;
      const formatted = formatSingleWord(w, forceCap);
      afterColon = /[:?!–—]$/.test(w);
      return formatted;
    })
    .join(' ');
}

function toInitials(firstName = '') {
  return firstName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => (part.endsWith('.') ? part : `${part[0].toUpperCase()}.`))
    .join(' ');
}

function formatAuthorBib(author) {
  if (!author) return '';
  if (author.isInstitution) {
    return (author.lastName || author.firstName || '').trim();
  }
  const last = (author.lastName || '').trim();
  const init = toInitials(author.firstName || '');
  if (!last && !init) return '';
  return init ? `${last}, ${init}` : last;
}

export function formatAuthorsListBib(authors = [], isEditor = false) {
  const formatted = (authors || []).map(formatAuthorBib).filter(Boolean);
  if (formatted.length === 0) return 'Tanpa nama';
  let result = '';
  if (formatted.length === 1) {
    result = formatted[0];
  } else if (formatted.length === 2) {
    result = `${formatted[0]} & ${formatted[1]}`;
  } else if (formatted.length === 3) {
    result = `${formatted[0]}, ${formatted[1]}, & ${formatted[2]}`;
  } else if (formatted.length <= 7) {
    result = `${formatted.slice(0, -1).join(', ')}, & ${formatted[formatted.length - 1]}`;
  } else {
    // UPI hlm. 38: lebih dari 7 penulis -> 6 pertama, ..., penulis terakhir
    result = `${formatted.slice(0, 6).join(', ')}, ... ${formatted[formatted.length - 1]}`;
  }
  if (isEditor) {
    result += ' (Penyunting)';
  }
  return result;
}

function formatEditorInline(editors = []) {
  const formatted = (editors || [])
    .map((e) => {
      const init = toInitials(e.firstName || '');
      const last = (e.lastName || '').trim();
      return init ? `${init} ${last}` : last;
    })
    .filter(Boolean);
  if (formatted.length === 0) return '';
  if (formatted.length === 1) return formatted[0];
  if (formatted.length === 2) return `${formatted[0]} & ${formatted[1]}`;
  return `${formatted.slice(0, -1).join(', ')}, & ${formatted[formatted.length - 1]}`;
}

function escHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Returns structured segments [{ text, italic }] so both HTML Preview and OOXML .docx render identically.
 */
export function formatApaUpiSegments(ref) {
  const segs = [];
  const push = (text, italic = false) => {
    if (text) segs.push({ text, italic });
  };

  const isEditorAsAuthor = ref.isEditorAsAuthor && ref.type === 'book';
  const authorStr = formatAuthorsListBib(ref.authors, isEditorAsAuthor);
  const yearStr = (ref.year || '').trim() || 't.t.';
  const datePart = ref.datePublished ? `${yearStr}, ${ref.datePublished}` : yearStr;
  const title = toUpiTitleCase((ref.title || 'Tanpa Judul').trim().replace(/\.$/, ''));
  const sourceName = ref.sourceName ? toUpiTitleCase(ref.sourceName.trim().replace(/[.,]$/, '')) : '';

  push(`${authorStr}${authorStr.endsWith('.') ? '' : '.'} (${datePart}). `);

  switch (ref.type) {
    case 'book': {
      push(title, true);
      if (ref.edition) push(` (${ref.edition})`);
      push('.');
      if (ref.city || ref.publisher) {
        push(` ${ref.city ? `${ref.city}: ` : ''}${ref.publisher || ''}.`);
      }
      break;
    }
    case 'book_chapter': {
      push(`${title}. `);
      const ed = formatEditorInline(ref.editors);
      if (ed) push(`Dalam ${ed} (Penyunting), `);
      if (sourceName) push(sourceName, true);
      if (ref.pages) push(` (hlm. ${ref.pages})`);
      push('.');
      if (ref.city || ref.publisher) {
        push(` ${ref.city ? `${ref.city}: ` : ''}${ref.publisher || ''}.`);
      }
      break;
    }
    case 'journal': {
      push(`${title}. `);
      if (sourceName) {
        push(sourceName, true);
        push(', ');
      }
      if (ref.volume) push(ref.volume, true);
      if (ref.issue) push(`(${ref.issue})`);
      if (ref.pages) push(`, ${ref.pages}`);
      push('.');
      if (ref.doi) {
        const doiUrl = ref.doi.startsWith('http') ? ref.doi : `https://doi.org/${ref.doi}`;
        push(` doi: ${doiUrl}`);
      }
      break;
    }
    case 'thesis': {
      push(title, true);
      push(`. (${ref.thesisType || 'Skripsi'}). `);
      const loc = [sourceName, ref.publisher, ref.city].filter(Boolean).join(', ');
      if (loc) push(`${loc}.`);
      break;
    }
    case 'proceedings': {
      push(`"${title}". `);
      const ed = formatEditorInline(ref.editors);
      if (ed) push(`Dalam ${ed} (Penyunting), `);
      if (sourceName) push(sourceName, true);
      if (ref.pages) push(` (hlm. ${ref.pages})`);
      push('.');
      if (ref.city || ref.publisher) {
        push(` ${ref.city ? `${ref.city}: ` : ''}${ref.publisher || ''}.`);
      }
      break;
    }
    case 'government': {
      push(title, true);
      push('.');
      if (ref.city || ref.publisher) {
        push(` ${ref.city ? `${ref.city}: ` : ''}${ref.publisher || ''}.`);
      }
      break;
    }
    case 'newspaper': {
      push(`"${title}". `);
      if (sourceName) push(sourceName, true);
      if (ref.pages) push(`, hlm. ${ref.pages}`);
      push('.');
      break;
    }
    case 'website': {
      push(title, true);
      push('. [Online].');
      if (ref.url) push(` Diakses dari ${ref.url}`);
      break;
    }
    default: {
      push(title, true);
      push('.');
    }
  }

  return segs;
}

export function formatApaUpiHtml(ref) {
  return formatApaUpiSegments(ref)
    .map((s) => (s.italic ? `<em>${escHtml(s.text)}</em>` : escHtml(s.text)))
    .join('');
}

export function formatApaUpiPlain(ref) {
  return formatApaUpiSegments(ref)
    .map((s) => s.text)
    .join('');
}

export function sortReferencesApa(refs = []) {
  return [...refs].sort((a, b) => {
    const aKey = formatApaUpiPlain(a).toLowerCase();
    const bKey = formatApaUpiPlain(b).toLowerCase();
    return aKey.localeCompare(bKey, 'id');
  });
}

/**
 * Format in-text citation per UPI 2024 hlm. 36-37
 * style: 'parenthetical' -> (Nama, 2020) | 'narrative' -> Nama (2020)
 */
export function formatInTextCitation(ref, { style = 'parenthetical', page = '', isSubsequent = false } = {}) {
  if (!ref) return '(Referensi Dihapus)';
  const authors = (ref.authors || []).filter((a) => (a.lastName || a.firstName || '').trim());
  const year = (ref.year || '').trim() || 't.t.';
  const pagePart = page ? `, hlm. ${page}` : '';

  const names = authors.map((a) => (a.isInstitution ? (a.lastName || a.firstName).trim() : (a.lastName || a.firstName).trim()));
  let authorText = 'Tanpa nama';

  if (names.length === 1) {
    authorText = names[0];
  } else if (names.length === 2) {
    authorText = style === 'parenthetical' ? `${names[0]} & ${names[1]}` : `${names[0]} dan ${names[1]}`;
  } else if (names.length >= 3) {
    // APA 7th: >= 3 penulis langsung "Nama dkk." tanpa koma sebelum dkk.
    authorText = `${names[0]} dkk.`;
  }

  if (style === 'narrative') {
    return `${authorText} (${year}${pagePart})`;
  }
  return `(${authorText}, ${year}${pagePart})`;
}

/**
 * Fetch metadata from DOI via backend proxy (/api/doi) to avoid CORS issues.
 */
export async function fetchDoiMetadata(doi) {
  const cleanDoi = doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  if (!cleanDoi) throw new Error('DOI tidak boleh kosong');

  const res = await fetch(`/api/doi?doi=${encodeURIComponent(cleanDoi)}`);
  if (!res.ok) {
    throw new Error('DOI tidak ditemukan di CrossRef. Silakan lanjutkan input secara manual.');
  }
  const data = await res.json();
  if (!data || !data.ok || !data.item) {
    throw new Error(data?.error || 'Metadata DOI tidak tersedia. Silakan isi manual.');
  }
  return data.item;
}

/**
 * Lightweight BibTeX (.bib) parser for Mendeley / Zotero exports
 */
export function parseBibTeX(bibText) {
  const results = [];
  const entries = bibText.split(/@(?=[a-zA-Z]+\s*\{)/).filter((e) => e.trim());

  for (const raw of entries) {
    const typeMatch = raw.match(/^([a-zA-Z]+)\s*\{([^,]*),([\s\S]*)\}\s*$/);
    if (!typeMatch) continue;
    const bibType = typeMatch[1].toLowerCase();
    const body = typeMatch[3];

    const fields = {};
    const fieldRegex = /([a-zA-Z0-9_-]+)\s*=\s*(?:\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g;
    let m;
    while ((m = fieldRegex.exec(body)) !== null) {
      fields[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '').replace(/\s+/g, ' ').trim();
    }

    const authors = (fields.author || '')
      .split(/\s+and\s+/i)
      .map((a) => a.trim())
      .filter(Boolean)
      .map((a) => {
        if (a.includes(',')) {
          const [last, first] = a.split(',').map((s) => s.trim());
          return { firstName: first || '', lastName: last || '' };
        }
        const parts = a.split(/\s+/);
        const last = parts.pop() || '';
        return { firstName: parts.join(' '), lastName: last };
      });

    let type = 'journal';
    if (bibType === 'book') type = 'book';
    else if (bibType === 'incollection' || bibType === 'inbook') type = 'book_chapter';
    else if (bibType === 'inproceedings' || bibType === 'conference') type = 'proceedings';
    else if (bibType === 'phdthesis' || bibType === 'mastersthesis') type = 'thesis';
    else if (bibType === 'misc' || bibType === 'online') type = 'website';

    results.push({
      id: `ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      authors: authors.length ? authors : [{ firstName: '', lastName: 'Tanpa nama' }],
      year: fields.year || 't.t.',
      title: (fields.title || '').replace(/[{}]/g, ''),
      sourceName: fields.journal || fields.booktitle || fields.school || '',
      volume: fields.volume || '',
      issue: fields.number || '',
      pages: (fields.pages || '').replace('--', '-'),
      city: fields.address || '',
      publisher: fields.publisher || '',
      doi: fields.doi || '',
      url: fields.url || '',
    });
  }
  return results;
}

/**
 * RIS (.ris) parser — default export format from Mendeley Reference Manager / Desktop & Zotero
 */
export function parseRIS(risText) {
  const results = [];
  const records = risText.split(/\r?\nER\s*-\s*/).filter((r) => r.trim());
  for (const rec of records) {
    const lines = rec.split(/\r?\n/);
    const map = {};
    const authors = [];
    for (const line of lines) {
      const m = line.match(/^([A-Z0-9]{2})\s*-\s*(.*)$/);
      if (!m) continue;
      const [, tag, valRaw] = m;
      const val = valRaw.trim();
      if (!val) continue;
      if (tag === 'AU' || tag === 'A1') {
        if (val.includes(',')) {
          const [last, first] = val.split(',').map((s) => s.trim());
          authors.push({ firstName: first || '', lastName: last || '' });
        } else {
          const parts = val.split(/\s+/);
          const last = parts.pop() || '';
          authors.push({ firstName: parts.join(' '), lastName: last });
        }
      } else if (!map[tag]) {
        map[tag] = val;
      }
    }
    const title = map.TI || map.T1 || '';
    if (!title) continue;
    const ty = (map.TY || 'JOUR').toUpperCase();
    let type = 'journal';
    if (ty === 'BOOK') type = 'book';
    else if (ty === 'CHAP') type = 'book_chapter';
    else if (ty === 'CONF' || ty === 'CPAPER') type = 'proceedings';
    else if (ty === 'THES') type = 'thesis';
    else if (ty === 'NEWS') type = 'newspaper';
    else if (ty === 'ELEC' || ty === 'ICOMM') type = 'website';
    else if (ty === 'RPRT' || ty === 'GOVDOC') type = 'government';

    const yearMatch = (map.PY || map.Y1 || map.DA || '').match(/\d{4}/);
    const pages = map.SP && map.EP ? `${map.SP}-${map.EP}` : (map.SP || '');

    results.push({
      id: `ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      authors: authors.length ? authors : [{ firstName: '', lastName: 'Tanpa nama' }],
      year: yearMatch ? yearMatch[0] : 't.t.',
      title,
      sourceName: map.JO || map.JF || map.T2 || map.BT || '',
      volume: map.VL || '',
      issue: map.IS || '',
      pages,
      city: map.CY || '',
      publisher: map.PB || '',
      doi: map.DO || '',
      url: map.UR || '',
    });
  }
  return results;
}

/**
 * CSL-JSON (.json) parser — supported by Mendeley Reference Manager & Zotero
 */
export function parseCslJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const results = [];
  for (const item of arr) {
    if (!item || !item.title) continue;
    const authors = (item.author || []).map((a) =>
      a.literal
        ? { firstName: '', lastName: a.literal, isInstitution: true }
        : { firstName: a.given || '', lastName: a.family || '' }
    );
    const yearParts = item.issued?.['date-parts']?.[0] || [];
    const cslType = (item.type || '').toLowerCase();
    let type = 'journal';
    if (cslType === 'book') type = 'book';
    else if (cslType === 'chapter') type = 'book_chapter';
    else if (cslType === 'paper-conference') type = 'proceedings';
    else if (cslType === 'thesis') type = 'thesis';
    else if (cslType === 'article-newspaper') type = 'newspaper';
    else if (cslType === 'webpage') type = 'website';
    else if (cslType === 'report') type = 'government';

    results.push({
      id: `ref_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      type,
      authors: authors.length ? authors : [{ firstName: '', lastName: 'Tanpa nama' }],
      year: yearParts[0] ? String(yearParts[0]) : 't.t.',
      title: String(item.title || ''),
      sourceName: String(item['container-title'] || ''),
      volume: String(item.volume || ''),
      issue: String(item.issue || ''),
      pages: String(item.page || ''),
      city: String(item['publisher-place'] || ''),
      publisher: String(item.publisher || ''),
      doi: String(item.DOI || ''),
      url: String(item.URL || ''),
    });
  }
  return results;
}

export function parseMendeleyFile(filename, text) {
  const lower = (filename || '').toLowerCase();
  if (lower.endsWith('.ris')) return parseRIS(text);
  if (lower.endsWith('.json')) return parseCslJson(text);
  // Auto-detect RIS content even if .txt
  if (/^\s*TY\s*-\s*/m.test(text)) return parseRIS(text);
  return parseBibTeX(text);
}

/**
 * Export project references to RIS (.ris) so user can import directly into Mendeley / Zotero in 1 click!
 */
export function exportReferencesToRIS(refs = []) {
  const typeMap = {
    book: 'BOOK',
    book_chapter: 'CHAP',
    journal: 'JOUR',
    thesis: 'THES',
    proceedings: 'CONF',
    government: 'RPRT',
    newspaper: 'NEWS',
    website: 'ELEC',
  };
  const blocks = [];
  for (const r of refs) {
    const lines = [`TY  - ${typeMap[r.type] || 'GEN'}`];
    for (const a of r.authors || []) {
      const name = a.isInstitution
        ? `${(a.lastName || a.firstName || '').trim()},`
        : [a.lastName, a.firstName].filter(Boolean).join(', ').trim();
      if (name && name !== ',') lines.push(`AU  - ${name}`);
    }
    if (r.title) lines.push(`TI  - ${r.title.trim()}`);
    if (r.sourceName) lines.push(`${r.type === 'journal' ? 'JO' : 'T2'}  - ${r.sourceName.trim()}`);
    if (r.year && r.year !== 't.t.') lines.push(`PY  - ${r.year.trim()}`);
    if (r.volume) lines.push(`VL  - ${r.volume.trim()}`);
    if (r.issue) lines.push(`IS  - ${r.issue.trim()}`);
    if (r.pages) {
      const [sp, ep] = r.pages.split(/[-–—]/).map((s) => s.trim());
      if (sp) lines.push(`SP  - ${sp}`);
      if (ep) lines.push(`EP  - ${ep}`);
    }
    if (r.city) lines.push(`CY  - ${r.city.trim()}`);
    if (r.publisher) lines.push(`PB  - ${r.publisher.trim()}`);
    if (r.doi) lines.push(`DO  - ${r.doi.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')}`);
    if (r.url) lines.push(`UR  - ${r.url.trim()}`);
    lines.push('ER  - ');
    blocks.push(lines.join('\r\n'));
  }
  return blocks.join('\r\n\r\n') + '\r\n';
}
