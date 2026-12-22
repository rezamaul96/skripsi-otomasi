"""
Pure-Python OOXML (.docx) Importer for SkripsiFormat / LayOutin.id (zero external dependencies).
Parses uploaded Microsoft Word (.docx) files and automatically detects:
  - Cover metadata (Title, Author, NIM, Year)
  - Front Matter (Kata Pengantar, Abstrak ID & EN + Kata Kunci)
  - Chapters (BAB I - V) & Sub-chapters (Heading 2, 3, 4)
  - Paragraphs (preserving inline **bold** and *italic*)
  - Numbered & Bulleted Lists
  - Academic Tables (headers, rows, and preceding "Tabel X.Y ..." captions)
  - Figures / Embedded Images (PNG/JPG/WEBP base64 + following "Gambar X.Y ..." captions & "Sumber: ...")
  - References (Daftar Pustaka -> structured APA entries)
  - Appendices (Lampiran)
"""

import base64
import io
import os
import re
import time
import uuid
import zipfile
import xml.etree.ElementTree as ET

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
V_NS = "urn:schemas-microsoft-com:vml"

ROMAN_MAP = {1: "I", 2: "II", 3: "III", 4: "IV", 5: "V", 6: "VI", 7: "VII"}


def _uid(prefix="id"):
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def _tag(ns, local):
    return f"{{{ns}}}{local}"


def _mime_from_ext(path: str) -> str:
    ext = os.path.splitext(path)[1].lower()
    return {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".bmp": "image/bmp",
    }.get(ext, "")


def _extract_paragraph_text(p_el, preserve_inline=True):
    """Returns (plain_text, rich_text) for a <w:p> element."""
    plain_parts = []
    rich_parts = []

    for r in p_el.iter(_tag(W_NS, "r")):
        # Collect text inside this run
        run_txt = []
        for child in r:
            if child.tag == _tag(W_NS, "t") and child.text:
                run_txt.append(child.text)
            elif child.tag == _tag(W_NS, "tab"):
                run_txt.append(" ")
            elif child.tag == _tag(W_NS, "br"):
                run_txt.append("\n")
        txt = "".join(run_txt)
        if not txt:
            continue
        plain_parts.append(txt)

        if not preserve_inline:
            rich_parts.append(txt)
            continue

        rpr = r.find(_tag(W_NS, "rPr"))
        is_bold = False
        is_italic = False
        vert = None
        if rpr is not None:
            b_el = rpr.find(_tag(W_NS, "b"))
            if b_el is not None and b_el.attrib.get(_tag(W_NS, "val"), "true") not in ("0", "false"):
                is_bold = True
            i_el = rpr.find(_tag(W_NS, "i"))
            if i_el is not None and i_el.attrib.get(_tag(W_NS, "val"), "true") not in ("0", "false"):
                is_italic = True
            va_el = rpr.find(_tag(W_NS, "vertAlign"))
            if va_el is not None:
                vert = va_el.attrib.get(_tag(W_NS, "val"))

        core = txt.strip()
        if not core:
            rich_parts.append(txt)
            continue
        lead_ws = txt[: len(txt) - len(txt.lstrip())]
        trail_ws = txt[len(txt.rstrip()) :]

        formatted = core
        if vert == "superscript":
            formatted = f"$^{{{core}}}$"
        elif vert == "subscript":
            formatted = f"$_{{{core}}}$"
        elif is_bold and not is_italic:
            formatted = f"**{core}**"
        elif is_italic and not is_bold:
            formatted = f"*{core}*"
        rich_parts.append(f"{lead_ws}{formatted}{trail_ws}")

    plain = re.sub(r"[ \t]+", " ", "".join(plain_parts)).strip()
    rich = re.sub(r"[ \t]+", " ", "".join(rich_parts)).strip()
    # Merge adjacent **a** **b** or *a* *b*
    rich = re.sub(r"\*\*(\s+)\*\*", r"\1", rich)
    rich = re.sub(r"\*(\s+)\*", r"\1", rich)
    return plain, rich


def _extract_image_rids(p_el):
    rids = []
    for blip in p_el.iter(_tag(A_NS, "blip")):
        rid = blip.attrib.get(_tag(R_NS, "embed"))
        if rid and rid not in rids:
            rids.append(rid)
    for img in p_el.iter(_tag(V_NS, "imagedata")):
        rid = img.attrib.get(_tag(R_NS, "id"))
        if rid and rid not in rids:
            rids.append(rid)
    return rids


def _get_p_style(p_el):
    ppr = p_el.find(_tag(W_NS, "pPr"))
    if ppr is None:
        return "", False
    ps = ppr.find(_tag(W_NS, "pStyle"))
    style_val = ps.attrib.get(_tag(W_NS, "val"), "") if ps is not None else ""
    has_num = ppr.find(_tag(W_NS, "numPr")) is not None
    return style_val, has_num


def _parse_reference_line(line: str):
    """Best-effort APA bibliography line -> structured reference dict."""
    s = line.strip()
    if not s:
        return None
    year_m = re.search(r"\((\d{4}[a-z]?|t\.t\.|n\.d\.)\)", s, re.I)
    year = year_m.group(1) if year_m else "t.t."
    authors = []
    rest = s
    if year_m:
        author_part = s[: year_m.start()].strip().rstrip(".,;")
        rest = s[year_m.end() :].strip().lstrip(".").strip()
        if author_part:
            # Split authors by "&" or "dan" or "), " patterns
            raw_chunks = re.split(r"\s*(?:&|\bdan\b)\s*", author_part)
            for chunk in raw_chunks:
                chunk = chunk.strip().strip(",")
                if not chunk:
                    continue
                if "," in chunk:
                    parts = [p.strip() for p in chunk.split(",", 1)]
                    authors.append({"lastName": parts[0], "firstName": parts[1], "isInstitution": False})
                else:
                    authors.append({"lastName": chunk, "firstName": "", "isInstitution": True})
    if not authors:
        authors = [{"lastName": s[:40], "firstName": "", "isInstitution": True}]

    doi_m = re.search(r"(?:https?://(?:dx\.)?doi\.org/|doi:\s*)(10\.\d{4,9}/[^\s]+)", rest, re.I)
    doi = doi_m.group(1).rstrip(".") if doi_m else ""
    url_m = re.search(r"(https?://[^\s]+)", rest, re.I)
    url = url_m.group(1).rstrip(".") if url_m and not doi else ""

    # Title is roughly up to first sentence period
    title_parts = re.split(r"\.\s+", rest, maxsplit=1)
    title = title_parts[0].strip().rstrip(".") if title_parts else rest
    source_tail = title_parts[1].strip() if len(title_parts) > 1 else ""

    ref_type = "website" if (url and not doi) else ("journal" if doi or "," in source_tail else "book")
    return {
        "id": _uid("ref"),
        "type": ref_type,
        "authors": authors,
        "year": year,
        "title": title or s,
        "sourceName": source_tail[:120] if ref_type == "journal" else "",
        "publisher": source_tail[:120] if ref_type != "journal" else "",
        "volume": "",
        "issue": "",
        "pages": "",
        "doi": doi,
        "url": url,
    }


def _detect_heading_level(plain: str, style_val: str):
    """Returns ('chapter'|'h2'|'h3'|'h4'|None, cleaned_title, roman_or_none)."""
    st = (style_val or "").lower().replace(" ", "")
    p = plain.strip()

    # BAB I ...
    m_bab = re.match(r"^BAB\s+([IVX]+|\d+)\b[\s:\-\.]*(.*)$", p, re.I)
    if m_bab:
        raw_num = m_bab.group(1).upper()
        if raw_num.isdigit():
            raw_num = ROMAN_MAP.get(int(raw_num), raw_num)
        return "chapter", m_bab.group(2).strip(), raw_num

    # Numbered sub-headings: 1.1, 1.1.1, 1.1.1.1
    m_num4 = re.match(r"^\d+\.\d+\.\d+\.\d+\.?\s+(.+)$", p)
    if m_num4 and len(p) <= 130:
        return "h4", m_num4.group(1).strip().rstrip("."), None

    m_num3 = re.match(r"^\d+\.\d+\.\d+\.?\s+(.+)$", p)
    if m_num3 and len(p) <= 130:
        return "h3", m_num3.group(1).strip().rstrip("."), None

    m_num2 = re.match(r"^\d+\.\d+\.?\s+(.+)$", p)
    if m_num2 and len(p) <= 130:
        return "h2", m_num2.group(1).strip().rstrip("."), None

    # Word Heading styles
    if st in ("heading1", "judul1", "h1"):
        return "chapter", p.rstrip("."), None
    if st in ("heading2", "judul2", "h2"):
        return "h2", p.rstrip("."), None
    if st in ("heading3", "judul3", "h3"):
        return "h3", p.rstrip("."), None
    if st in ("heading4", "judul4", "h4"):
        return "h4", p.rstrip("."), None

    return None, p, None


def parse_docx_to_project(docx_bytes: bytes, filename: str = "Dokumen.docx"):
    """Parses raw .docx bytes into a full SkripsiFormat project dict + summary stats."""
    with zipfile.ZipFile(io.BytesIO(docx_bytes)) as zf:
        if "word/document.xml" not in zf.namelist():
            raise ValueError("File .docx tidak valid (word/document.xml tidak ditemukan).")

        # 1. Load relationships -> image data URLs
        rel_images = {}
        if "word/_rels/document.xml.rels" in zf.namelist():
            rels_root = ET.fromstring(zf.read("word/_rels/document.xml.rels"))
            for rel in rels_root:
                rid = rel.attrib.get("Id")
                target = rel.attrib.get("Target", "")
                if not rid or not target:
                    continue
                norm_target = target.lstrip("/")
                if not norm_target.startswith("word/"):
                    norm_target = "word/" + norm_target
                if norm_target in zf.namelist():
                    mime = _mime_from_ext(norm_target)
                    if mime:
                        raw_img = zf.read(norm_target)
                        # Skip huge >3MB single images gracefully or keep them reasonable
                        if len(raw_img) <= 4_000_000:
                            b64 = base64.b64encode(raw_img).decode("ascii")
                            rel_images[rid] = f"data:{mime};base64,{b64}"

        doc_root = ET.fromstring(zf.read("word/document.xml"))
        body = doc_root.find(_tag(W_NS, "body"))
        if body is None:
            raise ValueError("Body dokumen tidak ditemukan di file .docx.")

    # Project skeleton matching presets.js schema
    base_title = os.path.splitext(os.path.basename(filename or "Skripsi Import"))[0].replace("_", " ").strip()
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())

    project = {
        "id": _uid("proj"),
        "mode": "skripsi",
        "createdAt": now_iso,
        "updatedAt": now_iso,
        "metadata": {
            "title": base_title or "Judul Skripsi Hasil Import Word",
            "titleEn": "",
            "authorName": "Nama Mahasiswa",
            "nim": "",
            "programStudy": "Program Studi",
            "faculty": "Fakultas Pendidikan Matematika dan Ilmu Pengetahuan Alam",
            "university": "UNIVERSITAS PENDIDIKAN INDONESIA",
            "city": "BANDUNG",
            "year": str(time.localtime().tm_year),
            "degreeLabel": "Pendidikan",
            "advisors": [
                {"role": "Pembimbing I", "name": "Nama Pembimbing I, M.Pd.", "nip": ""},
                {"role": "Pembimbing II", "name": "Nama Pembimbing II, M.Pd.", "nip": ""},
            ],
            "headOfProgram": {"name": "Nama Ketua Prodi, M.Pd.", "nip": ""},
            "logoDataUrl": "",
        },
        "frontMatter": {
            "kataPengantar": "",
            "abstrakId": "",
            "keywordsId": "",
            "abstrakEn": "",
            "keywordsEn": "",
            "abbreviations": [],
        },
        "format": {
            "presetId": "upi-2024",
            "fontFamily": "Times New Roman",
            "bodyFontSizePt": 12,
            "chapterTitleSizePt": 14,
            "subHeadingSizePt": 12,
            "bodyLineSpacing": 1.5,
            "tightLineSpacing": 1.0,
            "firstLineIndentCm": 1.25,
            "marginsCm": {"top": 4, "bottom": 3, "left": 4, "right": 3},
            "subHeadingStyle": "numeric",
            "autoItalicForeign": True,
            "customForeignTerms": [],
        },
        "chapters": [],
        "references": [],
        "appendices": [],
        "proofreading": {"customDictionary": [], "ignoredFindingIds": []},
    }

    stats = {
        "chapters": 0,
        "sections": 0,
        "paragraphs": 0,
        "lists": 0,
        "tables": 0,
        "figures": 0,
        "references": 0,
        "appendices": 0,
    }

    # State machine while scanning body children
    zone = "cover"  # cover | kata_pengantar | abstrak_id | abstrak_en | skip_toc | chapter | references | appendix
    current_chapter = None
    current_h2 = None
    current_h3 = None
    current_h4 = None
    current_appendix = None
    pending_table_caption = None
    pending_bab_title_needed = False
    last_figure_block = None
    cover_lines = []

    def get_active_blocks():
        nonlocal current_chapter
        if zone == "appendix" and current_appendix is not None:
            return current_appendix["blocks"]
        if current_h4 is not None:
            return current_h4["blocks"]
        if current_h3 is not None:
            return current_h3["blocks"]
        if current_h2 is not None:
            return current_h2["blocks"]
        if current_chapter is None:
            current_chapter = {
                "id": _uid("chap"),
                "romanNumber": "I",
                "title": "PENDAHULUAN",
                "introBlocks": [],
                "sections": [],
            }
            project["chapters"].append(current_chapter)
            stats["chapters"] += 1
        return current_chapter["introBlocks"]

    def push_list_item(blocks_arr, text_val, style="ordered"):
        if blocks_arr and blocks_arr[-1].get("type") == "list" and blocks_arr[-1].get("listStyle") == style:
            blocks_arr[-1]["listItems"].append({"text": text_val, "detail": "", "showDetail": False})
        else:
            blocks_arr.append({
                "id": _uid("blk"),
                "type": "list",
                "listStyle": style,
                "listStart": 1,
                "listItems": [{"text": text_val, "detail": "", "showDetail": False}],
            })
            stats["lists"] += 1

    # Walk top-level body children
    for child in list(body):
        if child.tag == _tag(W_NS, "tbl"):
            last_figure_block = None
            if zone in ("cover", "skip_toc"):
                # Ignore layout tables in cover / TOC
                continue
            rows_data = []
            for tr in child.findall(_tag(W_NS, "tr")):
                row_cells = []
                for tc in tr.findall(_tag(W_NS, "tc")):
                    cell_paras = []
                    for p_el in tc.findall(_tag(W_NS, "p")):
                        pt, rt = _extract_paragraph_text(p_el, preserve_inline=True)
                        if rt:
                            cell_paras.append(rt)
                    row_cells.append(" ".join(cell_paras).strip())
                if any(c for c in row_cells):
                    rows_data.append(row_cells)
            if not rows_data:
                continue
            max_cols = max(len(r) for r in rows_data)
            norm_rows = [r + [""] * (max_cols - len(r)) for r in rows_data]
            headers = norm_rows[0]
            body_rows = norm_rows[1:] if len(norm_rows) > 1 else [[""] * max_cols]
            cap = pending_table_caption or f"Tabel {stats['tables'] + 1}"
            pending_table_caption = None
            target_blocks = get_active_blocks()
            target_blocks.append({
                "id": _uid("blk"),
                "type": "table",
                "tableData": {
                    "caption": cap,
                    "headers": headers,
                    "rows": body_rows,
                    "note": "",
                },
            })
            stats["tables"] += 1
            continue

        if child.tag != _tag(W_NS, "p"):
            continue

        style_val, has_num = _get_p_style(child)
        plain, rich = _extract_paragraph_text(child, preserve_inline=True)
        img_rids = _extract_image_rids(child)

        # Skip Word auto-TOC lines
        if style_val.lower().startswith("toc"):
            continue

        # Handle embedded images in this paragraph
        if img_rids:
            if zone == "cover":
                # Likely university logo on cover -> skip creating a body figure, optionally store logo
                first_url = rel_images.get(img_rids[0], "")
                if first_url and not project["metadata"]["logoDataUrl"]:
                    project["metadata"]["logoDataUrl"] = first_url
            else:
                target_blocks = get_active_blocks()
                for rid in img_rids:
                    data_url = rel_images.get(rid)
                    if not data_url:
                        continue
                    fig_blk = {
                        "id": _uid("blk"),
                        "type": "figure",
                        "figureData": {
                            "caption": f"Gambar {stats['figures'] + 1}",
                            "source": "",
                            "imageDataUrl": data_url,
                            "widthPercent": 80,
                        },
                    }
                    target_blocks.append(fig_blk)
                    last_figure_block = fig_blk
                    stats["figures"] += 1
            if not plain:
                continue

        if not plain:
            continue

        upper_p = plain.upper().strip()

        # If previous paragraph was just "BAB I", treat this short line as the chapter title
        if pending_bab_title_needed and current_chapter is not None and len(plain) <= 90:
            current_chapter["title"] = plain.upper().rstrip(".")
            pending_bab_title_needed = False
            continue
        pending_bab_title_needed = False

        # Detect major document zones
        if re.match(r"^KATA\s+PENGANTAR$", upper_p):
            zone = "kata_pengantar"
            last_figure_block = None
            continue
        if re.match(r"^ABSTRAK$", upper_p):
            zone = "abstrak_id"
            last_figure_block = None
            continue
        if re.match(r"^ABSTRACT$", upper_p):
            zone = "abstrak_en"
            last_figure_block = None
            continue
        if re.match(r"^(DAFTAR\s+(ISI|TABEL|GAMBAR|LAMPIRAN|SINGKATAN)|LEMBAR\s+(PENGESAHAN|HAK\s+CIPTA)|HALAMAN\s+PENGESAHAN|PERNYATAAN|SURAT\s+PERNYATAAN|UCAPAN\s+TERIMA\s+KASIH)\b", upper_p):
            zone = "skip_toc"
            last_figure_block = None
            continue
        if re.match(r"^DAFTAR\s+PUSTAKA$", upper_p):
            zone = "references"
            last_figure_block = None
            continue
        if re.match(r"^LAMPIRAN\b", upper_p):
            zone = "appendix"
            last_figure_block = None
            app_title = re.sub(r"^LAMPIRAN\s*[\dA-Z]*[\s:\-\.]*", "", plain, flags=re.I).strip() or plain
            current_appendix = {"id": _uid("app"), "title": app_title, "blocks": []}
            project["appendices"].append(current_appendix)
            stats["appendices"] += 1
            continue

        # Detect BAB / Heading 2 / Heading 3 / Heading 4
        h_kind, h_title, h_roman = _detect_heading_level(plain, style_val)
        if h_kind == "chapter":
            zone = "chapter"
            last_figure_block = None
            pending_table_caption = None
            roman = h_roman or ROMAN_MAP.get(len(project["chapters"]) + 1, str(len(project["chapters"]) + 1))
            current_chapter = {
                "id": _uid("chap"),
                "romanNumber": roman,
                "title": h_title.upper() if h_title else "",
                "introBlocks": [],
                "sections": [],
            }
            if not h_title:
                pending_bab_title_needed = True
            project["chapters"].append(current_chapter)
            current_h2 = current_h3 = current_h4 = None
            stats["chapters"] += 1
            continue

        if h_kind in ("h2", "h3", "h4") and zone not in ("references",):
            if zone in ("cover", "skip_toc", "kata_pengantar", "abstrak_id", "abstrak_en"):
                zone = "chapter"
            if current_chapter is None:
                get_active_blocks()
            last_figure_block = None
            pending_table_caption = None
            if h_kind == "h2":
                sec = {"id": _uid("sec"), "title": h_title, "level": 2, "blocks": [], "children": []}
                current_chapter["sections"].append(sec)
                current_h2 = sec
                current_h3 = current_h4 = None
            elif h_kind == "h3":
                if current_h2 is None:
                    current_h2 = {"id": _uid("sec"), "title": "Sub-bab", "level": 2, "blocks": [], "children": []}
                    current_chapter["sections"].append(current_h2)
                sec = {"id": _uid("sec"), "title": h_title, "level": 3, "blocks": [], "children": []}
                current_h2["children"].append(sec)
                current_h3 = sec
                current_h4 = None
            else:
                if current_h3 is None:
                    if current_h2 is None:
                        current_h2 = {"id": _uid("sec"), "title": "Sub-bab", "level": 2, "blocks": [], "children": []}
                        current_chapter["sections"].append(current_h2)
                    current_h3 = {"id": _uid("sec"), "title": "Sub-sub-bab", "level": 3, "blocks": [], "children": []}
                    current_h2["children"].append(current_h3)
                sec = {"id": _uid("sec"), "title": h_title, "level": 4, "blocks": [], "children": []}
                current_h3["children"].append(sec)
                current_h4 = sec
            stats["sections"] += 1
            continue

        # Route content by active zone
        if zone == "skip_toc":
            continue

        if zone == "cover":
            cover_lines.append(plain)
            # Best-effort extract NIM / Year / Author from cover
            m_nim = re.search(r"\b(\d{7,10})\b", plain)
            if m_nim and not project["metadata"]["nim"]:
                project["metadata"]["nim"] = m_nim.group(1)
            m_yr = re.match(r"^(20\d{2})$", plain.strip())
            if m_yr:
                project["metadata"]["year"] = m_yr.group(1)
            continue

        if zone == "kata_pengantar":
            prev = project["frontMatter"]["kataPengantar"]
            project["frontMatter"]["kataPengantar"] = (prev + "\n\n" + rich).strip() if prev else rich
            continue

        if zone == "abstrak_id":
            m_kw = re.match(r"^Kata\s+kunci\s*:\s*(.+)$", plain, re.I)
            if m_kw:
                project["frontMatter"]["keywordsId"] = m_kw.group(1).strip()
            else:
                prev = project["frontMatter"]["abstrakId"]
                project["frontMatter"]["abstrakId"] = (prev + "\n\n" + rich).strip() if prev else rich
            continue

        if zone == "abstrak_en":
            m_kw = re.match(r"^Keywords?\s*:\s*(.+)$", plain, re.I)
            if m_kw:
                project["frontMatter"]["keywordsEn"] = m_kw.group(1).strip()
            else:
                prev = project["frontMatter"]["abstrakEn"]
                project["frontMatter"]["abstrakEn"] = (prev + "\n\n" + rich).strip() if prev else rich
            continue

        if zone == "references":
            ref_obj = _parse_reference_line(plain)
            if ref_obj:
                project["references"].append(ref_obj)
                stats["references"] += 1
            continue

        # Chapter / Appendix content
        # 1. Check if this is a "Gambar X.Y ..." caption right after a figure
        m_fig_cap = re.match(r"^Gambar\s+[\d.]+\s*[:\-.]?\s*(.+)$", plain, re.I)
        if m_fig_cap and last_figure_block is not None:
            last_figure_block["figureData"]["caption"] = m_fig_cap.group(1).strip().rstrip(".")
            continue

        # 2. Check if this is a "Sumber: ..." line right after a figure
        m_fig_src = re.match(r"^Sumber\s*:\s*(.+)$", plain, re.I)
        if m_fig_src and last_figure_block is not None:
            last_figure_block["figureData"]["source"] = m_fig_src.group(1).strip()
            last_figure_block = None
            continue

        # 3. Check if this is a "Tabel X.Y ..." caption preceding a table
        m_tbl_cap = re.match(r"^Tabel\s+[\d.]+\s*[:\-.]?\s*(.+)$", plain, re.I)
        if m_tbl_cap and len(plain) <= 200:
            pending_table_caption = m_tbl_cap.group(1).strip().rstrip(".")
            last_figure_block = None
            continue

        last_figure_block = None
        target_blocks = get_active_blocks()

        # 4. Detect list items (Word numPr OR manual "1. ", "a. ", "• ", "- ")
        m_ord = re.match(r"^\d+[\.\)]\s+(.+)$", rich)
        m_alp = re.match(r"^[a-z][\.\)]\s+(.+)$", rich)
        m_bul = re.match(r"^[•\-\–\*]\s+(.+)$", rich)
        if has_num or "list" in style_val.lower():
            cleaned_li = re.sub(r"^(?:\d+[\.\)]|[a-z][\.\)]|[•\-\–])\s+", "", rich)
            push_list_item(target_blocks, cleaned_li, "ordered")
            continue
        if m_ord:
            push_list_item(target_blocks, m_ord.group(1).strip(), "ordered")
            continue
        if m_alp:
            push_list_item(target_blocks, m_alp.group(1).strip(), "alpha")
            continue
        if m_bul:
            push_list_item(target_blocks, m_bul.group(1).strip(), "unordered")
            continue

        # 5. Regular paragraph
        target_blocks.append({"id": _uid("blk"), "type": "paragraph", "text": rich})
        stats["paragraphs"] += 1

    # Post-processing: if cover lines existed, try to pull the main title
    if cover_lines:
        for cl in cover_lines:
            up = cl.upper()
            if len(cl) >= 18 and not any(k in up for k in ("PROPOSAL", "SKRIPSI", "DIAJUKAN", "OLEH", "PROGRAM STUDI", "FAKULTAS", "UNIVERSITAS")):
                project["metadata"]["title"] = cl
                break

    # Fallback: if no chapters were detected (plain doc without BAB headings), move cover_lines into BAB I
    if not project["chapters"]:
        fallback_blocks = [{"id": _uid("blk"), "type": "paragraph", "text": cl} for cl in cover_lines if cl]
        stats["paragraphs"] += len(fallback_blocks)
        project["chapters"].append({
            "id": _uid("chap"),
            "romanNumber": "I",
            "title": "PENDAHULUAN",
            "introBlocks": fallback_blocks,
            "sections": [],
        })
        stats["chapters"] = 1

    # Detect proposal vs skripsi mode (<=3 chapters -> proposal)
    if len(project["chapters"]) <= 3 and not project["frontMatter"]["abstrakId"]:
        project["mode"] = "proposal"

    return {"ok": True, "project": project, "summary": stats}
