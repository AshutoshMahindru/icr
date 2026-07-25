import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { extractTextFromPdf } from "../pdf-extractor.js";

function simplePdf(text) {
  const escaped = text.replace(/([\\()])/g, "\\$1");
  const content = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const source = `%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length ${content.length} >>\nstream\n${content}\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n%%EOF`;
  return new TextEncoder().encode(source);
}

test("extractTextFromPdf reads embedded text from a basic PDF", async () => {
  const result = await extractTextFromPdf(simplePdf("Hello PDF world."));
  assert.match(result.text, /Hello PDF world\./);
  assert.equal(result.pages, 1);
});

test("extractTextFromPdf rejects non-PDF content", async () => {
  await assert.rejects(() => extractTextFromPdf(new TextEncoder().encode("not a pdf")), /does not appear to be a PDF/);
});


function compressedPdf(text) {
  const escaped = text.replace(/([\\()])/g, "\\$1");
  const compressed = deflateSync(Buffer.from(`BT /F1 12 Tf (${escaped}) Tj ET`, "latin1"));
  const before = Buffer.from(`%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n4 0 obj\n<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`, "latin1");
  const after = Buffer.from(`\nendstream\nendobj\n5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n%%EOF`, "latin1");
  return new Uint8Array(Buffer.concat([before, compressed, after]));
}

test("extractTextFromPdf decodes Flate-compressed text streams", async () => {
  const result = await extractTextFromPdf(compressedPdf("Compressed PDF text."));
  assert.match(result.text, /Compressed PDF text\./);
});
