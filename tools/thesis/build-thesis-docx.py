from copy import deepcopy
from pathlib import Path
import os
import re

from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt

MAIN = Path(os.environ.get('MAIN_REPO', r'C:\workspace\beibu-gulf-project'))
THESIS = MAIN / 'thesis-defense'
SOURCE = THESIS / '论文初稿-全文-20261120.docx'
MARKDOWN = THESIS / '论文修正版-空间格局与条件饱和-20261125.md'
OUTPUT = THESIS / '论文修正版-空间格局与条件饱和-20261125.docx'

CITATION = re.compile(r'(\[(?:[1-9]\d*)(?:[-,][1-9]\d*)*\])')
IMAGE = re.compile(r'^!\[(.+?)\]\((.+?)\)$')


def set_run_font(run, size=12, east_asia='宋体', bold=False, latin='Times New Roman'):
    run.font.name = latin
    run.font.size = Pt(size)
    run.font.bold = bold
    run._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'), east_asia)


def set_repeat_header(row):
    tr_pr = row._tr.get_or_add_trPr()
    header = OxmlElement('w:tblHeader')
    header.set(qn('w:val'), 'true')
    tr_pr.append(header)


def prevent_row_split(row):
    tr_pr = row._tr.get_or_add_trPr()
    tr_pr.append(OxmlElement('w:cantSplit'))


def add_text_with_citations(paragraph, text, size=12, bold=False):
    for part in CITATION.split(text):
        if not part:
            continue
        run = paragraph.add_run(part)
        set_run_font(run, size=size, bold=bold)
        if CITATION.fullmatch(part):
            run.font.superscript = True


def add_body(doc, text, english=False, reference=False, note=False):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.JUSTIFY
    pf = p.paragraph_format
    pf.line_spacing = 1.0
    pf.space_before = Pt(0)
    pf.space_after = Pt(0)
    if reference:
        pf.left_indent = Cm(0.74)
        pf.first_line_indent = Cm(-0.74)
    elif note:
        pf.first_line_indent = Cm(0)
    else:
        pf.first_line_indent = Pt(24)
    size = 10.5 if note else 12
    if reference:
        run = p.add_run(text)
        set_run_font(run, size=size)
    elif text.startswith('关键词：') or text.startswith('Keywords:'):
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        pf.first_line_indent = Cm(0)
        split_at = text.find('：') + 1 if text.startswith('关键词：') else text.find(':') + 1
        first = p.add_run(text[:split_at])
        set_run_font(first, size=size, bold=True)
        rest = p.add_run(text[split_at:])
        set_run_font(rest, size=size)
    else:
        add_text_with_citations(p, text, size=size)
    return p


def add_heading(doc, text, level):
    p = doc.add_paragraph(style=f'Heading {level}')
    if level == 1:
        p.paragraph_format.page_break_before = True
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(12)
        size = 16
    elif level == 2:
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_before = Pt(12)
        p.paragraph_format.space_after = Pt(6)
        size = 14
    else:
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_before = Pt(6)
        p.paragraph_format.space_after = Pt(3)
        size = 12
    p.paragraph_format.keep_with_next = True
    p.paragraph_format.line_spacing = 1.0
    run = p.add_run(text)
    set_run_font(run, size=size, east_asia='黑体', bold=True)
    return p


def math_run(text):
    return f'<m:r><m:rPr><m:sty m:val="p"/></m:rPr><m:t>{text}</m:t></m:r>'


def math_sub(base, sub):
    return f'<m:sSub><m:e>{math_run(base)}</m:e><m:sub>{math_run(sub)}</m:sub></m:sSub>'


def math_frac(num, den):
    return f'<m:f><m:num>{num}</m:num><m:den>{den}</m:den></m:f>'


def math_sum(body, sub='', sup=''):
    sub_hide = '' if sub else '<m:subHide m:val="1"/>'
    sup_hide = '' if sup else '<m:supHide m:val="1"/>'
    sub_xml = f'<m:sub>{math_run(sub)}</m:sub>' if sub else '<m:sub/>'
    sup_xml = f'<m:sup>{math_run(sup)}</m:sup>' if sup else '<m:sup/>'
    props = f'<m:naryPr><m:chr m:val="∑"/><m:limLoc m:val="undOvr"/>{sub_hide}{sup_hide}</m:naryPr>'
    return f'<m:nary>{props}{sub_xml}{sup_xml}<m:e>{body}</m:e></m:nary>'


def equation_xml(key):
    if key.startswith('S_i='):
        body = math_sub('S', 'i') + math_run('=') + math_sum(math_sub('w', 'j') + math_sub('s', 'ij'), 'j=1', '5')
    elif key.startswith('I='):
        numerator = math_sum(math_sum(math_sub('w', 'ij') + math_run('(') + math_sub('x', 'i') + math_run('−x̄)(') + math_sub('x', 'j') + math_run('−x̄)'), 'j'), 'i')
        denominator = math_sum(math_run('(') + math_sub('x', 'i') + math_run('−x̄)²'), 'i')
        body = math_run('I=') + math_frac(math_run('n'), math_run('W')) + math_frac(numerator, denominator)
    elif key.startswith('J(A,B)'):
        jaccard = math_run('J(A,B)=') + math_frac(math_run('|A∩B|'), math_run('|A∪B|'))
        replacement = math_run('，') + math_sub('R', '50') + math_run('=1−') + math_frac(math_run('|A∩B|'), math_run('50'))
        body = jaccard + replacement
    elif key.startswith('\\mathrm{MAPE}'):
        mape = math_frac(math_run('100'), math_run('n')) + math_sum(math_run('|') + math_frac(math_sub('y', 't') + math_run('−') + math_sub('ŷ', 't'), math_sub('y', 't')) + math_run('|'), 't=1', 'n')
        body = math_run('MAPE=') + mape
    elif key.startswith('\\mathrm{PICP}'):
        picp = math_frac(math_run('1'), math_run('n')) + math_sum(math_run('1(') + math_sub('L', 't') + math_run('≤') + math_sub('y', 't') + math_run('≤') + math_sub('U', 't') + math_run(')'), 't=1', 'n')
        body = math_run('PICP=') + picp
    elif key.startswith('U_{k,y,s,c}'):
        body = math_sub('U', 'k,y,s,c') + math_run('=') + math_frac(math_sub('D', 'k,y,s,c'), math_sub('C', 'k,y,c')) + math_run('，') + math_sub('U', 'k,y,s,c') + math_run('≥1⇒越线')
    else:
        body = math_run(key.replace('\\', ''))
    return parse_xml(f'<m:oMathPara {nsdecls("m")}><m:oMath>{body}</m:oMath></m:oMathPara>')


def add_equation(doc, key):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(6)
    p._p.append(equation_xml(key))


def add_caption(doc, text, figure=False):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = not figure
    run = p.add_run(text)
    set_run_font(run, size=10.5, bold=not figure)
    return p


def add_figure(doc, caption, relative):
    path = (THESIS / relative).resolve()
    if not path.exists():
        raise FileNotFoundError(path)
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(6)
    p.paragraph_format.space_after = Pt(0)
    p.paragraph_format.keep_with_next = True
    shape = p.add_run().add_picture(str(path), width=Cm(15.2))
    if shape.height > Cm(19):
        ratio = Cm(19) / shape.height
        shape.width = int(shape.width * ratio)
        shape.height = Cm(19)
    doc_pr = shape._inline.docPr
    doc_pr.set('descr', caption)
    add_caption(doc, caption, figure=True)


def column_weights(n):
    return {
        2: [1, 2],
        3: [1.2, 1.2, 2.8],
        4: [1.4, 1, 1, 1.5],
        5: [1.5, 1, 1, 1, 1],
        6: [1.5, 1, 1, 1, 1, 1],
        7: [0.65, 1.65, 0.65, 1.05, 0.8, 0.8, 1.2],
    }.get(n, [1] * n)


def add_table(doc, rows):
    ncols = len(rows[0])
    table = doc.add_table(rows=len(rows), cols=ncols)
    table.style = 'Table Grid'
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    weights = column_weights(ncols)
    widths = [Cm(16.0 * w / sum(weights)) for w in weights]
    font_size = 8.5 if ncols >= 6 else 9.5
    for r_idx, values in enumerate(rows):
        row = table.rows[r_idx]
        prevent_row_split(row)
        if r_idx == 0:
            set_repeat_header(row)
        for c_idx, value in enumerate(values):
            cell = row.cells[c_idx]
            cell.width = widths[c_idx]
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            p = cell.paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.CENTER if len(value) <= 20 else WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.0
            run = p.add_run(value)
            set_run_font(run, size=font_size, bold=(r_idx == 0))
    return table


def parse_table(lines, start):
    raw = []
    i = start
    while i < len(lines) and lines[i].strip().startswith('|'):
        raw.append(lines[i].strip())
        i += 1
    rows = []
    for idx, line in enumerate(raw):
        cells = [cell.strip() for cell in line.strip('|').split('|')]
        if idx == 1 and all(re.fullmatch(r':?-+:?', cell) for cell in cells):
            continue
        rows.append(cells)
    return rows, i


def main():
    doc = Document(str(SOURCE))
    cover = [deepcopy(p._p) for p in doc.paragraphs[:12]]
    cover[1].xpath('.//w:t')[0].text = '基于AHP-GIS与情景分析的'
    cover[2].xpath('.//w:t')[0].text = '北部湾港临港扩展空间及条件饱和研究'
    body = doc._element.body
    for child in list(body):
        if child.tag != qn('w:sectPr'):
            body.remove(child)
    sect_pr = body.sectPr
    for element in cover:
        body.insert(body.index(sect_pr), element)

    normal = doc.styles['Normal']
    normal.font.name = 'Times New Roman'
    normal.font.size = Pt(12)
    normal._element.get_or_add_rPr().rFonts.set(qn('w:eastAsia'), '宋体')

    lines = MARKDOWN.read_text(encoding='utf-8').splitlines()
    start = next(i for i, line in enumerate(lines) if line.strip() == '# 摘 要')
    in_references = False
    i = start
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if line.startswith('# '):
            title = line[2:].strip()
            add_heading(doc, title, 1)
            in_references = title == '参考文献'
            i += 1
            continue
        if line.startswith('## '):
            add_heading(doc, line[3:].strip(), 2)
            i += 1
            continue
        if line.startswith('### '):
            add_heading(doc, line[4:].strip(), 3)
            i += 1
            continue
        if line.startswith('$$') and line.endswith('$$'):
            add_equation(doc, line[2:-2])
            i += 1
            continue
        image = IMAGE.match(line)
        if image:
            add_figure(doc, image.group(1), image.group(2))
            i += 1
            continue
        if line.startswith('**表') and line.endswith('**'):
            add_caption(doc, line[2:-2])
            i += 1
            continue
        if line.startswith('|'):
            rows, i = parse_table(lines, i)
            add_table(doc, rows)
            continue
        add_body(doc, line, reference=in_references, note=line.startswith('注：'))
        i += 1

    doc.core_properties.title = '基于AHP-GIS与情景分析的北部湾港临港扩展空间及条件饱和研究——以平陆运河通航为背景'
    doc.core_properties.author = '姜皓源'
    doc.core_properties.subject = '北部湾大学地理信息科学本科毕业论文（修正版）'
    doc.core_properties.comments = '保留原稿另存；空间与时间结论均来自2026-11-24至25日复算产物。'
    settings = doc.settings._element
    if not settings.xpath('./w:updateFields'):
        update = OxmlElement('w:updateFields')
        update.set(qn('w:val'), 'true')
        settings.append(update)
    doc.save(str(OUTPUT))

    check = Document(str(OUTPUT))
    image_count = len(check.part.package.part_related_by('http://schemas.openxmlformats.org/officeDocument/2006/relationships/image')._rels) if False else len(check.inline_shapes)
    print(f'output={OUTPUT}')
    print(f'paragraphs={len(check.paragraphs)} tables={len(check.tables)} inline_images={image_count}')
    if len(check.tables) != 13 or image_count != 8:
        raise RuntimeError('DOCX结构数量不符合论文设计')


if __name__ == '__main__':
    main()
