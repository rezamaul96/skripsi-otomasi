// Auto-Numbering Engine for Headings (1.1 vs A.), Tables, Figures, and Cross-References

export const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

export function getSectionNumber(chapterIndex, indices, style = 'numeric') {
  const chapNum = chapterIndex + 1;
  if (style === 'alpha') {
    if (indices.length === 1) return `${String.fromCharCode(65 + indices[0])}.`;
    if (indices.length === 2) return `${indices[1] + 1}.`;
    return `${String.fromCharCode(97 + indices[2])}.`;
  }
  // Default UPI numeric outline: 1.1, 1.1.1, 1.1.1.1
  return `${chapNum}.${indices.map((i) => i + 1).join('.')}`;
}

export function computeDocumentIndex(project) {
  const tables = []; // { blockId, chapterNum, indexInChap, label, caption }
  const figures = []; // { blockId, chapterNum, indexInChap, label, caption }
  const sectionLabels = {}; // sectionId -> "1.1"
  const xrefMap = {}; // blockId -> "Tabel 1.1" | "Gambar 2.1"

  const style = project.format?.subHeadingStyle || 'numeric';

  (project.chapters || []).forEach((chap, cIdx) => {
    const chapNum = cIdx + 1;
    let tblCount = 0;
    let figCount = 0;

    const scanBlocks = (blocks) => {
      (blocks || []).forEach((blk) => {
        if (blk.type === 'table') {
          tblCount += 1;
          const label = `Tabel ${chapNum}.${tblCount}`;
          const caption = (blk.tableData?.caption || 'Tanpa Judul').replace(/\.$/, '');
          tables.push({ blockId: blk.id, chapterNum: chapNum, indexInChap: tblCount, label, caption });
          xrefMap[blk.id] = label;
        } else if (blk.type === 'figure') {
          figCount += 1;
          const label = `Gambar ${chapNum}.${figCount}`;
          const caption = (blk.figureData?.caption || 'Tanpa Keterangan').replace(/\.$/, '');
          figures.push({ blockId: blk.id, chapterNum: chapNum, indexInChap: figCount, label, caption });
          xrefMap[blk.id] = label;
        }
      });
    };

    scanBlocks(chap.introBlocks);

    const walkSections = (sections, parentIndices = []) => {
      (sections || []).forEach((sec, sIdx) => {
        const curIndices = [...parentIndices, sIdx];
        sectionLabels[sec.id] = getSectionNumber(cIdx, curIndices, style);
        scanBlocks(sec.blocks);
        if (sec.children && sec.children.length) {
          walkSections(sec.children, curIndices);
        }
      });
    };

    walkSections(chap.sections);
  });

  return { tables, figures, sectionLabels, xrefMap };
}

export function resolveCrossReferences(text, xrefMap) {
  if (!text) return '';
  return text.replace(/\[@xref:([^\]]+)\]/g, (_, blockId) => {
    return xrefMap[blockId] || '[Rujukan Dihapus]';
  });
}

export function countWords(text) {
  if (!text) return 0;
  const cleaned = text.replace(/\[@(?:ref|xref):[^\]]+\]/g, ' ').trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter(Boolean).length;
}
