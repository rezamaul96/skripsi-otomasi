// Interactive Typo, KBBI Baku/Tidak Baku, UPI 2024 Punctuation & Foreign Italic Checker
// Strictly Human-in-the-Loop: never modifies text without explicit Approve from the user.

export const KBBI_NON_STANDARD = {
  analisa: 'analisis',
  praktek: 'praktik',
  resiko: 'risiko',
  aktifitas: 'aktivitas',
  efektifitas: 'efektivitas',
  produktifitas: 'produktivitas',
  kreatifitas: 'kreativitas',
  objektifitas: 'objektivitas',
  subjektifitas: 'subjektivitas',
  kwalitas: 'kualitas',
  kwantitas: 'kuantitas',
  metoda: 'metode',
  sistim: 'sistem',
  teoritis: 'teoretis',
  obyek: 'objek',
  subyek: 'subjek',
  hipotesa: 'hipotesis',
  sintesa: 'sintesis',
  diagnosa: 'diagnosis',
  formil: 'formal',
  konkrit: 'konkret',
  standard: 'standar',
  standarisasi: 'standardisasi',
  tehnik: 'teknik',
  teknologi: 'teknologi',
  jadual: 'jadwal',
  sekedar: 'sekadar',
  merubah: 'mengubah',
  dirubah: 'diubah',
  karna: 'karena',
  cuman: 'cuma',
  gimana: 'bagaimana',
  nggak: 'tidak',
  enggak: 'tidak',
  gak: 'tidak',
  yg: 'yang',
  dgn: 'dengan',
  utk: 'untuk',
  dlm: 'dalam',
  tsb: 'tersebut',
  pd: 'pada',
  tdk: 'tidak',
  sdh: 'sudah',
  blm: 'belum',
  kalo: 'kalau',
  nasehat: 'nasihat',
  ijin: 'izin',
  ijazah: 'ijazah',
  ijasah: 'ijazah',
  hierarki: 'hierarki',
  hirarki: 'hierarki',
  prosentase: 'persentase',
  presentase: 'persentase',
  pihak: 'pihak',
  fihak: 'pihak',
  faham: 'paham',
  fikir: 'pikir',
  pikir: 'pikir',
  ketrampilan: 'keterampilan',
  terampil: 'terampil',
  trampil: 'terampil',
  hakekat: 'hakikat',
  katagori: 'kategori',
  komplek: 'kompleks',
  kongkrit: 'konkret',
  kreatif: 'kreatif',
  kreatip: 'kreatif',
  managemen: 'manajemen',
  menejmen: 'manajemen',
  materil: 'materiel',
  modern: 'modern',
  moderen: 'modern',
  narasumber: 'narasumber',
  nara: 'nara',
  peduli: 'peduli',
  perduli: 'peduli',
  pengaruh: 'pengaruh',
  pengraruh: 'pengaruh',
  perhatikan: 'perhatikan',
  prihatin: 'prihatin',
  propinsi: 'provinsi',
  rapi: 'rapi',
  rapih: 'rapi',
  rubah: 'ubah',
  saksama: 'saksama',
  seksama: 'saksama',
  sederhana: 'sederhana',
  silakan: 'silakan',
  silahkan: 'silakan',
  stres: 'stres',
  stress: 'stres',
  survey: 'survei',
  syarat: 'syarat',
  sarat: 'syarat',
  tanggungjawab: 'tanggung jawab',
  kerjasama: 'kerja sama',
  terimakasih: 'terima kasih',
  olahraga: 'olahraga',
  olah: 'olah',
  orangtua: 'orang tua',
  pasca: 'pasca',
  penelitian: 'penelitian',
  penelitan: 'penelitian',
  penelitiaan: 'penelitian',
  mahasiswa: 'mahasiswa',
  mahasiwa: 'mahasiswa',
  pembelajaran: 'pembelajaran',
  pembejalaran: 'pembelajaran',
  berdasarkan: 'berdasarkan',
  berdasaarkan: 'berdasarkan',
  menggunakan: 'menggunakan',
  mengunakan: 'menggunakan',
  merupakan: 'merupakan',
  merupkan: 'merupakan',
  terhadap: 'terhadap',
  terhdap: 'terhadap',
  sehingga: 'sehingga',
  sehinga: 'sehingga',
  dimana: 'di mana',
  disini: 'di sini',
  disana: 'di sana',
  diatas: 'di atas',
  dibawah: 'di bawah',
  didalam: 'di dalam',
  diluar: 'di luar',
  disamping: 'di samping',
  diantara: 'di antara',
  kemana: 'ke mana',
  kesini: 'ke sini',
  kesana: 'ke sana',
};

// Remove identity mappings
Object.keys(KBBI_NON_STANDARD).forEach((k) => {
  if (KBBI_NON_STANDARD[k] === k) delete KBBI_NON_STANDARD[k];
});

export const COMMON_FOREIGN_TERMS = [
  'online', 'offline', 'framework', 'feedback', 'software', 'hardware', 'website',
  'database', 'smartphone', 'e-learning', 'blended', 'learning', 'platform',
  'download', 'upload', 'update', 'interface', 'user', 'dashboard', 'sample',
  'sampling', 'random', 'pretest', 'posttest', 'treatment', 'scoring', 'coding',
  'workshop', 'coaching', 'clinic', 'background', 'output', 'input', 'outcome',
  'impact', 'factor', 'world', 'class', 'university', 'self-plagiarism',
  'copy', 'paste', 'draft', 'review', 'literature', 'scoping', 'narrative',
];

function preserveCase(original, replacement) {
  if (!original) return replacement;
  if (original === original.toUpperCase() && original.length > 1) {
    return replacement.toUpperCase();
  }
  if (original[0] === original[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function makeSnippet(text, start, end) {
  const s = Math.max(0, start - 32);
  const e = Math.min(text.length, end + 32);
  const prefix = s > 0 ? '...' : '';
  const suffix = e < text.length ? '...' : '';
  return `${prefix}${text.slice(s, e)}${suffix}`;
}

export function scanTextForFindings(text, contextInfo, { customDictionary = [], ignoredFindingIds = [] } = {}) {
  if (!text || !text.trim()) return [];
  const findings = [];
  const customSet = new Set(customDictionary.map((w) => w.toLowerCase()));
  const ignoredSet = new Set(ignoredFindingIds);

  const addFinding = ({ ruleType, original, suggestion, reason, index, length }) => {
    const id = `${contextInfo.targetKey}::${ruleType}::${original.toLowerCase()}::${index}`;
    if (ignoredSet.has(id)) return;
    if (customSet.has(original.toLowerCase())) return;
    findings.push({
      id,
      ruleType, // 'kbbi' | 'punctuation' | 'duplicate' | 'foreign'
      original,
      suggestion,
      reason,
      index,
      length,
      snippet: makeSnippet(text, index, index + length),
      ...contextInfo,
    });
  };

  // 1. KBBI Non-Standard & Common Typos (word boundaries, skip inside [@ref:...] or [@xref:...])
  const maskedText = text.replace(/\[@(?:ref|xref):[^\]]+\]/g, (m) => ' '.repeat(m.length));

  const wordRegex = /\b([A-Za-zÀ-ÿ-]+)\b/g;
  let m;
  while ((m = wordRegex.exec(maskedText)) !== null) {
    const word = m[1];
    const lower = word.toLowerCase();
    if (KBBI_NON_STANDARD[lower]) {
      const sug = preserveCase(word, KBBI_NON_STANDARD[lower]);
      addFinding({
        ruleType: 'kbbi',
        original: word,
        suggestion: sug,
        reason: `Kata tidak baku / typo menurut KBBI. Bentuk baku: "${sug}".`,
        index: m.index,
        length: word.length,
      });
    }
  }

  // 2. Duplicate consecutive words ("yang yang", "dari dari")
  const dupRegex = /\b([A-Za-zÀ-ÿ]{2,})\s+\1\b/gi;
  while ((m = dupRegex.exec(maskedText)) !== null) {
    addFinding({
      ruleType: 'duplicate',
      original: m[0],
      suggestion: m[1],
      reason: 'Pengulangan kata yang tidak disengaja.',
      index: m.index,
      length: m[0].length,
    });
  }

  // 3. UPI 2024 Punctuation Rules (hlm. 28-33)
  // 3a. Colon after "adalah" or "yaitu" (dilarang di hlm. 32)
  const colonRule = /\b(adalah|yaitu)\s*:/gi;
  while ((m = colonRule.exec(maskedText)) !== null) {
    addFinding({
      ruleType: 'punctuation',
      original: m[0],
      suggestion: m[1],
      reason: 'Pedoman UPI 2024 hlm. 32: Tanda titik dua (:) tidak digunakan setelah kata "adalah" atau "yaitu".',
      index: m.index,
      length: m[0].length,
    });
  }

  // 3b. Period after measurement units in mid-sentence ("20 cm. ") — hlm. 30
  const unitDotRule = /\b(\d+\s*(?:cm|mm|km|kg|gr|ml|m))\.\s+(?=[a-z])/g;
  while ((m = unitDotRule.exec(maskedText)) !== null) {
    addFinding({
      ruleType: 'punctuation',
      original: `${m[1]}.`,
      suggestion: m[1],
      reason: 'Pedoman UPI 2024 hlm. 30: Tanda titik tidak ditambahkan setelah satuan ukuran di tengah kalimat.',
      index: m.index,
      length: m[1].length + 1,
    });
  }

  // 3c. Space before punctuation ("kata ," or "kata .")
  const spaceBeforePunct = /(\S)\s+([,.;:?!])/g;
  while ((m = spaceBeforePunct.exec(maskedText)) !== null) {
    addFinding({
      ruleType: 'punctuation',
      original: m[0],
      suggestion: `${m[1]}${m[2]}`,
      reason: 'Tidak boleh ada spasi sebelum tanda baca.',
      index: m.index,
      length: m[0].length,
    });
  }

  // 3d. Double spaces
  const dblSpace = / {2,}/g;
  while ((m = dblSpace.exec(maskedText)) !== null) {
    addFinding({
      ruleType: 'punctuation',
      original: m[0],
      suggestion: ' ',
      reason: 'Spasi ganda terdeteksi.',
      index: m.index,
      length: m[0].length,
    });
  }

  return findings;
}

export function scanProjectForTypos(project) {
  const opts = project.proofreading || {};
  const allFindings = [];

  // Scan Kata Pengantar & Abstrak ID (skip Abstrak EN since it's English)
  if (project.frontMatter?.kataPengantar) {
    allFindings.push(
      ...scanTextForFindings(
        project.frontMatter.kataPengantar,
        { locationLabel: 'Kata Pengantar', targetType: 'frontMatter', targetField: 'kataPengantar', targetKey: 'fm:kp' },
        opts
      )
    );
  }
  if (project.frontMatter?.abstrakId) {
    allFindings.push(
      ...scanTextForFindings(
        project.frontMatter.abstrakId,
        { locationLabel: 'Abstrak (ID)', targetType: 'frontMatter', targetField: 'abstrakId', targetKey: 'fm:absId' },
        opts
      )
    );
  }

  // Scan Chapters & Sections (strictly exclude blockquotes / direct quotes!)
  (project.chapters || []).forEach((chap) => {
    const scanBlocks = (blocks, locLabel, navId) => {
      (blocks || []).forEach((blk) => {
        if (blk.type === 'paragraph' && blk.text) {
          allFindings.push(
            ...scanTextForFindings(
              blk.text,
              {
                locationLabel: locLabel,
                targetType: 'block',
                blockId: blk.id,
                navId,
                targetKey: `blk:${blk.id}`,
              },
              opts
            )
          );
        }
      });
    };

    scanBlocks(chap.introBlocks, `BAB ${chap.romanNumber}`, chap.id);

    const walk = (sections) => {
      (sections || []).forEach((sec) => {
        scanBlocks(sec.blocks, `BAB ${chap.romanNumber} › ${sec.title}`, sec.id);
        if (sec.children?.length) walk(sec.children);
      });
    };
    walk(chap.sections);
  });

  return allFindings;
}

export function applyFindingToProject(project, finding) {
  const replaceAt = (str) => {
    if (!str) return str;
    // Verify exact match at index first; fallback to first occurrence
    if (str.slice(finding.index, finding.index + finding.length) === finding.original) {
      return str.slice(0, finding.index) + finding.suggestion + str.slice(finding.index + finding.length);
    }
    return str.replace(finding.original, finding.suggestion);
  };

  if (finding.targetType === 'frontMatter') {
    project.frontMatter[finding.targetField] = replaceAt(project.frontMatter[finding.targetField]);
    return true;
  }

  if (finding.targetType === 'block') {
    const updateBlocks = (blocks) => {
      for (const blk of blocks || []) {
        if (blk.id === finding.blockId && blk.text) {
          blk.text = replaceAt(blk.text);
          return true;
        }
      }
      return false;
    };
    for (const chap of project.chapters || []) {
      if (updateBlocks(chap.introBlocks)) return true;
      const walk = (secs) => {
        for (const s of secs || []) {
          if (updateBlocks(s.blocks)) return true;
          if (s.children?.length && walk(s.children)) return true;
        }
        return false;
      };
      if (walk(chap.sections)) return true;
    }
  }
  return false;
}
