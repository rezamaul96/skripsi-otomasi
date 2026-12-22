"""
Pure-Python Native OOXML (.docx) Export Engine for SkripsiFormat (Standar UPI 2024).
Zero external dependencies — uses Python standard library only.
Generates 100% Word-compliant .docx with:
- A4 paper (21 x 29.7 cm), configurable margins (default 4-4-3-3 cm)
- Times New Roman 12pt body / 14pt bold Heading 1 / 12pt bold Heading 2-3
- Line spacing 1.5 (body) and 1.0 (abstract, long quotes >= 40 words, bibliography)
- Multi-section breaks with titlePg:
  * Cover: no page number
  * Front Matter: lowerRoman (i, ii, iii) bottom-center
  * Each Chapter / Daftar Pustaka / Lampiran: decimal (1, 2, 3), first page bottom-center, next pages top-right
- Native Word fields: TOC, LOT (Tabel), LOF (Gambar), SEQ captions, and settings.xml updateFields=true
- Embedded PNG/JPG images with aspect-ratio calculation & max printable width 14cm
"""

import base64
import io
import os
import re
import struct
import zipfile
from xml.sax.saxutils import escape

EMU_PER_CM = 360000
TWIPS_PER_CM = 567

DEFAULT_LOGO_PATH = os.path.join(os.path.dirname(__file__), "static", "assets", "logo-upi.png")

FOREIGN_TERMS = sorted(
    [
        "World Class University", "project-based learning", "problem-based learning",
        "inquiry-based learning", "discovery learning", "blended learning", "hybrid learning",
        "mobile learning", "distance learning", "machine learning", "deep learning",
        "artificial intelligence", "learning management system", "flipped classroom",
        "augmented reality", "virtual reality", "internet of things", "cloud computing",
        "big data", "open source", "user experience", "user interface", "critical thinking",
        "creative thinking", "problem solving", "decision making", "higher order thinking skills",
        "computational thinking", "self-efficacy", "self-esteem", "self-regulated learning",
        "self-plagiarism", "literature review", "systematic review", "scoping review",
        "narrative review", "meta-analysis", "case study", "action research", "mixed methods",
        "grounded theory", "focus group discussion", "in-depth interview", "purposive sampling",
        "random sampling", "snowball sampling", "stratified sampling", "cluster sampling",
        "control group", "experimental group", "quasi-experimental", "pre-experimental",
        "true experimental", "one-group pretest-posttest", "coaching clinic", "position paper",
        "policy brief", "book chapter", "full paper", "short paper", "extended abstract",
        "demo paper", "impact factor", "log book", "copy paste", "soft skill", "hard skill",
        "best practice", "vulnerable space", "ethical statement", "similarity check",
        "p-value", "t-test", "chi-square", "post-hoc",
        "supervised learning", "unsupervised learning", "reinforcement learning",
        "natural language processing", "computer vision", "data mining", "data science",
        "data warehouse", "business intelligence", "logistic regression", "linear regression",
        "random forest", "decision tree", "support vector machine", "gradient boosting",
        "naive bayes", "k-nearest neighbors", "neural network", "convolutional neural network",
        "recurrent neural network", "platt scaling", "isotonic regression",
        "expected calibration error", "maximum calibration error", "brier score", "log loss",
        "cross-validation", "k-fold cross-validation", "confusion matrix", "feature engineering",
        "feature selection", "feature importance", "imbalanced data", "class imbalance",
        "credit scoring", "churn prediction", "customer churn", "customer retention",
        "area under curve", "true positive", "false positive", "true negative", "false negative",
        "grid search", "random search", "bayesian optimization", "train-test split",
        "learning rate", "batch size", "activation function", "loss function",
        "prompt engineering", "fine-tuning", "zero-shot", "few-shot", "time series",
        "buy now pay later", "e-wallet", "mobile banking", "digital banking",
        "financial technology", "supply chain", "e-commerce", "social media", "search engine",
        "online", "offline", "e-learning", "framework", "feedback", "software", "hardware",
        "website", "webpage", "database", "dataset", "smartphone", "platform", "interface",
        "dashboard", "prototype", "workflow", "stakeholder", "benchmark", "gamification",
        "pretest", "posttest", "treatment", "scoring", "coding", "outlier", "sampling",
        "sample", "random", "workshop", "background", "output", "input", "outcome",
        "download", "upload", "update", "upgrade", "browser", "server", "client", "cloud",
        "network", "wireless", "bluetooth", "streaming", "podcast", "webinar", "burnout",
        "engagement", "mindset", "resilience", "well-being", "literacy", "numeracy",
        "scaffolding", "mastery", "rubric", "portfolio", "assessment", "remedial",
        "enrichment", "onboarding", "retention", "dropout", "turnover", "startup",
        "marketplace", "fintech", "branding", "marketing", "merchant", "positioning",
        "targeting", "segmenting", "endorsement", "influencer", "content", "creator",
        "viral", "trending", "hashtag", "caption", "headline", "storytelling", "research",
        "review", "draft", "layout", "template", "font", "margin", "spacing", "heading",
        "footer", "header", "hyperlink", "bookmark", "screenshot", "printout", "softfile",
        "hardfile", "hardcopy", "softcopy", "handout", "worksheet", "logbook",
        "xgboost", "lightgbm", "catboost", "churn", "threshold", "overfitting", "underfitting",
        "hyperparameter", "baseline", "pipeline", "classifier", "ensemble", "clustering",
        "bagging", "boosting", "pruning", "holdout", "bootstrap", "precision", "recall",
        "f1-score", "roc-auc", "auc-roc", "smote", "calibration", "uncalibrated", "calibrated",
        "paylater", "default", "backend", "frontend", "fullstack", "deployment", "scalability",
        "latency", "throughput", "embedding", "tokenization", "transformer", "backpropagation",
        "epoch", "regressor", "predictor", "label", "ground-truth",
    ],
    key=len,
    reverse=True,
)
FOREIGN_RE = re.compile(
    r"(?<![A-Za-zÀ-ÿ*-])(" + "|".join(re.escape(t) for t in FOREIGN_TERMS) + r")(?![A-Za-zÀ-ÿ*-])",
    re.IGNORECASE,
)
PROTECTED_SPAN_RE = re.compile(r"(\[@(?:ref|xref):[^\]]+\]|\*\*[^*]+\*\*|\*[^*]+\*)")


def auto_italicize_foreign(text: str, custom_terms=None) -> str:
    if not text:
        return ""
    regex = FOREIGN_RE
    clean_custom = [str(s).strip() for s in (custom_terms or []) if str(s).strip()]
    if clean_custom:
        merged = sorted(list(FOREIGN_TERMS) + clean_custom, key=len, reverse=True)
        regex = re.compile(
            r"(?<![A-Za-zÀ-ÿ*-])(" + "|".join(re.escape(t) for t in merged) + r")(?![A-Za-zÀ-ÿ*-])",
            re.IGNORECASE,
        )
    parts = PROTECTED_SPAN_RE.split(text)
    for i in range(0, len(parts), 2):
        parts[i] = regex.sub(lambda m: f"*{m.group(1)}*", parts[i])
    return "".join(parts)


MINOR_WORDS = {
    "di", "ke", "dari", "dan", "yang", "untuk", "pada", "dalam", "dengan", "atau",
    "serta", "tentang", "oleh", "sebagai", "terhadap", "atas", "bagi", "guna", "demi",
    "hingga", "sampai", "karena", "sebab", "agar", "supaya", "namun", "tetapi",
    "melainkan", "sedangkan", "bila", "jika", "apabila", "bahwa", "antara", "melalui",
    "secara", "para", "sang", "si", "pun", "per",
    "a", "an", "the", "and", "or", "but", "nor", "for", "yet", "so",
    "at", "by", "in", "of", "on", "to", "up", "as", "via", "from", "into", "onto", "with", "over",
}
KNOWN_MIXED_CASE = {
    "xgboost": "XGBoost", "lightgbm": "LightGBM", "catboost": "CatBoost",
    "youtube": "YouTube", "github": "GitHub", "javascript": "JavaScript",
    "typescript": "TypeScript", "mysql": "MySQL", "postgresql": "PostgreSQL",
    "mongodb": "MongoDB", "ios": "iOS", "macos": "macOS", "iphone": "iPhone",
    "ipad": "iPad", "ecommerce": "E-Commerce", "elearning": "E-Learning",
}
KNOWN_ACRONYMS = {
    "upi", "qris", "bnpl", "ai", "ml", "dl", "eyl", "efl", "sd", "smp", "sma", "smk",
    "pgsd", "smote", "roc", "auc", "ece", "nlp", "iot", "lms", "api", "sql", "spss",
    "wcu", "iku", "pkm", "kti", "doi", "ojk", "bi",
}


def to_upi_title_case(text: str) -> str:
    s = (text or "").strip()
    if not s:
        return ""
    letters = re.sub(r"[^A-Za-zÀ-ÿ]", "", s)
    is_all_upper = len(letters) > 4 and letters == letters.upper()

    def fmt_word(w: str, force_cap: bool) -> str:
        if "-" in w:
            return "-".join(fmt_word(part, True) for part in w.split("-"))
        m = re.match(r"^([^A-Za-zÀ-ÿ0-9]*)([A-Za-zÀ-ÿ0-9]+)([^A-Za-zÀ-ÿ0-9]*)$", w)
        if not m:
            return w
        lead, core, trail = m.groups()
        low = core.lower()
        if low in KNOWN_MIXED_CASE:
            return lead + KNOWN_MIXED_CASE[low] + trail
        if low in KNOWN_ACRONYMS:
            return lead + core.upper() + trail
        if not is_all_upper and 2 <= len(core) <= 5 and core == core.upper() and re.search(r"[A-Z]", core):
            return lead + core + trail
        if not is_all_upper and re.search(r"[a-z]", core) and re.search(r"[A-Z]", core[1:]):
            return lead + core + trail
        if not force_cap and low in MINOR_WORDS:
            return lead + low + trail
        return lead + low[:1].upper() + low[1:] + trail

    words = s.split()
    out = []
    after_colon = True
    for idx, w in enumerate(words):
        out.append(fmt_word(w, idx == 0 or after_colon))
        after_colon = bool(re.search(r"[:?!–—]$", w))
    return " ".join(out)


def cm_to_twips(cm):
    return int(round(float(cm) * TWIPS_PER_CM))


def pt_to_half_pt(pt):
    return int(round(float(pt) * 2))


def spacing_to_line(mult):
    return int(round(float(mult) * 240))


def get_image_dimensions(data: bytes):
    """Parse width, height from PNG or JPEG bytes without external libraries."""
    if len(data) >= 24 and data[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", data[16:24])
        return max(w, 1), max(h, 1), "png"
    # JPEG
    if len(data) >= 4 and data[:2] == b"\xff\xd8":
        idx = 2
        while idx < len(data) - 9:
            if data[idx] != 0xFF:
                idx += 1
                continue
            marker = data[idx + 1]
            if marker in (0xC0, 0xC1, 0xC2, 0xC3):
                h, w = struct.unpack(">HH", data[idx + 5 : idx + 9])
                return max(w, 1), max(h, 1), "jpeg"
            if idx + 4 > len(data):
                break
            seg_len = struct.unpack(">H", data[idx + 2 : idx + 4])[0]
            if seg_len < 2:
                break
            idx += 2 + seg_len
        return 800, 600, "jpeg"
    return 800, 600, "png"


def decode_data_url(data_url: str):
    if not data_url or not data_url.startswith("data:image/"):
        return None
    try:
        header, b64 = data_url.split(",", 1)
        raw = base64.b64decode(b64)
        return raw
    except Exception:
        return None


def xml_run(text, font="Times New Roman", size_pt=12, bold=False, italic=False, color="000000", vert_align=None):
    if not text:
        return ""
    rpr = [
        f'<w:rFonts w:ascii="{escape(font)}" w:hAnsi="{escape(font)}" w:cs="{escape(font)}"/>',
        f'<w:sz w:val="{pt_to_half_pt(size_pt)}"/>',
        f'<w:szCs w:val="{pt_to_half_pt(size_pt)}"/>',
        f'<w:color w:val="{color}"/>',
    ]
    if bold:
        rpr.append("<w:b/>")
    if italic:
        rpr.append("<w:i/>")
    if vert_align in ("superscript", "subscript"):
        rpr.append(f'<w:vertAlign w:val="{vert_align}"/>')
    return f'<w:r><w:rPr>{"".join(rpr)}</w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r>'


def render_equation_runs(raw_eq: str, size_pt=12) -> str:
    """Renders plain-text or LaTeX math (e.g. 2^2, x_1, sqrt(x), \\frac{a}{b}) into clean Word runs with real superscript/subscript."""
    s = (raw_eq or "").strip()
    if not s:
        return ""
    # Replace common LaTeX commands & plain math keywords with clean Unicode math symbols
    s = re.sub(r"\\frac\{([^{}]+)\}\{([^{}]+)\}", r"(\1) / (\2)", s)
    s = re.sub(r"\\sqrt\{([^{}]+)\}", r"√(\1)", s)
    s = re.sub(r"\b(?:sqrt|akar)\s*\(([^()]+)\)", r"√(\1)", s, flags=re.IGNORECASE)
    s = re.sub(r"\\bar\{([^{}]+)\}", lambda m: m.group(1) + "\u0304", s)
    repls = [
        ("\\times", "×"), ("\\cdot", "·"), ("\\pm", "±"), ("+-", "±"),
        ("\\le", "≤"), ("<=", "≤"), ("\\ge", "≥"), (">=", "≥"),
        ("\\ne", "≠"), ("!=", "≠"), ("\\to", "→"), ("->", "→"),
        ("\\sum", "∑"), ("\\infty", "∞"),
        ("\\alpha", "α"), ("\\beta", "β"), ("\\gamma", "γ"), ("\\delta", "δ"),
        ("\\theta", "θ"), ("\\lambda", "λ"), ("\\mu", "μ"), ("\\sigma", "σ"), ("\\pi", "π"),
    ]
    for old, new in repls:
        s = s.replace(old, new)

    # Tokenize superscripts (^...) and subscripts (_...)
    pattern = re.compile(r"(\^|\_)(?:\{([^{}]+)\}|\(([^()]+)\)|(-?[A-Za-z0-9]+))")
    runs = []
    pos = 0
    for m in pattern.finditer(s):
        if m.start() > pos:
            runs.append(xml_run(s[pos:m.start()], "Cambria Math", size_pt, italic=True))
        kind = "superscript" if m.group(1) == "^" else "subscript"
        val = m.group(2) or m.group(3) or m.group(4) or ""
        runs.append(xml_run(val, "Cambria Math", size_pt, italic=True, vert_align=kind))
        pos = m.end()
    if pos < len(s):
        runs.append(xml_run(s[pos:], "Cambria Math", size_pt, italic=True))
    return "".join(runs)


def xml_field(instr, placeholder="", font="Times New Roman", size_pt=12, bold=False, italic=False):
    rpr = (
        f'<w:rPr><w:rFonts w:ascii="{escape(font)}" w:hAnsi="{escape(font)}" w:cs="{escape(font)}"/>'
        f'<w:sz w:val="{pt_to_half_pt(size_pt)}"/><w:szCs w:val="{pt_to_half_pt(size_pt)}"/>'
        f'<w:color w:val="000000"/>{"<w:b/>" if bold else ""}{"<w:i/>" if italic else ""}</w:rPr>'
    )
    parts = [
        f'<w:r>{rpr}<w:fldChar w:fldCharType="begin"/></w:r>',
        f'<w:r>{rpr}<w:instrText xml:space="preserve"> {escape(instr)} </w:instrText></w:r>',
        f'<w:r>{rpr}<w:fldChar w:fldCharType="separate"/></w:r>',
    ]
    if placeholder:
        parts.append(f'<w:r>{rpr}<w:t xml:space="preserve">{escape(placeholder)}</w:t></w:r>')
    parts.append(f'<w:r>{rpr}<w:fldChar w:fldCharType="end"/></w:r>')
    return "".join(parts)


def xml_paragraph(
    runs_xml,
    style=None,
    jc=None,
    line=None,
    before=0,
    after=0,
    first_line_twips=0,
    left_twips=0,
    hanging_twips=0,
    keep_next=False,
    page_break_before=False,
    sect_pr_xml=None,
):
    ppr = []
    if style:
        ppr.append(f'<w:pStyle w:val="{escape(style)}"/>')
    if keep_next:
        ppr.append("<w:keepNext/>")
    if page_break_before:
        ppr.append("<w:pageBreakBefore/>")
    if jc:
        ppr.append(f'<w:jc w:val="{jc}"/>')
    sp_attrs = [f'w:before="{int(before)}"', f'w:after="{int(after)}"']
    if line is not None:
        sp_attrs.append(f'w:line="{int(line)}"')
        sp_attrs.append('w:lineRule="auto"')
    ppr.append(f'<w:spacing {" ".join(sp_attrs)}/>')

    ind_attrs = []
    if left_twips:
        ind_attrs.append(f'w:left="{int(left_twips)}"')
    if first_line_twips:
        ind_attrs.append(f'w:firstLine="{int(first_line_twips)}"')
    if hanging_twips:
        ind_attrs.append(f'w:hanging="{int(hanging_twips)}"')
    if ind_attrs:
        ppr.append(f'<w:ind {" ".join(ind_attrs)}/>')
    if sect_pr_xml:
        ppr.append(sect_pr_xml)

    return f'<w:p><w:pPr>{"".join(ppr)}</w:pPr>{runs_xml}</w:p>'


def make_sect_pr(
    margins_cm,
    pg_fmt=None,
    pg_start=None,
    title_pg=False,
    header_rid="rId5",
    footer_rid="rId6",
    first_header_rid=None,
    first_footer_rid=None,
):
    refs = []
    if header_rid:
        refs.append(f'<w:headerReference w:type="default" r:id="{header_rid}"/>')
    if first_header_rid:
        refs.append(f'<w:headerReference w:type="first" r:id="{first_header_rid}"/>')
    if footer_rid:
        refs.append(f'<w:footerReference w:type="default" r:id="{footer_rid}"/>')
    if first_footer_rid:
        refs.append(f'<w:footerReference w:type="first" r:id="{first_footer_rid}"/>')

    pg_num = ""
    if pg_fmt:
        start_attr = f' w:start="{pg_start}"' if pg_start is not None else ""
        pg_num = f'<w:pgNumType w:fmt="{pg_fmt}"{start_attr}/>'

    tpg = "<w:titlePg/>" if title_pg else ""
    top = cm_to_twips(margins_cm.get("top", 4))
    bottom = cm_to_twips(margins_cm.get("bottom", 3))
    left = cm_to_twips(margins_cm.get("left", 4))
    right = cm_to_twips(margins_cm.get("right", 3))

    return (
        "<w:sectPr>"
        f'{"".join(refs)}'
        '<w:type w:val="nextPage"/>'
        '<w:pgSz w:w="11906" w:h="16838"/>'
        f'<w:pgMar w:top="{top}" w:right="{right}" w:bottom="{bottom}" w:left="{left}" w:header="708" w:footer="708" w:gutter="0"/>'
        f"{pg_num}"
        f"{tpg}"
        "</w:sectPr>"
    )


def format_initials(first_name: str):
    parts = [p for p in (first_name or "").strip().split() if p]
    return " ".join(p if p.endswith(".") else f"{p[0].upper()}." for p in parts)


def format_author_bib(author: dict):
    if not author:
        return ""
    if author.get("isInstitution"):
        return (author.get("lastName") or author.get("firstName") or "").strip()
    last = (author.get("lastName") or "").strip()
    init = format_initials(author.get("firstName") or "")
    if not last and not init:
        return ""
    return f"{last}, {init}" if init else last


def format_authors_list_bib(authors, is_editor=False):
    formatted = [format_author_bib(a) for a in (authors or [])]
    formatted = [a for a in formatted if a]
    if not formatted:
        res = "Tanpa nama"
    elif len(formatted) == 1:
        res = formatted[0]
    elif len(formatted) == 2:
        res = f"{formatted[0]} & {formatted[1]}"
    elif len(formatted) <= 7:
        res = ", ".join(formatted[:-1]) + f", & {formatted[-1]}"
    else:
        res = ", ".join(formatted[:6]) + f", ... {formatted[-1]}"
    if is_editor:
        res += " (Penyunting)"
    return res


def format_editors_inline(editors):
    formatted = []
    for e in editors or []:
        init = format_initials(e.get("firstName") or "")
        last = (e.get("lastName") or "").strip()
        formatted.append(f"{init} {last}".strip())
    formatted = [f for f in formatted if f]
    if not formatted:
        return ""
    if len(formatted) == 1:
        return formatted[0]
    if len(formatted) == 2:
        return f"{formatted[0]} & {formatted[1]}"
    return ", ".join(formatted[:-1]) + f", & {formatted[-1]}"


def format_apa_segments(ref: dict):
    segs = []

    def push(t, italic=False):
        if t:
            segs.append((t, italic))

    rtype = ref.get("type", "book")
    is_ed_as_author = bool(ref.get("isEditorAsAuthor")) and rtype == "book"
    author_str = format_authors_list_bib(ref.get("authors"), is_ed_as_author)
    year_str = (ref.get("year") or "").strip() or "t.t."
    date_part = f"{year_str}, {ref['datePublished']}" if ref.get("datePublished") else year_str
    title = to_upi_title_case((ref.get("title") or "Tanpa Judul").strip().rstrip("."))
    source_name = to_upi_title_case((ref.get("sourceName") or "").strip().rstrip(".,")) if ref.get("sourceName") else ""

    dot = "" if author_str.endswith(".") else "."
    push(f"{author_str}{dot} ({date_part}). ")

    if rtype == "book":
        push(title, True)
        if ref.get("edition"):
            push(f" ({ref['edition']})")
        push(".")
        if ref.get("city") or ref.get("publisher"):
            c = f"{ref['city']}: " if ref.get("city") else ""
            push(f" {c}{ref.get('publisher', '')}.")
    elif rtype == "book_chapter":
        push(f"{title}. ")
        ed = format_editors_inline(ref.get("editors"))
        if ed:
            push(f"Dalam {ed} (Penyunting), ")
        if source_name:
            push(source_name, True)
        if ref.get("pages"):
            push(f" (hlm. {ref['pages']})")
        push(".")
        if ref.get("city") or ref.get("publisher"):
            c = f"{ref['city']}: " if ref.get("city") else ""
            push(f" {c}{ref.get('publisher', '')}.")
    elif rtype in ("journal", "magazine_article"):
        push(f"{title}. ")
        if source_name:
            push(source_name, True)
            if ref.get("volume") or ref.get("pages"):
                push(", ")
        if ref.get("volume"):
            push(str(ref["volume"]), True)
        if ref.get("issue"):
            push(f"({ref['issue']})")
        if ref.get("pages"):
            push(f", {ref['pages']}")
        push(".")
        if ref.get("doi"):
            doi = ref["doi"].strip()
            doi_url = doi if doi.startswith("http") else f"https://doi.org/{doi}"
            push(f" {doi_url}")
        elif ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "encyclopedia_article":
        push(f"{title}. ")
        if source_name:
            push("Dalam ")
            push(source_name, True)
            if ref.get("volume"):
                push(f" (Vol. {ref['volume']})")
            if ref.get("pages"):
                push(f" (hlm. {ref['pages']})")
            push(".")
        if ref.get("city") or ref.get("publisher"):
            c = f"{ref['city']}: " if ref.get("city") else ""
            push(f" {c}{ref.get('publisher', '')}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "thesis":
        push(title, True)
        push(f". ({ref.get('thesisType') or 'Skripsi'}). ")
        loc = ", ".join(x for x in [source_name, ref.get("publisher"), ref.get("city")] if x)
        if loc:
            push(f"{loc}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "proceedings":
        push(f'"{title}". ')
        ed = format_editors_inline(ref.get("editors"))
        if ed:
            push(f"Dalam {ed} (Penyunting), ")
        if source_name:
            push(source_name, True)
        if ref.get("pages"):
            push(f" (hlm. {ref['pages']})")
        push(".")
        if ref.get("city") or ref.get("publisher"):
            c = f"{ref['city']}: " if ref.get("city") else ""
            push(f" {c}{ref.get('publisher', '')}.")
        if ref.get("doi"):
            doi = ref["doi"].strip()
            doi_url = doi if doi.startswith("http") else f"https://doi.org/{doi}"
            push(f" {doi_url}")
    elif rtype in ("government", "report", "working_paper"):
        push(title, True)
        if ref.get("edition"):
            push(f" ({ref['edition']})")
        push(".")
        if ref.get("city") or ref.get("publisher"):
            c = f"{ref['city']}: " if ref.get("city") else ""
            push(f" {c}{ref.get('publisher', '')}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype in ("statute", "bill", "hearing", "case"):
        push(title, True)
        if ref.get("edition"):
            push(f" ({ref['edition']})")
        if source_name:
            push(f", {source_name}")
        if ref.get("volume"):
            push(f" Vol. {ref['volume']}")
        if ref.get("pages"):
            push(f", hlm. {ref['pages']}")
        push(".")
        if ref.get("city") or ref.get("publisher"):
            c = f"{ref['city']}: " if ref.get("city") else ""
            push(f" {c}{ref.get('publisher', '')}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "computer_program":
        push(title, True)
        push(f" (Versi {ref['edition']}) [Perangkat Lunak]." if ref.get("edition") else " [Perangkat Lunak].")
        if ref.get("publisher"):
            push(f" {ref['publisher']}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "patent":
        push(title, True)
        push(f" (Paten No. {ref['edition']})." if ref.get("edition") else " [Paten].")
        if ref.get("publisher"):
            push(f" {ref['publisher']}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype in ("film", "television_broadcast"):
        tag = "[Film]" if rtype == "film" else "[Siaran Televisi]"
        push(title, True)
        push(f" {tag}.")
        pub_part = ", ".join(x for x in [source_name, ref.get("publisher")] if x)
        if pub_part:
            push(f" {pub_part}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "newspaper":
        push(f'"{title}". ')
        if source_name:
            push(source_name, True)
        if ref.get("pages"):
            push(f", hlm. {ref['pages']}")
        push(".")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    elif rtype == "website":
        push(title, True)
        push(". [Online].")
        if source_name:
            push(f" {source_name}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")
    else:
        push(title, True)
        push(".")
        if ref.get("publisher"):
            push(f" {ref['publisher']}.")
        if ref.get("url"):
            push(f" Diakses dari {ref['url']}")

    return segs


def format_in_text_citation(ref, style="parenthetical", page="", is_subsequent=False):
    if not ref:
        return "(Referensi Dihapus)"
    authors = [a for a in (ref.get("authors") or []) if (a.get("lastName") or a.get("firstName") or "").strip()]
    year = (ref.get("year") or "").strip() or "t.t."
    page_part = f", hlm. {page}" if page else ""
    names = [(a.get("lastName") or a.get("firstName") or "").strip() for a in authors]

    if not names:
        author_text = "Tanpa nama"
    elif len(names) == 1:
        author_text = names[0]
    elif len(names) == 2:
        author_text = f"{names[0]} & {names[1]}" if style == "parenthetical" else f"{names[0]} dan {names[1]}"
    else:
        # APA 7th: >= 3 penulis langsung "Nama dkk." tanpa koma sebelum dkk.
        author_text = f"{names[0]} dkk."

    if style == "narrative":
        return f"{author_text} ({year}{page_part})"
    return f"({author_text}, {year}{page_part})"


def get_section_number(chap_idx, indices, style="numeric"):
    chap_num = chap_idx + 1
    if style == "alpha":
        if len(indices) == 1:
            return f"{chr(65 + indices[0])}."
        if len(indices) == 2:
            return f"{indices[1] + 1}."
        return f"{chr(97 + indices[2])}."
    return f"{chap_num}." + ".".join(str(i + 1) for i in indices)


class DocxBuilder:
    def __init__(self, project: dict, options: dict | None = None):
        self.project = project
        self.options = options or {}
        self.fmt = project.get("format") or {}
        self.meta = project.get("metadata") or {}
        self.fm = project.get("frontMatter") or {}
        self.font = self.fmt.get("fontFamily", "Times New Roman")
        self.body_sz = self.fmt.get("bodyFontSizePt", 12)
        self.chap_sz = self.fmt.get("chapterTitleSizePt", 14)
        self.sub_sz = self.fmt.get("subHeadingSizePt", 12)
        self.body_line = spacing_to_line(self.fmt.get("bodyLineSpacing", 1.5))
        self.tight_line = spacing_to_line(self.fmt.get("tightLineSpacing", 1.0))
        self.first_indent = cm_to_twips(self.fmt.get("firstLineIndentCm", 1.25))
        self.margins = self.fmt.get("marginsCm") or {"top": 4, "bottom": 3, "left": 4, "right": 3}

        self.media = []  # list of (filename, bytes, rid)
        self.next_rid = 10
        self.next_docpr = 1
        self.cited_seen = set()

        # Build xref map & ref map
        self.ref_map = {r["id"]: r for r in (project.get("references") or [])}
        self.xref_map = {}
        self._build_xref_map()

    def _build_xref_map(self):
        for c_idx, chap in enumerate(self.project.get("chapters") or []):
            c_num = c_idx + 1
            t_cnt = 0
            f_cnt = 0

            def scan(blocks):
                nonlocal t_cnt, f_cnt
                for b in blocks or []:
                    if b.get("type") == "table":
                        t_cnt += 1
                        self.xref_map[b["id"]] = f"Tabel {c_num}.{t_cnt}"
                    elif b.get("type") == "figure":
                        f_cnt += 1
                        self.xref_map[b["id"]] = f"Gambar {c_num}.{f_cnt}"

            scan(chap.get("introBlocks"))

            def walk(secs):
                for s in secs or []:
                    scan(s.get("blocks"))
                    walk(s.get("children"))

            walk(chap.get("sections"))

    def add_image(self, img_bytes: bytes, max_width_cm: float):
        w_px, h_px, ext = get_image_dimensions(img_bytes)
        rid = f"rId{self.next_rid}"
        self.next_rid += 1
        fname = f"media/image_{self.next_rid}.{ext}"
        self.media.append((fname, img_bytes, rid))

        cx = int(max_width_cm * EMU_PER_CM)
        cy = int(cx * (h_px / w_px))
        # Cap height to 18 cm so it fits nicely on A4
        max_cy = int(18 * EMU_PER_CM)
        if cy > max_cy:
            cy = max_cy
            cx = int(cy * (w_px / h_px))

        docpr_id = self.next_docpr
        self.next_docpr += 1

        drawing = (
            f"<w:r><w:drawing>"
            f'<wp:inline distT="0" distB="0" distL="0" distR="0">'
            f'<wp:extent cx="{cx}" cy="{cy}"/>'
            f'<wp:docPr id="{docpr_id}" name="Picture {docpr_id}"/>'
            f"<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a=\"http://schemas.openxmlformats.org/drawingml/2006/main\" noChangeAspect=\"1\"/></wp:cNvGraphicFramePr>"
            f'<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
            f'<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            f'<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">'
            f"<pic:nvPicPr><pic:cNvPr id=\"{docpr_id}\" name=\"{fname}\"/><pic:cNvPicPr/></pic:nvPicPr>"
            f'<pic:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>'
            f'<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>'
            f"</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>"
        )
        return drawing

    def resolve_inline_tokens(self, text: str) -> str:
        if not text:
            return ""
        # Replace [@xref:id]
        text = re.sub(r"\[@xref:([^\]]+)\]", lambda m: self.xref_map.get(m.group(1), "[Rujukan]"), text)

        # Merge adjacent parenthetical citations -> (A, 2022; B, 2024) sorted A-Z (UPI hlm. 37)
        def repl_group(m):
            group = m.group(0)
            inner_parts = []
            for tok in re.finditer(r"\[@ref:([^\]]+)\]", group):
                parts = tok.group(1).split("|")
                rid = parts[0]
                style = parts[1] if len(parts) > 1 and parts[1] else "parenthetical"
                page = parts[2] if len(parts) > 2 else ""
                is_sub = rid in self.cited_seen
                self.cited_seen.add(rid)
                full = format_in_text_citation(self.ref_map.get(rid), style=style, page=page, is_subsequent=is_sub)
                inner_parts.append(full.strip("()"))
            inner_parts.sort(key=lambda s: s.lower())
            return "(" + "; ".join(inner_parts) + ")"

        text = re.sub(
            r"(?:\[@ref:[^\]|]+(?:\|parenthetical(?:\|[^\]]*)?)?\])(?:\s*;?\s*\[@ref:[^\]|]+(?:\|parenthetical(?:\|[^\]]*)?)?\])+",
            repl_group,
            text,
        )

        # Replace remaining single [@ref:id|style|page]
        def repl_ref(m):
            parts = m.group(1).split("|")
            rid = parts[0]
            style = parts[1] if len(parts) > 1 and parts[1] else "parenthetical"
            page = parts[2] if len(parts) > 2 else ""
            is_sub = rid in self.cited_seen
            self.cited_seen.add(rid)
            return format_in_text_citation(self.ref_map.get(rid), style=style, page=page, is_subsequent=is_sub)

        return re.sub(r"\[@ref:([^\]]+)\]", repl_ref, text)

    def render_rich_runs(self, text: str, size_pt=None, base_italic=False, base_bold=False, allow_auto_italic=True):
        sz = size_pt or self.body_sz
        # Protect math segments ($$...$$ and $...$) from auto-italicization & markdown
        math_tokens = []

        def stash_math(m):
            idx = len(math_tokens)
            raw = (m.group(1) if m.group(1) is not None else m.group(2)).strip()
            math_tokens.append(raw)
            return f"@@MATH{idx}@@"

        safe_text = re.sub(r"\$\$([^$]+)\$\$|\$([^$\n]+)\$", stash_math, text or "")
        if allow_auto_italic and self.fmt.get("autoItalicForeign", True) and not base_italic:
            safe_text = auto_italicize_foreign(safe_text, self.fmt.get("customForeignTerms"))
        resolved = self.resolve_inline_tokens(safe_text)
        # Parse **bold**, *italic*, and @@MATHn@@
        token_re = re.compile(r"(\*\*[^*]+\*\*|\*[^*]+\*|@@MATH\d+@@)")
        pos = 0
        out = []
        for m in token_re.finditer(resolved):
            if m.start() > pos:
                out.append(xml_run(resolved[pos : m.start()], self.font, sz, base_bold, base_italic))
            tok = m.group(1)
            if tok.startswith("@@MATH") and tok.endswith("@@"):
                m_idx = int(tok[6:-2])
                if 0 <= m_idx < len(math_tokens):
                    out.append(render_equation_runs(math_tokens[m_idx], sz))
            elif tok.startswith("**") and tok.endswith("**"):
                out.append(xml_run(tok[2:-2], self.font, sz, True, base_italic))
            elif tok.startswith("*") and tok.endswith("*"):
                out.append(xml_run(tok[1:-1], self.font, sz, base_bold, True))
            pos = m.end()
        if pos < len(resolved):
            out.append(xml_run(resolved[pos:], self.font, sz, base_bold, base_italic))
        return "".join(out)

    def build_table_xml(self, headers, rows):
        cols = max(len(headers or []), max((len(r) for r in (rows or [])), default=0), 1)
        printable_twips = 11906 - cm_to_twips(self.margins.get("left", 4)) - cm_to_twips(self.margins.get("right", 3))
        col_w = int(printable_twips / cols)

        grid = "".join(f'<w:gridCol w:w="{col_w}"/>' for _ in range(cols))
        tbl_pr = (
            "<w:tblPr>"
            f'<w:tblW w:w="{printable_twips}" w:type="dxa"/>'
            "<w:tblBorders>"
            '<w:top w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
            '<w:bottom w:val="single" w:sz="6" w:space="0" w:color="000000"/>'
            '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="CCCCCC"/>'
            '<w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/>'
            "</w:tblBorders>"
            "<w:tblCellMar>"
            '<w:top w:w="80" w:type="dxa"/><w:left w:w="100" w:type="dxa"/>'
            '<w:bottom w:w="80" w:type="dxa"/><w:right w:w="100" w:type="dxa"/>'
            "</w:tblCellMar>"
            "</w:tblPr>"
        )

        tr_list = []
        if headers:
            tcs = []
            for i in range(cols):
                val = headers[i] if i < len(headers) else ""
                p = xml_paragraph(self.render_rich_runs(str(val), size_pt=11, base_bold=True), jc="center", line=240)
                tcs.append(
                    f'<w:tc><w:tcPr><w:tcW w:w="{col_w}" w:type="dxa"/>'
                    '<w:tcBorders><w:bottom w:val="single" w:sz="6" w:space="0" w:color="000000"/></w:tcBorders>'
                    f"</w:tcPr>{p}</w:tc>"
                )
            tr_list.append(f'<w:tr><w:trPr><w:tblHeader/></w:trPr>{"".join(tcs)}</w:tr>')

        for r in rows or []:
            tcs = []
            for i in range(cols):
                val = r[i] if i < len(r) else ""
                p = xml_paragraph(self.render_rich_runs(str(val), size_pt=11), jc="left", line=240)
                tcs.append(f'<w:tc><w:tcPr><w:tcW w:w="{col_w}" w:type="dxa"/></w:tcPr>{p}</w:tc>')
            tr_list.append(f'<w:tr>{"".join(tcs)}</w:tr>')

        return f'<w:tbl>{tbl_pr}<w:tblGrid>{grid}</w:tblGrid>{"".join(tr_list)}</w:tbl>'

    def render_blocks(self, blocks, chap_num=1, tbl_counter=None, fig_counter=None):
        if tbl_counter is None:
            tbl_counter = [0]
        if fig_counter is None:
            fig_counter = [0]
        out = []

        for blk in blocks or []:
            btype = blk.get("type", "paragraph")
            if btype == "paragraph":
                text = (blk.get("text") or "").strip()
                if not text:
                    continue
                for para_line in re.split(r"\n{2,}", text):
                    para_line = para_line.strip()
                    if not para_line:
                        continue
                    out.append(
                        xml_paragraph(
                            self.render_rich_runs(para_line),
                            style="Normal",
                            jc="both",
                            line=self.body_line,
                            first_line_twips=self.first_indent,
                        )
                    )
            elif btype == "blockquote":
                text = (blk.get("text") or "").strip()
                if not text:
                    continue
                words = len(text.split())
                if words >= 40:
                    # UPI 2024 hlm. 36: >=40 kata, tanpa tanda kutip, 1 spasi, menjorok
                    out.append(
                        xml_paragraph(
                            self.render_rich_runs(text, allow_auto_italic=False),
                            style="Normal",
                            jc="both",
                            line=self.tight_line,
                            before=120,
                            after=120,
                            left_twips=self.first_indent,
                        )
                    )
                else:
                    # <40 kata: pakai tanda kutip ganda
                    quoted = f'"{text.strip(chr(34))}"'
                    out.append(
                        xml_paragraph(
                            self.render_rich_runs(quoted, allow_auto_italic=False),
                            style="Normal",
                            jc="both",
                            line=self.body_line,
                            first_line_twips=self.first_indent,
                        )
                    )
            elif btype == "list":
                items = blk.get("listItems") or []
                list_style = blk.get("listStyle", "ordered")
                try:
                    start_num = max(1, int(blk.get("listStart") or 1))
                except (ValueError, TypeError):
                    start_num = 1
                item_no = 0
                for raw_item in items:
                    if isinstance(raw_item, dict):
                        text_val = (raw_item.get("text") or "").strip()
                        detail_val = (raw_item.get("detail") or "").strip()
                    else:
                        text_val = (str(raw_item) if raw_item is not None else "").strip()
                        detail_val = ""
                    if not text_val and not detail_val:
                        continue
                    item_no += 1
                    idx_num = start_num + item_no - 1
                    if list_style == "unordered":
                        prefix = "•"
                    elif list_style == "alpha":
                        prefix = f"{chr(97 + ((idx_num - 1) % 26))}."
                    else:
                        prefix = f"{idx_num}."
                    out.append(
                        xml_paragraph(
                            xml_run(prefix, self.font, self.body_sz) + "<w:r><w:tab/></w:r>" + self.render_rich_runs(text_val),
                            style="Normal",
                            jc="both",
                            line=self.body_line,
                            left_twips=cm_to_twips(0.75),
                            hanging_twips=cm_to_twips(0.75),
                        )
                    )
                    if detail_val:
                        for d_line in detail_val.splitlines():
                            d_line = d_line.strip()
                            if not d_line:
                                continue
                            out.append(
                                xml_paragraph(
                                    self.render_rich_runs(d_line),
                                    style="Normal",
                                    jc="both",
                                    line=self.body_line,
                                    left_twips=cm_to_twips(0.75),
                                )
                            )
            elif btype == "table":
                td = blk.get("tableData") or {}
                tbl_counter[0] += 1
                cap = (td.get("caption") or "Tanpa Judul").strip().rstrip(".")
                cap_runs = (
                    xml_run(f"Tabel {chap_num}.", self.font, 11, bold=True)
                    + xml_field("SEQ Tabel \\* ARABIC", str(tbl_counter[0]), self.font, 11, bold=True)
                    + xml_run(f" {cap}", self.font, 11, bold=True)
                )
                out.append(xml_paragraph(cap_runs, style="Caption", jc="center", line=240, before=160, after=80, keep_next=True))
                out.append(self.build_table_xml(td.get("headers") or [], td.get("rows") or []))
                out.append(xml_paragraph("", line=240, after=120))
                note = (td.get("note") or "").strip()
                if note:
                    for n_line in note.splitlines():
                        n_line = n_line.strip()
                        if not n_line:
                            continue
                        out.append(
                            xml_paragraph(
                                self.render_rich_runs(n_line),
                                style="Normal",
                                jc="both",
                                line=self.body_line,
                                first_line_twips=self.first_indent,
                            )
                        )
            elif btype == "figure":
                fd = blk.get("figureData") or {}
                fig_counter[0] += 1
                cap = (fd.get("caption") or "Tanpa Keterangan").strip().rstrip(".")
                raw = decode_data_url(fd.get("imageDataUrl") or "")
                if raw:
                    pct = max(20, min(100, int(fd.get("widthPercent") or 80)))
                    printable_cm = 21.0 - float(self.margins.get("left", 4)) - float(self.margins.get("right", 3))
                    img_xml = self.add_image(raw, printable_cm * (pct / 100.0))
                    out.append(xml_paragraph(img_xml, jc="center", line=240, before=160, after=60, keep_next=True))
                cap_runs = (
                    xml_run(f"Gambar {chap_num}.", self.font, 11, bold=False)
                    + xml_field("SEQ Gambar \\* ARABIC", str(fig_counter[0]), self.font, 11, bold=False)
                    + xml_run(f" {cap}", self.font, 11, bold=False)
                )
                src = (fd.get("source") or "").strip()
                out.append(xml_paragraph(cap_runs, style="Caption", jc="center", line=240, before=40, after=(40 if src else 160), keep_next=bool(src)))
                if src:
                    out.append(
                        xml_paragraph(
                            xml_run(f"Sumber: {src}", self.font, 10, italic=True),
                            jc="center",
                            line=240,
                            before=0,
                            after=160,
                        )
                    )
            elif btype == "equation":
                eq = (blk.get("equationLatex") or "").strip()
                if eq:
                    out.append(
                        xml_paragraph(
                            render_equation_runs(eq, self.body_sz),
                            jc="center",
                            line=240,
                            before=120,
                            after=120,
                        )
                    )
        return "".join(out)

    def build_cover_section(self):
        mode = self.project.get("mode", "skripsi")
        deg_lbl = self.meta.get("degreeLabel", "Pendidikan")
        cover_titles = {
            "proposal": ("PROPOSAL SKRIPSI", f"diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Sarjana {deg_lbl}"),
            "skripsi": ("SKRIPSI", f"diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Sarjana {deg_lbl}"),
            "tesis": ("TESIS", f"diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Magister {deg_lbl}"),
            "disertasi": ("DISERTASI", f"diajukan untuk memenuhi sebagian syarat untuk memperoleh gelar Doktor {deg_lbl}"),
        }
        doc_type_str, degree_str = cover_titles.get(mode, cover_titles["skripsi"])
        formatted_title = to_upi_title_case(self.meta.get("title") or "")

        p = []
        p.append(xml_paragraph(self.render_rich_runs(formatted_title, size_pt=self.chap_sz, base_bold=True), jc="center", line=self.body_line, before=240, after=480))

        # Logo UPI (custom upload or default extracted UPI logo)
        logo_bytes = decode_data_url(self.meta.get("logoDataUrl") or "")
        if not logo_bytes and os.path.exists(DEFAULT_LOGO_PATH):
            with open(DEFAULT_LOGO_PATH, "rb") as f:
                logo_bytes = f.read()
        if logo_bytes:
            p.append(xml_paragraph(self.add_image(logo_bytes, 3.8), jc="center", line=240, before=240, after=480))

        p.append(xml_paragraph(xml_run(doc_type_str, self.font, self.chap_sz, bold=True), jc="center", line=240, before=240, after=160))
        if degree_str:
            p.append(xml_paragraph(xml_run(degree_str, self.font, self.body_sz), jc="center", line=self.tight_line, before=40, after=600))
        else:
            p.append(xml_paragraph("", line=240, after=600))

        p.append(xml_paragraph(xml_run("Oleh:", self.font, self.body_sz), jc="center", line=240, before=360, after=60))
        p.append(xml_paragraph(xml_run(self.meta.get("authorName") or "", self.font, self.body_sz, bold=True), jc="center", line=240, after=40))
        p.append(xml_paragraph(xml_run(self.meta.get("nim") or "", self.font, self.body_sz), jc="center", line=240, after=960))

        p.append(xml_paragraph(xml_run(f"PROGRAM STUDI {(self.meta.get('studyProgram') or '').upper()}", self.font, self.body_sz, bold=True), jc="center", line=240, before=480, after=40))
        p.append(xml_paragraph(xml_run((self.meta.get("facultyOrCampus") or "").upper(), self.font, self.body_sz, bold=True), jc="center", line=240, after=40))
        p.append(xml_paragraph(xml_run((self.meta.get("university") or "UNIVERSITAS PENDIDIKAN INDONESIA").upper(), self.font, self.body_sz, bold=True), jc="center", line=240, after=40))
        p.append(
            xml_paragraph(
                xml_run(str(self.meta.get("year") or ""), self.font, self.body_sz, bold=True),
                jc="center",
                line=240,
                sect_pr_xml=make_sect_pr(self.margins),
            )
        )
        return "".join(p)

    def build_front_matter_section(self):
        mode = self.project.get("mode", "skripsi")
        p = []
        first_roman = [True]

        def end_front_page():
            pg_start = 1 if first_roman[0] else None
            first_roman[0] = False
            p.append(
                xml_paragraph(
                    "",
                    line=240,
                    sect_pr_xml=make_sect_pr(
                        self.margins,
                        pg_fmt="lowerRoman",
                        pg_start=pg_start,
                        title_pg=False,
                        header_rid="rId5",
                        footer_rid="rId3",
                    ),
                )
            )

        # 1. Halaman Pengesahan (Lampiran 3 & 4)
        formatted_title = to_upi_title_case(self.meta.get("title") or "")
        p.append(xml_paragraph(xml_run("LEMBAR PENGESAHAN", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=240))
        p.append(xml_paragraph(xml_run((self.meta.get("authorName") or "").upper(), self.font, self.body_sz, bold=True), jc="center", line=240, after=80))
        p.append(xml_paragraph(self.render_rich_runs(formatted_title, size_pt=self.body_sz, base_bold=True), jc="center", line=self.tight_line, after=360))
        approve_label = "disetujui dan disahkan oleh panitia disertasi:" if mode == "disertasi" else "disetujui dan disahkan oleh pembimbing:"
        p.append(xml_paragraph(xml_run(approve_label, self.font, self.body_sz), jc="center", line=240, after=280))

        for adv in self.meta.get("advisors") or []:
            p.append(xml_paragraph(xml_run(adv.get("role") or "Pembimbing", self.font, self.body_sz), jc="center", line=240, after=480))
            p.append(xml_paragraph(xml_run(adv.get("name") or "", self.font, self.body_sz, bold=True), jc="center", line=240, after=20))
            p.append(xml_paragraph(xml_run(f"NIP. {adv.get('nip') or '-'}", self.font, self.body_sz), jc="center", line=240, after=320))

        kaprodi = self.meta.get("headOfProgram") or {}
        p.append(xml_paragraph(xml_run("Mengetahui,", self.font, self.body_sz), jc="center", line=240, before=120, after=40))
        p.append(xml_paragraph(xml_run(f"Ketua Program Studi {self.meta.get('studyProgram') or ''}", self.font, self.body_sz), jc="center", line=240, after=480))
        p.append(xml_paragraph(xml_run(kaprodi.get("name") or "", self.font, self.body_sz, bold=True), jc="center", line=240, after=20))
        p.append(xml_paragraph(xml_run(f"NIP. {kaprodi.get('nip') or '-'}", self.font, self.body_sz), jc="center", line=240, after=120))
        end_front_page()

        # 2. Pernyataan Bebas Plagiarisme (Lampiran 4, untuk Skripsi/Tesis/Disertasi)
        if mode != "proposal":
            p.append(xml_paragraph(xml_run("PERNYATAAN BEBAS PLAGIARISME", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=360))
            p.append(xml_paragraph(xml_run("Saya yang bertanda tangan di bawah ini:", self.font, self.body_sz), jc="left", line=self.body_line, after=80))
            for lbl, val in [
                ("Nama", self.meta.get("authorName") or ""),
                ("NIM", self.meta.get("nim") or ""),
                ("Program Studi", self.meta.get("studyProgram") or ""),
                ("Judul Karya", formatted_title),
            ]:
                p.append(xml_paragraph(xml_run(f"{lbl:<15}: ", self.font, self.body_sz) + self.render_rich_runs(val, size_pt=self.body_sz), jc="left", line=self.tight_line, after=60))

            p.append(
                xml_paragraph(
                    xml_run(
                        "Dengan ini menyatakan bahwa karya tulis ini merupakan hasil kerja saya sendiri. Saya menjamin bahwa seluruh isi karya ini, baik sebagian maupun keseluruhan, bukan merupakan plagiarisme dari karya orang lain, kecuali pada bagian yang telah dinyatakan dan disebutkan sumbernya dengan jelas.",
                        self.font,
                        self.body_sz,
                    ),
                    jc="both",
                    line=self.body_line,
                    before=240,
                    after=160,
                    first_line_twips=self.first_indent,
                )
            )
            p.append(
                xml_paragraph(
                    xml_run(
                        f"Jika di kemudian hari ditemukan pelanggaran terhadap etika akademik atau unsur plagiarisme, saya bersedia menerima sanksi sesuai peraturan yang berlaku di {self.meta.get('university') or 'Universitas Pendidikan Indonesia'}.",
                        self.font,
                        self.body_sz,
                    ),
                    jc="both",
                    line=self.body_line,
                    after=480,
                    first_line_twips=self.first_indent,
                )
            )
            p.append(xml_paragraph(xml_run(f"{self.meta.get('city') or 'Bandung'}, {self.meta.get('dateText') or ''}", self.font, self.body_sz), jc="right", line=240, after=600))
            p.append(xml_paragraph(xml_run(f"({self.meta.get('authorName') or ''})", self.font, self.body_sz, bold=True), jc="right", line=240))
            end_front_page()

        # 3. Kata Pengantar
        if mode != "proposal" and (self.fm.get("kataPengantar") or "").strip():
            p.append(xml_paragraph(xml_run("KATA PENGANTAR", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=360))
            for para_line in re.split(r"\n{2,}", self.fm["kataPengantar"].strip()):
                p.append(xml_paragraph(self.render_rich_runs(para_line.strip()), jc="both", line=self.body_line, first_line_twips=self.first_indent))
            p.append(xml_paragraph(xml_run(f"{self.meta.get('city') or 'Bandung'}, {self.meta.get('dateText') or ''}", self.font, self.body_sz), jc="right", line=240, before=360, after=480))
            p.append(xml_paragraph(xml_run("Penulis,", self.font, self.body_sz), jc="right", line=240))
            end_front_page()

        # 4. Abstrak (ID) & Abstract (EN) — 1 spasi sesuai UPI 2024 hlm. 27
        if mode != "proposal":
            if (self.fm.get("abstrakId") or "").strip():
                p.append(xml_paragraph(xml_run("ABSTRAK", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=240))
                p.append(xml_paragraph(self.render_rich_runs(formatted_title, size_pt=self.body_sz, base_bold=True), jc="center", line=self.tight_line, after=120))
                p.append(xml_paragraph(xml_run(f"Oleh: {self.meta.get('authorName') or ''} ({self.meta.get('nim') or ''})", self.font, self.body_sz), jc="center", line=self.tight_line, after=240))
                p.append(xml_paragraph(self.render_rich_runs(self.fm["abstrakId"].strip()), jc="both", line=self.tight_line, after=160))
                kws = ", ".join(self.fm.get("keywordsId") or [])
                if kws:
                    p.append(xml_paragraph(xml_run("Kata Kunci: ", self.font, self.body_sz, bold=True) + xml_run(kws, self.font, self.body_sz), jc="left", line=self.tight_line))
                end_front_page()

            if (self.fm.get("abstrakEn") or "").strip():
                p.append(xml_paragraph(xml_run("ABSTRACT", self.font, self.chap_sz, bold=True, italic=True), style="Heading1", jc="center", line=240, after=240))
                p.append(xml_paragraph(self.render_rich_runs(self.fm["abstrakEn"].strip(), base_italic=True), jc="both", line=self.tight_line, after=160))
                kws_en = ", ".join(self.fm.get("keywordsEn") or [])
                if kws_en:
                    p.append(xml_paragraph(xml_run("Keywords: ", self.font, self.body_sz, bold=True, italic=True) + xml_run(kws_en, self.font, self.body_sz, italic=True), jc="left", line=self.tight_line))
                end_front_page()

        # 5. Daftar Isi (Native Word TOC field)
        p.append(xml_paragraph(xml_run("DAFTAR ISI", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=240))
        p.append(
            xml_paragraph(
                xml_field('TOC \\o "1-3" \\h \\z \\u', "Klik kanan -> Update Field (atau tekan Ctrl+A lalu F9) di Microsoft Word untuk mengisi nomor halaman otomatis.", self.font, 11, italic=True),
                jc="left",
                line=self.tight_line,
            )
        )
        end_front_page()

        # 6. Daftar Tabel (Native Word LOT field)
        p.append(xml_paragraph(xml_run("DAFTAR TABEL", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=240))
        p.append(xml_paragraph(xml_field('TOC \\h \\z \\c "Tabel"', "Klik kanan -> Update Field di Word untuk memperbarui Daftar Tabel.", self.font, 11, italic=True), jc="left", line=self.tight_line))
        end_front_page()

        # 7. Daftar Gambar (Native Word LOF field)
        p.append(xml_paragraph(xml_run("DAFTAR GAMBAR", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=240))
        p.append(xml_paragraph(xml_field('TOC \\h \\z \\c "Gambar"', "Klik kanan -> Update Field di Word untuk memperbarui Daftar Gambar.", self.font, 11, italic=True), jc="left", line=self.tight_line))
        end_front_page()

        return "".join(p)

    def build_chapter_section(self, chap, chap_idx, is_first_body_section, is_last_section):
        p = []
        chap_num = chap_idx + 1
        sub_style = self.fmt.get("subHeadingStyle", "numeric")

        # BAB I + Title (Heading 1, centered, 14pt bold)
        p.append(
            xml_paragraph(
                xml_run(f"BAB {chap.get('romanNumber') or chap_num}", self.font, self.chap_sz, bold=True)
                + "<w:r><w:br/></w:r>"
                + xml_run((chap.get("title") or "").upper().rstrip("."), self.font, self.chap_sz, bold=True),
                style="Heading1",
                jc="center",
                line=240,
                after=320,
            )
        )

        tbl_cnt = [0]
        fig_cnt = [0]
        p.append(self.render_blocks(chap.get("introBlocks"), chap_num, tbl_cnt, fig_cnt))

        def walk_sections(sections, parent_indices):
            for s_idx, sec in enumerate(sections or []):
                cur_idx = parent_indices + [s_idx]
                num_str = get_section_number(chap_idx, cur_idx, sub_style)
                lvl = min(4, max(2, len(cur_idx) + 1))
                style_name = f"Heading{lvl}"
                title_clean = (sec.get("title") or "").strip().rstrip(".")
                p.append(
                    xml_paragraph(
                        xml_run(f"{num_str} {title_clean}", self.font, self.sub_sz, bold=True, italic=(lvl == 4)),
                        style=style_name,
                        jc="left",
                        line=self.body_line,
                        before=180,
                        after=80,
                        keep_next=True,
                    )
                )
                p.append(self.render_blocks(sec.get("blocks"), chap_num, tbl_cnt, fig_cnt))
                walk_sections(sec.get("children"), cur_idx)

        walk_sections(chap.get("sections"), [])

        sect_pr = make_sect_pr(
            self.margins,
            pg_fmt="decimal",
            pg_start=1 if is_first_body_section else None,
            title_pg=True,
            header_rid="rId2",       # Top-right page number on subsequent pages
            footer_rid="rId6",       # Empty footer on subsequent pages (prevents Word Link-to-Previous!)
            first_header_rid="rId5", # Empty header on first page of chapter
            first_footer_rid="rId3", # Bottom-center page number on first page of chapter
        )
        if is_last_section:
            return "".join(p), sect_pr
        p.append(xml_paragraph("", line=240, sect_pr_xml=sect_pr))
        return "".join(p), None

    def build_references_section(self, is_first_body_section, is_last_section):
        p = []
        p.append(xml_paragraph(xml_run("DAFTAR PUSTAKA", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=320))

        refs = sorted(
            self.project.get("references") or [],
            key=lambda r: "".join(t for t, _ in format_apa_segments(r)).lower(),
        )
        for ref in refs:
            segs = format_apa_segments(ref)
            runs = "".join(xml_run(t, self.font, self.body_sz, italic=it) for t, it in segs)
            p.append(
                xml_paragraph(
                    runs,
                    style="Normal",
                    jc="both",
                    line=self.tight_line,
                    after=120,
                    left_twips=self.first_indent,
                    hanging_twips=self.first_indent,
                )
            )

        sect_pr = make_sect_pr(
            self.margins,
            pg_fmt="decimal",
            pg_start=1 if is_first_body_section else None,
            title_pg=True,
            header_rid="rId2",
            footer_rid="rId6",
            first_header_rid="rId5",
            first_footer_rid="rId3",
        )
        if is_last_section:
            return "".join(p), sect_pr
        p.append(xml_paragraph("", line=240, sect_pr_xml=sect_pr))
        return "".join(p), None

    def build_appendices_section(self, is_first_body_section):
        p = []
        apps = self.project.get("appendices") or []
        p.append(xml_paragraph(xml_run("LAMPIRAN", self.font, self.chap_sz, bold=True), style="Heading1", jc="center", line=240, after=320))
        for idx, app in enumerate(apps):
            if idx > 0:
                p.append(
                    xml_paragraph(
                        "",
                        line=240,
                        sect_pr_xml=make_sect_pr(
                            self.margins,
                            pg_fmt="decimal",
                            pg_start=1 if (is_first_body_section and idx == 1) else None,
                            title_pg=True,
                            header_rid="rId2",
                            footer_rid="rId6",
                            first_header_rid="rId5",
                            first_footer_rid="rId3",
                        ),
                    )
                )
            p.append(
                xml_paragraph(
                    xml_run(f"Lampiran {idx + 1}: {(app.get('title') or '').strip()}", self.font, self.sub_sz, bold=True),
                    style="Heading2",
                    jc="left",
                    line=self.body_line,
                    before=200,
                    after=100,
                )
            )
            p.append(self.render_blocks(app.get("blocks"), chap_num=idx + 1))

        sect_pr = make_sect_pr(
            self.margins,
            pg_fmt="decimal",
            pg_start=1 if (is_first_body_section and len(apps) <= 1) else None,
            title_pg=True,
            header_rid="rId2",
            footer_rid="rId6",
            first_header_rid="rId5",
            first_footer_rid="rId3",
        )
        return "".join(p), sect_pr

    def build(self) -> bytes:
        scope_mode = self.options.get("mode", "full")
        include_cover = self.options.get("includeCover", True)
        include_front = self.options.get("includeFrontMatter", scope_mode == "full")
        selected_chap_ids = set(self.options.get("chapterIds") or [])
        include_refs = self.options.get("includeReferences", scope_mode == "full")
        include_apps = self.options.get("includeAppendices", scope_mode == "full") and bool(self.project.get("appendices"))

        all_chapters = self.project.get("chapters") or []
        chapters_to_export = (
            [(i, c) for i, c in enumerate(all_chapters)]
            if scope_mode == "full" or not selected_chap_ids
            else [(i, c) for i, c in enumerate(all_chapters) if c.get("id") in selected_chap_ids]
        )

        body_parts = []
        if include_cover:
            body_parts.append(self.build_cover_section())
        if include_front:
            body_parts.append(self.build_front_matter_section())

        final_sect_pr = make_sect_pr(
            self.margins,
            pg_fmt="decimal",
            pg_start=1,
            title_pg=True,
            header_rid="rId2",
            footer_rid="rId6",
            first_header_rid="rId5",
            first_footer_rid="rId3",
        )

        body_section_count = len(chapters_to_export) + (1 if include_refs else 0) + (1 if include_apps else 0)
        emitted_body = 0

        for orig_idx, chap in chapters_to_export:
            emitted_body += 1
            is_first = emitted_body == 1
            is_last = emitted_body == body_section_count
            xml_part, tail_sect = self.build_chapter_section(chap, orig_idx, is_first, is_last)
            body_parts.append(xml_part)
            if tail_sect:
                final_sect_pr = tail_sect

        if include_refs:
            emitted_body += 1
            is_first = emitted_body == 1
            is_last = emitted_body == body_section_count
            xml_part, tail_sect = self.build_references_section(is_first, is_last)
            body_parts.append(xml_part)
            if tail_sect:
                final_sect_pr = tail_sect

        if include_apps:
            emitted_body += 1
            is_first = emitted_body == 1
            xml_part, tail_sect = self.build_appendices_section(is_first)
            body_parts.append(xml_part)
            if tail_sect:
                final_sect_pr = tail_sect

        document_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
            'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">'
            f'<w:body>{"".join(body_parts)}{final_sect_pr}</w:body></w:document>'
        )

        styles_xml = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="{escape(self.font)}" w:hAnsi="{escape(self.font)}" w:cs="{escape(self.font)}"/>
        <w:sz w:val="{pt_to_half_pt(self.body_sz)}"/>
        <w:szCs w:val="{pt_to_half_pt(self.body_sz)}"/>
        <w:color w:val="000000"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:line="{self.body_line}" w:lineRule="auto"/><w:jc w:val="both"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:jc w:val="center"/><w:outlineLvl w:val="0"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="{escape(self.font)}" w:hAnsi="{escape(self.font)}"/><w:b/><w:color w:val="000000"/><w:sz w:val="{pt_to_half_pt(self.chap_sz)}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:jc w:val="left"/><w:outlineLvl w:val="1"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="{escape(self.font)}" w:hAnsi="{escape(self.font)}"/><w:b/><w:color w:val="000000"/><w:sz w:val="{pt_to_half_pt(self.sub_sz)}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:jc w:val="left"/><w:outlineLvl w:val="2"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="{escape(self.font)}" w:hAnsi="{escape(self.font)}"/><w:b/><w:color w:val="000000"/><w:sz w:val="{pt_to_half_pt(self.sub_sz)}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading4">
    <w:name w:val="heading 4"/>
    <w:basedOn w:val="Normal"/>
    <w:next w:val="Normal"/>
    <w:pPr><w:keepNext/><w:jc w:val="left"/><w:outlineLvl w:val="3"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="{escape(self.font)}" w:hAnsi="{escape(self.font)}"/><w:b/><w:i/><w:color w:val="000000"/><w:sz w:val="{pt_to_half_pt(self.sub_sz)}"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Caption">
    <w:name w:val="caption"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:jc w:val="center"/><w:spacing w:line="240" w:lineRule="auto"/></w:pPr>
    <w:rPr><w:rFonts w:ascii="{escape(self.font)}" w:hAnsi="{escape(self.font)}"/><w:color w:val="000000"/><w:sz w:val="22"/></w:rPr>
  </w:style>
</w:styles>'''

        settings_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:settings xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:updateFields w:val="true"/>
</w:settings>'''

        header_right_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            + xml_paragraph(xml_field("PAGE", "1", self.font, self.body_sz), jc="right", line=240)
            + "</w:hdr>"
        )

        footer_center_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            + xml_paragraph(xml_field("PAGE", "1", self.font, self.body_sz), jc="center", line=240)
            + "</w:ftr>"
        )

        header_empty_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p/></w:hdr>'
        )

        footer_empty_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p/></w:ftr>'
        )

        rels_entries = [
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
            '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header_right.xml"/>',
            '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer_center.xml"/>',
            '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings" Target="settings.xml"/>',
            '<Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header_empty.xml"/>',
            '<Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer_empty.xml"/>',
        ]
        for fname, _, rid in self.media:
            rels_entries.append(
                f'<Relationship Id="{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="{fname}"/>'
            )

        doc_rels_xml = (
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            + "".join(rels_entries)
            + "</Relationships>"
        )

        root_rels_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>'''

        content_types_xml = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>
  <Override PartName="/word/header_right.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer_center.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
  <Override PartName="/word/header_empty.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>
  <Override PartName="/word/footer_empty.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>
</Types>'''

        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("[Content_Types].xml", content_types_xml)
            zf.writestr("_rels/.rels", root_rels_xml)
            zf.writestr("word/_rels/document.xml.rels", doc_rels_xml)
            zf.writestr("word/document.xml", document_xml)
            zf.writestr("word/styles.xml", styles_xml)
            zf.writestr("word/settings.xml", settings_xml)
            zf.writestr("word/header_right.xml", header_right_xml)
            zf.writestr("word/footer_center.xml", footer_center_xml)
            zf.writestr("word/header_empty.xml", header_empty_xml)
            zf.writestr("word/footer_empty.xml", footer_empty_xml)
            for fname, raw_bytes, _ in self.media:
                zf.writestr(f"word/{fname}", raw_bytes)
        return buf.getvalue()


def build_docx_bytes(project: dict, options: dict | None = None) -> bytes:
    return DocxBuilder(project, options).build()
