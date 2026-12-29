// 1.0.156 发文件给他看：PDF / Word(.docx) / Excel(.xlsx) 在本机转成文字，作为文本附件发出去（思路来自北极星 attachmentDocumentReaders）。
// 依赖按需加载：点了这类文件才下载 pdf.js / fflate，平时不占启动。
export const DOC_MAX_CHARS = 120000;
export const DOC_MAX_BYTES = 30 * 1024 * 1024;

const ext = (name) => (String(name || "").toLowerCase().match(/\.([a-z0-9]+)$/) || [])[1] || "";
export function docKind(file) {
  const e = ext(file && file.name);
  const type = String((file && file.type) || "");
  if (e === "pdf" || type === "application/pdf") return "pdf";
  if (e === "docx" || type.includes("wordprocessingml")) return "docx";
  if (e === "xlsx" || type.includes("spreadsheetml")) return "xlsx";
  return "";
}

export function tidyDocText(text) {
  const normalized = String(text || "").replace(/\r/g, "").replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  if (normalized.length <= DOC_MAX_CHARS) return { text: normalized, truncated: false };
  return { text: normalized.slice(0, DOC_MAX_CHARS), truncated: true };
}

const decodeXml = (value) => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");

/** word/document.xml → 段落文字（表格单元格用 Tab 隔开）；只取 <w:t> 里的字，域代码之类不要。 */
export function docxXmlToText(xml) {
  let out = "";
  String(xml || "").replace(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b[^>]*\/>|<\/w:tc>|<\/w:p>/g, (all, text) => {
    if (text !== undefined) out += decodeXml(text);
    else if (all.startsWith("<w:tab")) out += "\t";
    else if (all === "</w:tc>") out += "\t";
    else out += "\n";
    return "";
  });
  return out.replace(/\t\n/g, "\n");
}

/** xlsx：sharedStrings + 每个 sheet → 「## 表名」+ 每行用 Tab 隔开。 */
export function xlsxToText(files) {
  const read = (path) => files[path] ? new TextDecoder().decode(files[path]) : "";
  const shared = [];
  read("xl/sharedStrings.xml").replace(/<si>([\s\S]*?)<\/si>/g, (_, si) => { shared.push(decodeXml((si.match(/<t[^>]*>([^<]*)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join(""))); return ""; });
  const workbook = read("xl/workbook.xml");
  const names = [];
  workbook.replace(/<sheet\b[^>]*name="([^"]*)"/g, (_, name) => { names.push(decodeXml(name)); return ""; });
  const sheets = Object.keys(files).filter((path) => /^xl\/worksheets\/sheet\d+\.xml$/.test(path)).sort((a, b) => Number(a.match(/(\d+)\.xml$/)[1]) - Number(b.match(/(\d+)\.xml$/)[1]));
  return sheets.map((path, index) => {
    const xml = read(path);
    const rows = [];
    xml.replace(/<row\b[^>]*>([\s\S]*?)<\/row>/g, (_, row) => {
      const cells = [];
      row.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (__, attrs, inner = "") => {
        const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || "";
        const v = (inner.match(/<v>([^<]*)<\/v>/) || [])[1];
        const inline = (inner.match(/<t[^>]*>([^<]*)<\/t>/) || [])[1];
        cells.push(type === "s" && v != null ? (shared[Number(v)] || "") : type === "inlineStr" ? decodeXml(inline || "") : decodeXml(v || ""));
        return "";
      });
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.length) rows.push(cells.join("\t"));
      return "";
    });
    return `## ${names[index] || `Sheet${index + 1}`}\n${rows.join("\n")}`;
  }).join("\n\n");
}

async function unzip(file) {
  const { unzipSync } = await import("fflate");
  return unzipSync(new Uint8Array(await file.arrayBuffer()));
}

async function pdfToText(file) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.min.mjs");
  const workerUrl = (await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const pages = [];
  let total = 0;
  for (let index = 1; index <= doc.numPages && total < DOC_MAX_CHARS; index += 1) {
    const page = await doc.getPage(index);
    const content = await page.getTextContent();
    let line = "";
    for (const item of content.items) { line += item.str || ""; if (item.hasEOL) line += "\n"; }
    pages.push(line.trim());
    total += line.length;
  }
  return { text: pages.filter(Boolean).join("\n\n"), pages: doc.numPages };
}

/** 读出文字：{ text, truncated, kind, note }；读不出来抛错（带中文原因）。 */
export async function readDocumentFile(file) {
  const kind = docKind(file);
  if (!kind) throw new Error("不是 PDF / Word / Excel 文件");
  if (file.size > DOC_MAX_BYTES) throw new Error("文件太大了（上限 30MB）");
  let raw = "";
  let note = "";
  if (kind === "pdf") {
    const out = await pdfToText(file);
    raw = out.text;
    if (!raw.trim()) throw new Error("这个 PDF 里没有可复制的文字（可能是扫描图片），可以截图发给他");
    note = `共 ${out.pages} 页`;
  } else {
    const files = await unzip(file);
    if (kind === "docx") {
      const xml = files["word/document.xml"];
      if (!xml) throw new Error("读不出这个 Word 文件（只支持 .docx）");
      raw = docxXmlToText(new TextDecoder().decode(xml));
    } else {
      raw = xlsxToText(files);
    }
  }
  const tidy = tidyDocText(raw);
  if (!tidy.text) throw new Error("文件里没读到文字");
  return { ...tidy, kind, note };
}

if (typeof window !== "undefined") {
  window.gqyDocKind = docKind;
  window.gqyReadDocument = readDocumentFile;
}
