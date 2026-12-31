import { CUR_APP_VERSION, CUR_SW_NUM } from "./_version.mjs";
// 1.0.156 发文件给他看：PDF / Word(.docx) / Excel(.xlsx) 本机转成文字再当文本附件（src/doc-reader.js）。
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { docKind, tidyDocText, docxXmlToText, xlsxToText, DOC_MAX_CHARS, DOC_MAX_BYTES } from '../src/doc-reader.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

assert.ok(html.includes(`const APP_VERSION = "${CUR_APP_VERSION}"`) && sw.includes(`const CACHE = "role-chat-cache-v${CUR_SW_NUM}";`), 'version 1.0.156 / sw v557');
assert.ok(pkg.devDependencies['pdfjs-dist'] && pkg.devDependencies.fflate, 'pdfjs-dist / fflate deps');

// docKind
assert.equal(docKind({ name: '合同.PDF' }), 'pdf');
assert.equal(docKind({ name: 'x', type: 'application/pdf' }), 'pdf');
assert.equal(docKind({ name: '报告.docx' }), 'docx');
assert.equal(docKind({ name: 'a', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), 'docx');
assert.equal(docKind({ name: '账单.xlsx' }), 'xlsx');
assert.equal(docKind({ name: 'a', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'xlsx');
assert.equal(docKind({ name: 'notes.txt', type: 'text/plain' }), '');
assert.equal(docKind({ name: 'old.doc' }), '');
assert.equal(docKind(null), '');
assert.equal(DOC_MAX_CHARS, 120000);
assert.equal(DOC_MAX_BYTES, 30 * 1024 * 1024);

// tidyDocText
const short = tidyDocText('a  \r\n\n\n\nb\u0000');
assert.deepEqual(short, { text: 'a\n\nb', truncated: false });
const long = tidyDocText('字'.repeat(DOC_MAX_CHARS + 50));
assert.equal(long.truncated, true);
assert.equal(long.text.length, DOC_MAX_CHARS);

// docxXmlToText：只取 <w:t>，段落换行，单元格 Tab
const docx = '<w:document><w:body><w:p><w:r><w:instrText>PAGE</w:instrText><w:t>你好</w:t></w:r><w:r><w:t xml:space="preserve"> 世界 &amp; &lt;他&gt;</w:t></w:r></w:p>'
  + '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>A1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>B1</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
const docxText = docxXmlToText(docx);
assert.ok(docxText.startsWith('你好 世界 & <他>\n'), 'docx paragraph text');
assert.ok(!docxText.includes('PAGE'), 'docx field code must be skipped');
assert.ok(docxText.includes('A1') && docxText.includes('B1'), 'docx table cells');

// xlsxToText：sharedStrings + inlineStr + 数字
const enc = (s) => new TextEncoder().encode(s);
const files = {
  'xl/sharedStrings.xml': enc('<sst><si><t>姓名</t></si><si><r><t>顾</t></r><r><t>祁砚</t></r></si></sst>'),
  'xl/workbook.xml': enc('<workbook><sheets><sheet name="名单" sheetId="1"/><sheet name="第二页" sheetId="2"/></sheets></workbook>'),
  'xl/worksheets/sheet1.xml': enc('<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>42</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>备注</t></is></c></row></sheetData></worksheet>'),
  'xl/worksheets/sheet2.xml': enc('<worksheet><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>'),
};
const xlsx = xlsxToText(files);
assert.ok(xlsx.includes('## 名单\n姓名\t42\n顾祁砚\t备注'), 'xlsx sharedStrings + inlineStr');
assert.ok(xlsx.includes('## 第二页\n1'), 'xlsx second sheet');

// index.html 接线
assert.ok(/id="file-input" accept="[^"]*\.pdf[^"]*\.docx[^"]*\.xlsx[^"]*"/.test(html), 'file-input accept must include .pdf/.docx/.xlsx');
const stage = html.slice(html.indexOf('function stageTextFile(file)'), html.indexOf('if (file.size > TEXT_FILE_MAX_BYTES)', html.indexOf('function stageTextFile(file)')));
assert.ok(stage.includes('window.gqyDocKind(file)') && stage.includes('window.gqyReadDocument(file)') && stage.includes('pendingAttachments.push'), 'stageTextFile document branch');
assert.ok(html.includes('<script type="module" src="./src/doc-reader.js"></script>'), 'doc-reader.js script tag');
assert.ok(html.indexOf('src="./src/doc-reader.js"') < html.indexOf('src="./src/album-agency.js"'), 'doc-reader before album-agency');

console.log('doc reader 156 regression passed');
