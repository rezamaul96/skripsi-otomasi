// Pre-Flight Compliance Checker (Pedoman Karya Ilmiah UPI Edisi 2024)

import { DOCUMENT_MODES } from './presets.js';
import { countWords } from './numbering.js';

export function runComplianceChecks(project) {
  const checks = [];
  const meta = project.metadata || {};
  const fm = project.frontMatter || {};
  const modeInfo = DOCUMENT_MODES[project.mode] || DOCUMENT_MODES.skripsi;

  const push = (severity, ruleRef, title, detail, navTarget) => {
    checks.push({ severity, ruleRef, title, detail, navTarget });
  };

  // 1. Identitas Wajib
  const missingMeta = [];
  if (!meta.title || meta.title.includes('JUDUL PENELITIAN')) missingMeta.push('Judul');
  if (!meta.authorName || meta.authorName.includes('Nama Lengkap')) missingMeta.push('Nama Mahasiswa');
  if (!meta.nim || meta.nim === '2100000') missingMeta.push('NIM');
  if (!meta.studyProgram) missingMeta.push('Program Studi');
  if (missingMeta.length) {
    push('error', 'Lampiran 1-2', 'Data Identitas Belum Lengkap', `Perlu diisi/diperbarui: ${missingMeta.join(', ')}.`, 'identity');
  } else {
    push('pass', 'Lampiran 1-2', 'Identitas Cover Lengkap', 'Judul, nama, NIM, dan program studi sudah terisi.', 'identity');
  }

  // 2. Afiliasi Resmi UPI (Bab V.A poin 5b)
  const univ = (meta.university || '').trim();
  if (/^upi$/i.test(univ) || /indonesian education university/i.test(univ)) {
    push(
      'error',
      'Bab V.A hlm. 46',
      'Afiliasi Tidak Boleh Disingkat "UPI"',
      'Pedoman UPI 2024 mewajibkan penulisan lengkap "Universitas Pendidikan Indonesia".',
      'identity'
    );
  } else {
    push('pass', 'Bab V.A hlm. 46', 'Afiliasi Universitas Valid', `Afiliasi tertulis: "${univ}".`, 'identity');
  }

  // 3. Abstrak (kecuali proposal)
  if (project.mode !== 'proposal') {
    const idWords = countWords(fm.abstrakId);
    const enWords = countWords(fm.abstrakEn);

    if (idWords === 0) {
      push('error', 'Bab III.A hlm. 22', 'Abstrak Bahasa Indonesia Kosong', `Wajib diisi (${modeInfo.abstractMin}–${modeInfo.abstractMax} kata).`, 'abstract');
    } else if (idWords < modeInfo.abstractMin || idWords > modeInfo.abstractMax) {
      push('warning', 'Bab III.A hlm. 22', `Panjang Abstrak ID: ${idWords} kata`, `Standar UPI: ${modeInfo.abstractMin}–${modeInfo.abstractMax} kata.`, 'abstract');
    } else {
      push('pass', 'Bab III.A hlm. 22', `Abstrak ID Ideal (${idWords} kata)`, 'Memenuhi batas panjang kata Pedoman UPI 2024.', 'abstract');
    }

    if (enWords === 0) {
      push('warning', 'Bab III.A hlm. 22', 'Abstract Bahasa Inggris Kosong', 'Pedoman UPI 2024 mewajibkan abstrak dalam Bahasa Indonesia dan Bahasa Inggris.', 'abstract');
    } else if (enWords < modeInfo.abstractMin || enWords > modeInfo.abstractMax) {
      push('warning', 'Bab III.A hlm. 22', `Panjang Abstract EN: ${enWords} kata`, `Standar UPI: ${modeInfo.abstractMin}–${modeInfo.abstractMax} kata.`, 'abstract');
    } else {
      push('pass', 'Bab III.A hlm. 22', `Abstract EN Ideal (${enWords} kata)`, 'Memenuhi batas panjang kata.', 'abstract');
    }
  }

  // 4. Judul Sub-bab & Caption Tabel Tanpa Titik Akhir (hlm. 30 & 34)
  const trailingDotIssues = [];
  const citedRefIds = new Set();
  const allBodyTexts = [];
  const scanBlocks = (blocks, loc) => {
    (blocks || []).forEach((blk) => {
      if (blk.type === 'table' && blk.tableData?.caption?.trim().endsWith('.')) {
        trailingDotIssues.push(`Caption tabel "${blk.tableData.caption}" di ${loc}`);
      }
      if (blk.text) {
        allBodyTexts.push(blk.text);
        const matches = blk.text.matchAll(/\[@ref:([^:\]]+)/g);
        for (const m of matches) citedRefIds.add(m[1]);
      }
      if (blk.listItems) {
        for (const it of blk.listItems) {
          if (typeof it === 'string') allBodyTexts.push(it);
          else {
            if (it?.text) allBodyTexts.push(it.text);
            if (it?.detail) allBodyTexts.push(it.detail);
          }
        }
      }
      if (blk.figureData?.source) allBodyTexts.push(blk.figureData.source);
    });
  };

  (project.chapters || []).forEach((chap) => {
    if (chap.title.trim().endsWith('.')) trailingDotIssues.push(`Judul BAB ${chap.romanNumber}`);
    scanBlocks(chap.introBlocks, `BAB ${chap.romanNumber}`);
    const walk = (secs) => {
      (secs || []).forEach((s) => {
        if (s.title.trim().endsWith('.')) trailingDotIssues.push(`Sub-bab "${s.title}"`);
        scanBlocks(s.blocks, s.title);
        if (s.children?.length) walk(s.children);
      });
    };
    walk(chap.sections);
  });

  if (trailingDotIssues.length > 0) {
    push(
      'warning',
      'Bab III.D hlm. 30 & 34',
      `${trailingDotIssues.length} Judul/Caption Diakhiri Titik`,
      `Tanda titik tidak dipakai di akhir judul/subjudul/tabel: ${trailingDotIssues.slice(0, 3).join('; ')}.`,
      project.chapters?.[0]?.id || 'identity'
    );
  } else {
    push('pass', 'Bab III.D hlm. 30 & 34', 'Format Judul & Caption Bersih', 'Tidak ada tanda titik terlarang pada judul sub-bab atau tabel.', 'identity');
  }

  // 5. Konsistensi Sitasi <-> Daftar Pustaka (hlm. 38) — deteksi baik token maupun sitasi teks bersih
  const refIds = new Set((project.references || []).map((r) => r.id));
  const fullBodyLower = allBodyTexts.join('\n').toLowerCase();
  const isRefCitedInText = (r) => {
    if (citedRefIds.has(r.id)) return true;
    const firstAuthor = (r.authors?.[0]?.lastName || r.authors?.[0]?.firstName || '').trim().toLowerCase();
    const year = (r.year || '').trim().toLowerCase();
    return Boolean(firstAuthor && year && fullBodyLower.includes(firstAuthor) && fullBodyLower.includes(year));
  };
  const uncitedRefs = (project.references || []).filter((r) => !isRefCitedInText(r));
  const missingRefs = [...citedRefIds].filter((id) => !refIds.has(id));

  if ((project.references || []).length === 0) {
    push('warning', 'Bab III.E hlm. 38', 'Daftar Pustaka Masih Kosong', 'Tambahkan minimal referensi yang Anda kutip di tab Referensi.', 'references');
  } else if (missingRefs.length > 0) {
    push('error', 'Bab III.E hlm. 38', `${missingRefs.length} Sitasi Yatim Ditemukan`, 'Ada kutipan di teks yang referensinya sudah dihapus dari Daftar Pustaka.', 'references');
  } else if (uncitedRefs.length > 0) {
    push(
      'warning',
      'Bab III.E hlm. 38',
      `${uncitedRefs.length} Referensi Belum Dikutip di Teks`,
      'Pedoman UPI hlm. 38: Semua sumber di Daftar Pustaka harus dikutip pada isi teks.',
      'references'
    );
  } else {
    push('pass', 'Bab III.E hlm. 38', 'Sitasi & Daftar Pustaka Sinkron', `Semua ${refIds.size} referensi telah dikutip dengan konsisten.`, 'references');
  }

  return checks;
}
