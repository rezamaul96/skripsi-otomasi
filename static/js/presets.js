// Presets & Factory for SkripsiFormat (Standar Pedoman Karya Ilmiah UPI Edisi 2024)

export const UPI_FACULTIES = [
  'KAMPUS UPI DI TASIKMALAYA',
  'KAMPUS UPI DI CIBIRU',
  'KAMPUS UPI DI SUMEDANG',
  'KAMPUS UPI DI PURWAKARTA',
  'KAMPUS UPI DI SERANG',
  'FAKULTAS ILMU PENDIDIKAN',
  'FAKULTAS PENDIDIKAN ILMU PENGETAHUAN SOSIAL',
  'FAKULTAS PENDIDIKAN BAHASA DAN SASTRA',
  'FAKULTAS PENDIDIKAN MATEMATIKA DAN ILMU PENGETAHUAN ALAM',
  'FAKULTAS PENDIDIKAN TEKNOLOGI DAN KEJURUAN',
  'FAKULTAS PENDIDIKAN OLAHRAGA DAN KESEHATAN',
  'FAKULTAS PENDIDIKAN EKONOMI DAN BISNIS',
  'FAKULTAS PENDIDIKAN SENI DAN DESAIN',
  'SEKOLAH PASCASARJANA',
];

export const DOCUMENT_MODES = {
  proposal: {
    id: 'proposal',
    label: 'Proposal Skripsi',
    coverType: 'PROPOSAL SKRIPSI',
    degreePrefix: 'diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Sarjana',
    abstractMin: 150,
    abstractMax: 250,
    advisorRoles: ['Dosen Pembimbing Akademik'],
  },
  skripsi: {
    id: 'skripsi',
    label: 'Skripsi (S1/D4)',
    coverType: 'SKRIPSI',
    degreePrefix: 'diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Sarjana',
    abstractMin: 150,
    abstractMax: 250,
    advisorRoles: ['Pembimbing I', 'Pembimbing II'],
  },
  tesis: {
    id: 'tesis',
    label: 'Tesis (S2)',
    coverType: 'TESIS',
    degreePrefix: 'diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Magister',
    abstractMin: 150,
    abstractMax: 300,
    advisorRoles: ['Pembimbing I', 'Pembimbing II'],
  },
  disertasi: {
    id: 'disertasi',
    label: 'Disertasi (S3)',
    coverType: 'DISERTASI',
    degreePrefix: 'diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Doktor',
    abstractMin: 150,
    abstractMax: 300,
    advisorRoles: ['Promotor', 'Kopromotor', 'Anggota'],
  },
};

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultFormatConfig() {
  return {
    presetId: 'upi-2024',
    paperSize: 'A4',
    marginsCm: { top: 4, bottom: 3, left: 4, right: 3 },
    fontFamily: 'Times New Roman',
    bodyFontSizePt: 12,
    chapterTitleSizePt: 14,
    subHeadingSizePt: 12,
    bodyLineSpacing: 1.5,
    tightLineSpacing: 1.0,
    subHeadingStyle: 'numeric', // 'numeric' (1.1, 1.1.1) | 'alpha' (A., 1., a.)
    firstLineIndentCm: 1.25,
    autoItalicForeign: true,
    pageNumberFirstChapter: 'bottom-center',
    pageNumberNextPages: 'top-right',
  };
}

function makeSection(title, level = 2, placeholderText = '') {
  return {
    id: uid('sec'),
    title,
    level,
    blocks: placeholderText
      ? [{ id: uid('blk'), type: 'paragraph', text: placeholderText }]
      : [],
    children: [],
  };
}

export function createDefaultChapters(mode = 'skripsi') {
  const bab1 = {
    id: uid('chap'),
    romanNumber: 'I',
    title: 'PENDAHULUAN',
    introBlocks: [],
    sections: [
      makeSection('Latar Belakang', 2, 'Uraikan konteks, fenomena, dan urgensi penelitian Anda di sini. Anda juga dapat langsung menempel (paste) teks dari Word atau Google Docs—sistem akan merapikannya secara otomatis ke Times New Roman 12 pt, spasi 1,5.'),
      makeSection('Rumusan Masalah', 2, 'Tuliskan pertanyaan penelitian yang ingin dijawab melalui penelitian ini.'),
      makeSection('Tujuan Penelitian', 2, 'Jelaskan tujuan yang hendak dicapai berdasarkan rumusan masalah.'),
      makeSection('Manfaat Penelitian', 2, 'Uraikan manfaat teoretis maupun manfaat praktis dari penelitian ini.'),
      makeSection('Ruang Lingkup Penelitian', 2, 'Jelaskan batasan dan cakupan penelitian agar tetap terfokus.'),
    ],
  };

  const bab2 = {
    id: uid('chap'),
    romanNumber: 'II',
    title: 'TINJAUAN PUSTAKA',
    introBlocks: [],
    sections: [
      makeSection('Kajian Teori', 2, 'Paparkan teori-teori utama yang menjadi landasan penelitian Anda.'),
      makeSection('Penelitian Terdahulu', 2, 'Rangkum hasil penelitian sebelumnya yang relevan beserta celah (gap) penelitiannya.'),
      makeSection('Kerangka Pemikiran', 2, 'Jelaskan alur kerangka berpikir yang menghubungkan teori dan variabel penelitian.'),
    ],
  };

  const bab3 = {
    id: uid('chap'),
    romanNumber: 'III',
    title: 'METODE PENELITIAN',
    introBlocks: [],
    sections: [
      makeSection('Desain Penelitian', 2, 'Jelaskan pendekatan dan desain penelitian yang digunakan.'),
      makeSection('Populasi dan Sampel', 2, 'Uraikan subjek, lokasi, populasi, serta teknik pengambilan sampel.'),
      makeSection('Teknik Pengumpulan Data', 2, 'Jelaskan instrumen dan teknik pengumpulan data yang digunakan.'),
      makeSection('Prosedur Analisis Data', 2, 'Uraikan tahapan pengolahan dan analisis data penelitian.'),
    ],
  };

  if (mode === 'proposal') {
    return [bab1, bab2, bab3];
  }

  if (mode === 'tesis' || mode === 'disertasi') {
    const bab4 = {
      id: uid('chap'),
      romanNumber: 'IV',
      title: 'HASIL PENELITIAN',
      introBlocks: [],
      sections: [
        makeSection('Temuan Utama Penelitian', 2, 'Sajikan temuan data penelitian dalam bentuk narasi, tabel, atau gambar.'),
      ],
    };
    const bab5 = {
      id: uid('chap'),
      romanNumber: 'V',
      title: 'PEMBAHASAN',
      introBlocks: [],
      sections: [
        makeSection('Interpretasi dan Diskusi Temuan', 2, 'Bandingkan hasil penelitian dengan teori dan penelitian terdahulu.'),
      ],
    };
    const bab6 = {
      id: uid('chap'),
      romanNumber: 'VI',
      title: mode === 'disertasi' ? 'SIMPULAN DAN IMPLIKASI' : 'SIMPULAN DAN SARAN',
      introBlocks: [],
      sections: [
        makeSection('Simpulan', 2, 'Ringkas jawaban atas rumusan masalah atau hipotesis penelitian.'),
        makeSection(mode === 'disertasi' ? 'Implikasi dan Rekomendasi' : 'Saran', 2, 'Berikan rekomendasi praktis maupun teoretis untuk penelitian selanjutnya.'),
      ],
    };
    return [bab1, bab2, bab3, bab4, bab5, bab6];
  }

  // Default: Skripsi (5 Bab sesuai Pedoman UPI 2024 hlm. 22-23)
  const bab4 = {
    id: uid('chap'),
    romanNumber: 'IV',
    title: 'HASIL DAN PEMBAHASAN',
    introBlocks: [],
    sections: [
      makeSection('Hasil Penelitian', 2, 'Paparkan data dan temuan penelitian secara sistematis melalui narasi, tabel, maupun grafik.'),
      makeSection('Pembahasan', 2, 'Interpretasikan hasil penelitian dan kaitkan dengan teori serta penelitian terdahulu.'),
    ],
  };

  const bab5 = {
    id: uid('chap'),
    romanNumber: 'V',
    title: 'SIMPULAN DAN SARAN',
    introBlocks: [],
    sections: [
      makeSection('Simpulan', 2, 'Sajikan ringkasan temuan utama yang menjawab seluruh rumusan masalah.'),
      makeSection('Saran', 2, 'Tuliskan saran aplikatif maupun rekomendasi untuk penelitian selanjutnya.'),
    ],
  };

  return [bab1, bab2, bab3, bab4, bab5];
}

export function createNewProject(mode = 'skripsi', title = '') {
  const modeInfo = DOCUMENT_MODES[mode] || DOCUMENT_MODES.skripsi;
  const now = new Date();
  const year = String(now.getFullYear());

  return {
    id: uid('proj'),
    mode,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    format: createDefaultFormatConfig(),
    metadata: {
      title: title || 'JUDUL PENELITIAN SKRIPSI ANDA',
      authorName: 'Nama Lengkap Mahasiswa',
      nim: '2100000',
      degreeLabel: 'Pendidikan',
      studyProgram: 'Pendidikan Guru Sekolah Dasar',
      facultyOrCampus: 'KAMPUS UPI DI TASIKMALAYA',
      university: 'Universitas Pendidikan Indonesia',
      year,
      city: 'Tasikmalaya',
      dateText: now.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }),
      logoDataUrl: '', // Kosong berarti gunakan default /assets/logo-upi.png
      advisors: modeInfo.advisorRoles.map((role) => ({
        role,
        name: `Nama ${role}, M.Pd.`,
        nip: '198001012005011001',
      })),
      headOfProgram: {
        name: 'Nama Ketua Program Studi, M.Pd.',
        nip: '197501012000031002',
      },
    },
    frontMatter: {
      kataPengantar: '',
      abstrakId: '',
      keywordsId: [],
      abstrakEn: '',
      keywordsEn: [],
      abbreviations: [],
    },
    chapters: createDefaultChapters(mode),
    references: [],
    appendices: [],
    proofreading: {
      customDictionary: ['UPI', 'Tasikmalaya', 'Kemendikbudristek', 'PUEBI', 'KBBI'],
      ignoredFindingIds: [],
    },
  };
}

export function generateKataPengantarTemplate(meta) {
  const pemb1 = meta.advisors[0]?.name || 'Pembimbing I';
  const pemb2 = meta.advisors[1]?.name;
  const kaprodi = meta.headOfProgram?.name || 'Ketua Program Studi';
  const jenis = DOCUMENT_MODES[meta.mode]?.label?.split(' ')[0] || 'skripsi';

  const lines = [
    `Puji dan syukur penulis panjatkan ke hadirat Tuhan Yang Maha Esa atas segala rahmat dan karunia-Nya sehingga penulis dapat menyelesaikan ${jenis.toLowerCase()} yang berjudul "${meta.title}" dengan baik.`,
    `Penyusunan karya ilmiah ini tidak lepas dari dukungan, bimbingan, dan bantuan berbagai pihak. Oleh karena itu, penulis menyampaikan terima kasih yang sebesar-besarnya kepada:`,
    `1. ${pemb1}, selaku ${meta.advisors[0]?.role || 'Dosen Pembimbing I'} yang telah memberikan arahan, masukan, dan bimbingan selama proses penyusunan karya ilmiah ini;`,
  ];
  if (pemb2) {
    lines.push(`2. ${pemb2}, selaku ${meta.advisors[1]?.role || 'Dosen Pembimbing II'} yang telah memberikan saran konstruktif dan pendampingan hingga terselesaikannya penelitian ini;`);
    lines.push(`3. ${kaprodi}, selaku Ketua Program Studi ${meta.studyProgram} ${meta.facultyOrCampus} ${meta.university};`);
    lines.push(`4. Seluruh dosen, staf akademik, keluarga, dan rekan-rekan yang telah memberikan doa serta dukungan moril maupun materiel.`);
  } else {
    lines.push(`2. ${kaprodi}, selaku Ketua Program Studi ${meta.studyProgram} ${meta.facultyOrCampus} ${meta.university};`);
    lines.push(`3. Seluruh dosen, keluarga, dan rekan-rekan yang telah membantu kelancaran penyusunan karya ilmiah ini.`);
  }
  lines.push(`Penulis menyadari bahwa karya ilmiah ini masih memiliki keterbatasan. Oleh karena itu, kritik dan saran yang membangun sangat penulis harapkan demi penyempurnaan di masa mendatang. Semoga karya ini bermanfaat bagi perkembangan ilmu pengetahuan.`);
  return lines.join('\n\n');
}

export function createAiLogbookAppendix() {
  return {
    id: uid('app'),
    title: 'Logbook Penggunaan Artificial Intelligence (AI)',
    blocks: [
      {
        id: uid('blk'),
        type: 'paragraph',
        text: 'Sesuai Pedoman Penulisan Karya Ilmiah Universitas Pendidikan Indonesia Edisi 2024 (Bab IV Bagian C poin 8), berikut adalah catatan transparansi penggunaan bantuan AI (maksimal 20%) selama proses penyusunan karya ilmiah ini:',
      },
      {
        id: uid('blk'),
        type: 'table',
        tableData: {
          caption: 'Logbook Penggunaan AI dalam Penyusunan Karya Ilmiah',
          headers: ['Tanggal', 'Alat AI', 'Bagian / Bab', 'Tujuan Penggunaan', 'Keterangan / Verifikasi'],
          rows: [
            ['06-12-2026', 'Contoh: Grammarly / ChatGPT', 'BAB I', 'Pengecekan tata bahasa & struktur kalimat', 'Ditulis ulang dan diverifikasi penulis'],
          ],
        },
      },
    ],
  };
}
