const TEXT_DECODER = new TextDecoder("windows-1252");
const MAX_PDF_BYTES = 50 * 1024 * 1024;

export async function extractTextFromPdf(input, onProgress = () => {}) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || 0);
  if (bytes.length < 8 || bytesToLatin1(bytes.subarray(0, 8)).indexOf("%PDF-") !== 0) {
    throw new Error("This file does not appear to be a PDF.");
  }
  if (bytes.length > MAX_PDF_BYTES) {
    throw new Error("The PDF is larger than the 50 MB import limit.");
  }

  const source = bytesToLatin1(bytes);
  if (/\/Encrypt\b/u.test(source.slice(Math.max(0, source.length - 100_000)))) {
    throw new Error("Password-protected PDFs are not supported.");
  }

  const objects = parseObjects(source, bytes);
  const decodedStreams = new Map();
  const warnings = [];

  for (const object of objects.values()) {
    if (!object.streamBytes) continue;
    try {
      decodedStreams.set(object.id, await decodePdfStream(object.streamBytes, object.dictionary));
    } catch (error) {
      warnings.push(`Object ${object.id}: ${error.message}`);
    }
  }

  const cmapByFontObject = buildFontCMaps(objects, decodedStreams);
  const pages = findPageObjects(objects);
  const pageTexts = [];

  if (pages.length) {
    for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
      const page = pages[pageIndex];
      const fonts = resolvePageFonts(page, objects, cmapByFontObject);
      const contentRefs = parseObjectReferences(valueForKey(page.body, "Contents"));
      const pieces = [];
      for (const reference of contentRefs) {
        const stream = decodedStreams.get(reference);
        if (stream) pieces.push(extractTextOperators(stream, fonts));
      }
      const pageText = normaliseExtractedText(pieces.join("\n"));
      if (pageText) pageTexts.push(pageText);
      onProgress({ page: pageIndex + 1, totalPages: pages.length });
    }
  }

  if (!pageTexts.length) {
    const globalFonts = resolveAllFonts(objects, cmapByFontObject);
    const candidates = [...decodedStreams.values()].filter((stream) => /\bBT\b/u.test(stream));
    for (let index = 0; index < candidates.length; index += 1) {
      const text = normaliseExtractedText(extractTextOperators(candidates[index], globalFonts));
      if (text) pageTexts.push(text);
      onProgress({ page: index + 1, totalPages: candidates.length });
    }
  }

  const text = pageTexts.join("\n\n").trim();
  if (!text) {
    throw new Error("No embedded text was found. Scanned PDFs require OCR, which this version does not include.");
  }

  return {
    text,
    pages: pageTexts.length,
    warnings
  };
}

function parseObjects(source, bytes) {
  const objects = new Map();
  const matcher = /(\d+)\s+(\d+)\s+obj\b/gu;
  const matches = [...source.matchAll(matcher)];

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const id = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const nextStart = matches[index + 1]?.index ?? source.length;
    let objectEnd = source.lastIndexOf("endobj", nextStart);
    if (objectEnd < bodyStart) objectEnd = nextStart;
    const body = source.slice(bodyStart, objectEnd);
    const streamMarker = /stream(?:\r\n|\r|\n)/u.exec(body);
    let dictionary = body;
    let streamBytes = null;

    if (streamMarker) {
      dictionary = body.slice(0, streamMarker.index);
      const absoluteStreamStart = bodyStart + streamMarker.index + streamMarker[0].length;
      const endStreamRelative = body.lastIndexOf("endstream");
      if (endStreamRelative >= 0) {
        let absoluteStreamEnd = bodyStart + endStreamRelative;
        while (absoluteStreamEnd > absoluteStreamStart && (bytes[absoluteStreamEnd - 1] === 10 || bytes[absoluteStreamEnd - 1] === 13)) {
          absoluteStreamEnd -= 1;
        }
        streamBytes = bytes.slice(absoluteStreamStart, absoluteStreamEnd);
      }
    }

    objects.set(id, { id, body, dictionary, streamBytes });
  }
  return objects;
}

async function decodePdfStream(bytes, dictionary) {
  const filters = parseFilters(dictionary);
  let result = bytes;

  for (const filter of filters) {
    if (filter === "FlateDecode" || filter === "Fl") {
      result = await inflateBytes(result);
    } else if (filter === "ASCIIHexDecode" || filter === "AHx") {
      result = decodeAsciiHex(result);
    } else if (filter === "ASCII85Decode" || filter === "A85") {
      result = decodeAscii85(result);
    } else if (filter === "Crypt") {
      throw new Error("Encrypted stream is unsupported");
    } else {
      throw new Error(`Unsupported PDF filter: ${filter}`);
    }
  }

  return bytesToLatin1(result);
}

function parseFilters(dictionary) {
  const value = valueForKey(dictionary, "Filter");
  if (!value) return [];
  return [...value.matchAll(/\/([A-Za-z0-9]+)/gu)].map((match) => match[1]);
}

async function inflateBytes(bytes) {
  if (typeof DecompressionStream !== "function") {
    throw new Error("Deflate decompression is unavailable in this browser");
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function decodeAsciiHex(bytes) {
  const text = bytesToLatin1(bytes).replace(/\s+/gu, "").replace(/>.*$/su, "");
  const padded = text.length % 2 ? `${text}0` : text;
  const output = new Uint8Array(padded.length / 2);
  for (let index = 0; index < padded.length; index += 2) output[index / 2] = Number.parseInt(padded.slice(index, index + 2), 16);
  return output;
}

function decodeAscii85(bytes) {
  const source = bytesToLatin1(bytes).replace(/\s+/gu, "").replace(/^<~/u, "").replace(/~>$/u, "");
  const output = [];
  let group = [];

  for (const character of source) {
    if (character === "z" && group.length === 0) {
      output.push(0, 0, 0, 0);
      continue;
    }
    const code = character.charCodeAt(0) - 33;
    if (code < 0 || code > 84) continue;
    group.push(code);
    if (group.length === 5) {
      appendAscii85Group(output, group, 4);
      group = [];
    }
  }

  if (group.length) {
    const originalLength = group.length;
    while (group.length < 5) group.push(84);
    appendAscii85Group(output, group, originalLength - 1);
  }
  return new Uint8Array(output);
}

function appendAscii85Group(output, group, byteCount) {
  let value = 0;
  for (const digit of group) value = value * 85 + digit;
  const bytes = [(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255];
  output.push(...bytes.slice(0, byteCount));
}

function buildFontCMaps(objects, decodedStreams) {
  const maps = new Map();
  for (const object of objects.values()) {
    if (!/\/Type\s*\/Font\b/u.test(object.body) && !/\/Subtype\s*\/Type0\b/u.test(object.body)) continue;
    const reference = firstReference(valueForKey(object.body, "ToUnicode"));
    if (!reference) continue;
    const stream = decodedStreams.get(reference);
    if (stream) maps.set(object.id, parseToUnicodeCMap(stream));
  }
  return maps;
}

function parseToUnicodeCMap(source) {
  const map = new Map();
  const codeLengths = new Set();

  for (const section of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/gu)) {
    for (const pair of section[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/gu)) {
      map.set(pair[1].toUpperCase(), unicodeFromHex(pair[2]));
      codeLengths.add(pair[1].length);
    }
  }

  for (const section of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/gu)) {
    const body = section[1];
    for (const range of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/gu)) {
      const start = Number.parseInt(range[1], 16);
      const end = Number.parseInt(range[2], 16);
      const target = Number.parseInt(range[3], 16);
      codeLengths.add(range[1].length);
      for (let value = start; value <= end && value - start < 2_000; value += 1) {
        const key = value.toString(16).toUpperCase().padStart(range[1].length, "0");
        map.set(key, unicodeFromCodePoint(target + value - start));
      }
    }

    for (const range of body.matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([\s\S]*?)\]/gu)) {
      const start = Number.parseInt(range[1], 16);
      const values = [...range[3].matchAll(/<([0-9A-Fa-f]+)>/gu)].map((match) => unicodeFromHex(match[1]));
      codeLengths.add(range[1].length);
      values.forEach((value, offset) => {
        const key = (start + offset).toString(16).toUpperCase().padStart(range[1].length, "0");
        map.set(key, value);
      });
    }
  }

  return { map, codeLengths: [...codeLengths].sort((a, b) => b - a) };
}

function unicodeFromHex(hex) {
  const bytes = hexToBytes(hex);
  if (bytes.length >= 2 && bytes.length % 2 === 0) {
    let result = "";
    for (let index = 0; index < bytes.length; index += 2) result += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    return result;
  }
  return TEXT_DECODER.decode(bytes);
}

function unicodeFromCodePoint(value) {
  try { return String.fromCodePoint(value); } catch { return ""; }
}

function findPageObjects(objects) {
  return [...objects.values()].filter((object) => /\/Type\s*\/Page(?!s)\b/u.test(object.body));
}

function resolvePageFonts(page, objects, cmapByFontObject) {
  const resourcesValue = valueForKey(page.body, "Resources");
  const reference = firstReference(resourcesValue);
  const resourcesBody = reference ? objects.get(reference)?.body || "" : resourcesValue;
  return parseFontResources(resourcesBody, cmapByFontObject);
}

function resolveAllFonts(objects, cmapByFontObject) {
  const fonts = new Map();
  for (const object of objects.values()) {
    for (const [name, map] of parseFontResources(object.body, cmapByFontObject)) {
      if (!fonts.has(name)) fonts.set(name, map);
    }
  }
  return fonts;
}

function parseFontResources(source, cmapByFontObject) {
  const fonts = new Map();
  if (!source) return fonts;
  const fontDictionary = /\/Font\s*<<([\s\S]*?)>>/u.exec(source)?.[1] || source;
  for (const match of fontDictionary.matchAll(/\/([A-Za-z0-9_.+-]+)\s+(\d+)\s+\d+\s+R/gu)) {
    fonts.set(match[1], cmapByFontObject.get(Number(match[2])) || null);
  }
  return fonts;
}

function extractTextOperators(source, fonts) {
  const tokens = parseContentTokens(source);
  const stack = [];
  const output = [];
  let currentFont = null;

  for (const token of tokens) {
    if (token.type !== "operator") {
      stack.push(token);
      continue;
    }

    const operator = token.value;
    if (operator === "Tf") {
      const fontToken = stack.at(-2);
      if (fontToken?.type === "name") currentFont = fonts.get(fontToken.value) || null;
    } else if (operator === "Tj" || operator === "'" || operator === "\"") {
      const stringToken = [...stack].reverse().find((item) => item.type === "string");
      if (operator === "'" || operator === "\"") output.push("\n");
      if (stringToken) output.push(decodePdfText(stringToken.bytes, currentFont));
      output.push(" ");
    } else if (operator === "TJ") {
      const array = [...stack].reverse().find((item) => item.type === "array");
      if (array) {
        for (const item of array.items) {
          if (item.type === "string") output.push(decodePdfText(item.bytes, currentFont));
          else if (item.type === "number" && item.value < -180) output.push(" ");
        }
        output.push(" ");
      }
    } else if (["Td", "TD", "T*", "ET"].includes(operator)) {
      output.push("\n");
    }
    stack.length = 0;
  }

  return output.join("");
}

function parseContentTokens(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const character = source[index];
    if (/\s/u.test(character)) { index += 1; continue; }
    if (character === "%") { while (index < source.length && source[index] !== "\n") index += 1; continue; }
    if (character === "(") {
      const parsed = parseLiteralString(source, index);
      tokens.push({ type: "string", bytes: parsed.bytes });
      index = parsed.nextIndex;
      continue;
    }
    if (character === "<" && source[index + 1] !== "<") {
      const end = source.indexOf(">", index + 1);
      if (end < 0) break;
      tokens.push({ type: "string", bytes: hexToBytes(source.slice(index + 1, end).replace(/\s+/gu, "")) });
      index = end + 1;
      continue;
    }
    if (character === "[") {
      const parsed = parseArray(source, index + 1);
      tokens.push({ type: "array", items: parsed.items });
      index = parsed.nextIndex;
      continue;
    }
    if (character === "/") {
      const match = /^\/([^\s\[\]()<>/%]+)/u.exec(source.slice(index));
      if (match) { tokens.push({ type: "name", value: match[1] }); index += match[0].length; continue; }
    }
    const match = /^[^\s\[\]()<>/%]+/u.exec(source.slice(index));
    if (!match) { index += 1; continue; }
    const value = match[0];
    if (/^[+\-]?(?:\d+\.?\d*|\.\d+)$/u.test(value)) tokens.push({ type: "number", value: Number(value) });
    else tokens.push({ type: "operator", value });
    index += value.length;
  }
  return tokens;
}

function parseArray(source, startIndex) {
  const items = [];
  let index = startIndex;
  while (index < source.length) {
    if (/\s/u.test(source[index])) { index += 1; continue; }
    if (source[index] === "]") return { items, nextIndex: index + 1 };
    if (source[index] === "(") {
      const parsed = parseLiteralString(source, index);
      items.push({ type: "string", bytes: parsed.bytes });
      index = parsed.nextIndex;
      continue;
    }
    if (source[index] === "<" && source[index + 1] !== "<") {
      const end = source.indexOf(">", index + 1);
      if (end < 0) break;
      items.push({ type: "string", bytes: hexToBytes(source.slice(index + 1, end).replace(/\s+/gu, "")) });
      index = end + 1;
      continue;
    }
    const match = /^[^\s\[\]()<>]+/u.exec(source.slice(index));
    if (!match) { index += 1; continue; }
    const value = match[0];
    if (/^[+\-]?(?:\d+\.?\d*|\.\d+)$/u.test(value)) items.push({ type: "number", value: Number(value) });
    index += value.length;
  }
  return { items, nextIndex: index };
}

function parseLiteralString(source, startIndex) {
  const bytes = [];
  let depth = 1;
  let index = startIndex + 1;
  while (index < source.length && depth > 0) {
    const character = source[index];
    if (character === "\\") {
      const next = source[index + 1];
      const escapes = { n: 10, r: 13, t: 9, b: 8, f: 12, "(": 40, ")": 41, "\\": 92 };
      if (next in escapes) { bytes.push(escapes[next]); index += 2; continue; }
      if (/[0-7]/u.test(next || "")) {
        const octal = source.slice(index + 1).match(/^[0-7]{1,3}/u)?.[0] || "";
        bytes.push(Number.parseInt(octal, 8));
        index += 1 + octal.length;
        continue;
      }
      if (next === "\r" || next === "\n") {
        index += next === "\r" && source[index + 2] === "\n" ? 3 : 2;
        continue;
      }
      index += 1;
      continue;
    }
    if (character === "(") { depth += 1; bytes.push(40); index += 1; continue; }
    if (character === ")") {
      depth -= 1;
      if (depth > 0) bytes.push(41);
      index += 1;
      continue;
    }
    bytes.push(character.charCodeAt(0) & 255);
    index += 1;
  }
  return { bytes: new Uint8Array(bytes), nextIndex: index };
}

function decodePdfText(bytes, cmap) {
  if (!bytes?.length) return "";
  if (cmap?.map?.size) {
    const hex = bytesToHex(bytes);
    let output = "";
    let index = 0;
    while (index < hex.length) {
      let matched = false;
      for (const length of cmap.codeLengths) {
        const key = hex.slice(index, index + length);
        if (cmap.map.has(key)) {
          output += cmap.map.get(key);
          index += length;
          matched = true;
          break;
        }
      }
      if (!matched) {
        output += TEXT_DECODER.decode(hexToBytes(hex.slice(index, index + 2)));
        index += 2;
      }
    }
    return output;
  }

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let output = "";
    for (let index = 2; index + 1 < bytes.length; index += 2) output += String.fromCharCode((bytes[index] << 8) | bytes[index + 1]);
    return output;
  }
  return TEXT_DECODER.decode(bytes);
}

function valueForKey(source, key) {
  const marker = new RegExp(`/${key}\\b`, "u").exec(source || "");
  if (!marker) return "";
  let index = marker.index + marker[0].length;
  while (/\s/u.test(source[index] || "")) index += 1;
  if (source.slice(index, index + 2) === "<<") return readBalanced(source, index, "<<", ">>");
  if (source[index] === "[") return readBalanced(source, index, "[", "]");
  return source.slice(index).match(/^(?:\d+\s+\d+\s+R|\/[A-Za-z0-9]+|[^\s<>\[\]]+)/u)?.[0] || "";
}

function readBalanced(source, start, open, close) {
  let depth = 0;
  let index = start;
  while (index < source.length) {
    if (source.slice(index, index + open.length) === open) { depth += 1; index += open.length; continue; }
    if (source.slice(index, index + close.length) === close) {
      depth -= 1;
      index += close.length;
      if (depth === 0) return source.slice(start, index);
      continue;
    }
    index += 1;
  }
  return source.slice(start);
}

function parseObjectReferences(value) {
  return [...String(value || "").matchAll(/(\d+)\s+\d+\s+R/gu)].map((match) => Number(match[1]));
}

function firstReference(value) { return parseObjectReferences(value)[0] || 0; }

function normaliseExtractedText(value) {
  return String(value || "")
    .replace(/[ \t]+/gu, " ")
    .replace(/ *\n */gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .replace(/([^\n-])-\n(?=\p{Ll})/gu, "$1")
    .replace(/\n(?=\p{Ll})/gu, " ")
    .trim();
}

function hexToBytes(hex) {
  const clean = String(hex || "").replace(/\s+/gu, "");
  const padded = clean.length % 2 ? `${clean}0` : clean;
  const output = new Uint8Array(padded.length / 2);
  for (let index = 0; index < padded.length; index += 2) output[index / 2] = Number.parseInt(padded.slice(index, index + 2), 16) || 0;
  return output;
}

function bytesToHex(bytes) { return [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("").toUpperCase(); }

function bytesToLatin1(bytes) {
  const chunks = [];
  const size = 32_768;
  for (let index = 0; index < bytes.length; index += size) chunks.push(String.fromCharCode(...bytes.subarray(index, index + size)));
  return chunks.join("");
}
