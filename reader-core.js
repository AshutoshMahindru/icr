const MONTHS = new Set([
  "january", "february", "march", "april", "may", "june",
  "july", "august", "september", "october", "november", "december",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"
]);

const NUMBER_SUFFIXES = new Set([
  "hundred", "thousand", "million", "billion", "trillion", "lakh", "lakhs", "crore", "crores",
  "percent", "percentage", "km", "kms", "kilometre", "kilometres", "kilometer", "kilometers",
  "m", "metre", "metres", "meter", "meters", "cm", "mm", "kg", "kgs", "g", "grams",
  "litre", "litres", "liter", "liters", "ml", "mph", "kph", "°c", "°f", "am", "pm"
]);

const NON_TERMINAL_ABBREVIATIONS = new Set([
  "mr.", "mrs.", "ms.", "dr.", "prof.", "sr.", "jr.", "st.", "vs.", "fig.", "no.",
  "approx.", "dept.", "inc.", "ltd.", "co.", "e.g.", "i.e."
]);

const STOP_WORDS = new Set([
  "about", "after", "again", "against", "also", "among", "because", "before", "being", "between",
  "could", "does", "during", "each", "from", "have", "having", "into", "itself", "more", "most",
  "other", "over", "same", "should", "some", "such", "than", "that", "their", "there", "these",
  "they", "this", "those", "through", "under", "very", "what", "when", "where", "which", "while",
  "with", "would", "your", "were", "will", "been", "then", "them", "only", "upon", "much"
]);

export function tokenize(text) {
  const source = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!source) return [];

  const baseTokens = [];
  const matcher = /\S+/gu;
  let previousEnd = 0;
  let match;

  while ((match = matcher.exec(source)) !== null) {
    const gap = source.slice(previousEnd, match.index);
    baseTokens.push({
      raw: match[0],
      paragraphBreakBefore: /\n\s*\n/u.test(gap)
    });
    previousEnd = matcher.lastIndex;
  }

  const tokens = mergeSemanticUnits(baseTokens);

  for (let index = 0; index < tokens.length; index += 1) {
    tokens[index].kind = classifyReadingUnit(tokens[index].raw);
    tokens[index].sentenceEnd = isSentenceEnding(tokens[index].raw);
    tokens[index].wordCount = countWords(tokens[index].raw);
    tokens[index].sourceStart = index;
    tokens[index].sourceEnd = index;
  }

  for (let index = 0; index < tokens.length - 1; index += 1) {
    if (tokens[index + 1].paragraphBreakBefore) tokens[index].sentenceEnd = true;
  }

  for (let index = 0; index < tokens.length; index += 1) {
    tokens[index].sentenceStart = index === 0
      || tokens[index].paragraphBreakBefore
      || Boolean(tokens[index - 1]?.sentenceEnd);
  }

  return tokens;
}

export function buildReadingUnits(tokens, mode = "word", phraseSize = 3) {
  const sourceTokens = Array.isArray(tokens) ? tokens : [];
  if (mode !== "phrase") return sourceTokens.map((token, index) => ({
    ...token,
    sourceStart: Number.isInteger(token.sourceStart) ? token.sourceStart : index,
    sourceEnd: Number.isInteger(token.sourceEnd) ? token.sourceEnd : index,
    wordCount: Number(token.wordCount) || countWords(token.raw)
  }));

  const maximum = clamp(Math.trunc(Number(phraseSize) || 3), 2, 5);
  const units = [];
  let index = 0;

  while (index < sourceTokens.length) {
    const start = index;
    const parts = [];
    let words = 0;

    while (index < sourceTokens.length && parts.length < maximum) {
      const token = sourceTokens[index];
      if (parts.length && token.paragraphBreakBefore) break;

      parts.push(token);
      words += Number(token.wordCount) || countWords(token.raw);
      index += 1;

      if (token.sentenceEnd) break;
    }

    const first = parts[0];
    const last = parts[parts.length - 1];
    units.push({
      raw: parts.map((token) => token.raw).join(" "),
      kind: parts.length === 1 ? first.kind : "phrase",
      paragraphBreakBefore: Boolean(first.paragraphBreakBefore),
      sentenceStart: Boolean(first.sentenceStart),
      sentenceEnd: Boolean(last.sentenceEnd),
      wordCount: words,
      sourceStart: Number.isInteger(first.sourceStart) ? first.sourceStart : start,
      sourceEnd: Number.isInteger(last.sourceEnd) ? last.sourceEnd : index - 1
    });
  }

  return units;
}

export function findUnitForSourceIndex(units, sourceIndex) {
  if (!units.length) return 0;
  const target = Math.max(0, Math.trunc(Number(sourceIndex) || 0));
  const found = units.findIndex((unit) => target >= unit.sourceStart && target <= unit.sourceEnd);
  return found >= 0 ? found : units.length - 1;
}


export function normaliseReaderLayout(value) {
  return ["focus", "context", "document"].includes(value) ? value : "focus";
}

export function getContextBounds(tokens, sourceIndex) {
  const list = Array.isArray(tokens) ? tokens : [];
  if (!list.length) {
    return {
      sourceIndex: 0,
      paragraphStart: 0,
      paragraphEnd: 0,
      sentenceStart: 0,
      sentenceEnd: 0
    };
  }

  const safeIndex = clamp(Math.trunc(Number(sourceIndex) || 0), 0, list.length - 1);
  let paragraphStart = safeIndex;
  let paragraphEnd = safeIndex;
  let sentenceStart = safeIndex;
  let sentenceEnd = safeIndex;

  while (paragraphStart > 0 && !list[paragraphStart].paragraphBreakBefore) paragraphStart -= 1;
  while (paragraphEnd < list.length - 1 && !list[paragraphEnd + 1].paragraphBreakBefore) paragraphEnd += 1;
  while (sentenceStart > paragraphStart && !list[sentenceStart].sentenceStart) sentenceStart -= 1;
  while (sentenceEnd < paragraphEnd && !list[sentenceEnd].sentenceEnd) sentenceEnd += 1;

  return { sourceIndex: safeIndex, paragraphStart, paragraphEnd, sentenceStart, sentenceEnd };
}

export function focusIndexForLength(length) {
  if (length <= 1) return 0;
  if (length <= 5) return 1;
  if (length <= 9) return 2;
  if (length <= 13) return 3;
  return 4;
}

export function splitTokenAtFocus(rawToken) {
  const token = String(rawToken || "");
  if (!token) return { before: "", focus: "", after: "" };

  const alphanumericPositions = [];
  for (let index = 0; index < token.length; index += 1) {
    if (/\p{L}|\p{N}/u.test(token[index])) alphanumericPositions.push(index);
  }

  if (!alphanumericPositions.length) {
    return { before: token.slice(0, -1), focus: token.slice(-1), after: "" };
  }

  const relativeFocus = Math.min(
    focusIndexForLength(alphanumericPositions.length),
    alphanumericPositions.length - 1
  );
  const absoluteFocus = alphanumericPositions[relativeFocus];

  return {
    before: token.slice(0, absoluteFocus),
    focus: token[absoluteFocus],
    after: token.slice(absoluteFocus + 1)
  };
}

export function previousSentenceIndex(units, index) {
  if (!units.length) return 0;
  const safeIndex = clamp(Math.trunc(Number(index) || 0), 0, units.length - 1);
  const currentStart = sentenceStartAtOrBefore(units, safeIndex);

  if (safeIndex > currentStart) return currentStart;
  for (let candidate = currentStart - 1; candidate >= 0; candidate -= 1) {
    if (units[candidate].sentenceStart) return candidate;
  }
  return 0;
}

export function nextSentenceIndex(units, index) {
  if (!units.length) return 0;
  const safeIndex = clamp(Math.trunc(Number(index) || 0), 0, units.length - 1);
  for (let candidate = safeIndex + 1; candidate < units.length; candidate += 1) {
    if (units[candidate].sentenceStart) return candidate;
  }
  return units.length - 1;
}

export function delayForToken(units, index, wordsPerMinute) {
  const wpm = clamp(Number(wordsPerMinute) || 300, 50, 2_000);
  const unit = units[index] || {};
  const token = unit.raw || "";
  const kind = unit.kind || classifyReadingUnit(token);
  const wordCount = Math.max(1, Number(unit.wordCount) || countWords(token));
  const baseDelay = (60_000 / wpm) * wordCount;
  let multiplier = 1;

  const characterCount = Array.from(token).length;
  if (wordCount === 1) {
    if (characterCount >= 18) multiplier += 0.55;
    else if (characterCount >= 12) multiplier += 0.35;
    else if (characterCount >= 8) multiplier += 0.15;
  }

  if (kind === "date") multiplier += 0.75;
  else if (kind === "number") multiplier += 0.45;

  if (unit.sentenceEnd ?? isSentenceEnding(token)) multiplier += 0.65;
  else if (hasTrailingPausePunctuation(token)) multiplier += 0.3;
  if (units[index + 1]?.paragraphBreakBefore) multiplier += 0.65;

  return Math.round(baseDelay * Math.min(multiplier, 3.5));
}

export function estimateRemainingSeconds(units, index, wordsPerMinute) {
  if (!units.length || index >= units.length - 1) return 0;
  const remainingWords = units.slice(index + 1)
    .reduce((total, unit) => total + Math.max(1, Number(unit.wordCount) || countWords(unit.raw)), 0);
  return Math.ceil((remainingWords / clamp(Number(wordsPerMinute) || 300, 50, 2_000)) * 60);
}

export function totalWordCount(units) {
  return (Array.isArray(units) ? units : [])
    .reduce((total, unit) => total + Math.max(1, Number(unit.wordCount) || countWords(unit.raw)), 0);
}

export function completedWordCount(units, index) {
  if (!units.length || index < 0) return 0;
  return units.slice(0, Math.min(index + 1, units.length))
    .reduce((total, unit) => total + Math.max(1, Number(unit.wordCount) || countWords(unit.raw)), 0);
}

export function calculateProgressPercent(index, total) {
  const count = Math.max(0, Number(total) || 0);
  if (!count) return 0;
  return Math.round((clamp((Number(index) || 0) + 1, 0, count) / count) * 100);
}

export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return minutes > 0 ? `${minutes}:${String(remainder).padStart(2, "0")}` : `${remainder}s`;
}

export function createSessionId(text, sourceUrl = "") {
  const normalisedText = String(text || "").replace(/\s+/gu, " ").trim();
  const input = `${String(sourceUrl || "").trim()}\n${normalisedText}`;
  let hash = 0x811c9dc5;

  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return `reading-${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

export function classifyReadingUnit(rawToken) {
  const token = stripOuterPunctuation(String(rawToken || ""))
    .replace(/[!?…]+$/gu, "")
    .replace(/\.$/u, "")
    .toLowerCase();
  if (!token) return "word";

  const monthPattern = Array.from(MONTHS).join("|");
  if (
    new RegExp(`^(?:${monthPattern})\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,)?(?:\\s+\\d{2,4})?$`, "iu").test(token)
    || new RegExp(`^\\d{1,2}(?:st|nd|rd|th)?\\s+(?:${monthPattern})(?:,)?(?:\\s+\\d{2,4})?$`, "iu").test(token)
    || /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/u.test(token)
  ) return "date";

  if (
    /^[+\-]?(?:[$£€¥₹₩₽₺₫₪₦₱])?\d[\d,.]*(?:st|nd|rd|th)?(?:\s+(?:[\p{L}°%]+|per cent))?$/iu.test(token)
    || /^(?:[$£€¥₹₩₽₺₫₪₦₱])\s*\d/u.test(token)
    || /^\d{1,2}:\d{2}(?:\s*[ap]m)?$/iu.test(token)
  ) return "number";

  return "word";
}

export function splitIntoSentences(text) {
  const tokens = tokenize(text);
  const sentences = [];
  let current = [];

  for (const token of tokens) {
    if (token.paragraphBreakBefore && current.length) {
      sentences.push(current.join(" "));
      current = [];
    }
    current.push(token.raw);
    if (token.sentenceEnd) {
      sentences.push(current.join(" "));
      current = [];
    }
  }
  if (current.length) sentences.push(current.join(" "));
  return sentences.map((sentence) => sentence.trim()).filter(Boolean);
}

export function generateComprehensionQuestions(text, maximum = 3) {
  const sentences = splitIntoSentences(text)
    .filter((sentence) => countWords(sentence) >= 7 && countWords(sentence) <= 45);
  const allCandidates = unique(sentences.flatMap(contentWords));
  const questions = [];

  for (const sentence of sentences) {
    if (questions.length >= maximum) break;
    const words = contentWords(sentence);
    const answer = words.sort((a, b) => b.length - a.length)[0];
    if (!answer || questions.some((question) => question.answer.toLowerCase() === answer.toLowerCase())) continue;

    const distractors = allCandidates
      .filter((word) => word.toLowerCase() !== answer.toLowerCase())
      .filter((word) => Math.abs(word.length - answer.length) <= 5)
      .slice(0, 3);
    if (distractors.length < 2) continue;

    const prompt = replaceFirstWord(sentence, answer, "____");
    const options = deterministicShuffle([answer, ...distractors].slice(0, 4), sentence.length + answer.length);
    questions.push({
      id: `q${questions.length + 1}`,
      prompt,
      answer,
      options
    });
  }

  return questions;
}

export function scoreComprehensionAnswers(questions, answers) {
  const list = Array.isArray(questions) ? questions : [];
  const selected = answers && typeof answers === "object" ? answers : {};
  const correct = list.reduce((total, question) =>
    total + (String(selected[question.id] || "").toLowerCase() === String(question.answer || "").toLowerCase() ? 1 : 0), 0);
  return { correct, total: list.length, percent: list.length ? Math.round((correct / list.length) * 100) : 0 };
}

function contentWords(sentence) {
  return Array.from(String(sentence || "").matchAll(/[\p{L}][\p{L}'’-]{3,}/gu))
    .map((match) => match[0].replace(/[’'-]+$/u, ""))
    .filter((word) => !STOP_WORDS.has(word.toLowerCase()))
    .filter((word) => !MONTHS.has(word.toLowerCase()));
}

function replaceFirstWord(sentence, word, replacement) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return sentence.replace(new RegExp(`\\b${escaped}\\b`, "u"), replacement);
}

function deterministicShuffle(values, seed) {
  const result = [...values];
  let state = (Number(seed) || 1) >>> 0;
  for (let index = result.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swapIndex = state % (index + 1);
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function mergeSemanticUnits(baseTokens) {
  const merged = [];
  for (let index = 0; index < baseTokens.length; index += 1) {
    const current = baseTokens[index];
    const next = baseTokens[index + 1];
    const afterNext = baseTokens[index + 2];
    const currentClean = cleanForMatching(current.raw);
    const nextClean = cleanForMatching(next?.raw || "");
    const afterClean = cleanForMatching(afterNext?.raw || "");

    if (isCurrencySymbol(currentClean) && isNumericLike(nextClean)) {
      let raw = `${current.raw}${next.raw}`;
      let consumed = 1;
      const suffix = cleanForMatching(baseTokens[index + 2]?.raw || "");
      if (isNumberSuffix(suffix)) { raw += ` ${baseTokens[index + 2].raw}`; consumed += 1; }
      merged.push({ raw, paragraphBreakBefore: current.paragraphBreakBefore });
      index += consumed;
      continue;
    }

    if (isMonth(currentClean) && isDayLike(nextClean)) {
      let raw = `${current.raw} ${next.raw}`;
      let consumed = 1;
      if (isYearLike(afterClean)) { raw += ` ${afterNext.raw}`; consumed += 1; }
      merged.push({ raw, paragraphBreakBefore: current.paragraphBreakBefore });
      index += consumed;
      continue;
    }

    if (isDayLike(currentClean) && isMonth(nextClean)) {
      let raw = `${current.raw} ${next.raw}`;
      let consumed = 1;
      if (isYearLike(afterClean)) { raw += ` ${afterNext.raw}`; consumed += 1; }
      merged.push({ raw, paragraphBreakBefore: current.paragraphBreakBefore });
      index += consumed;
      continue;
    }

    if (isTimeLike(currentClean) && (nextClean === "am" || nextClean === "pm")) {
      merged.push({ raw: `${current.raw} ${next.raw}`, paragraphBreakBefore: current.paragraphBreakBefore });
      index += 1;
      continue;
    }

    if (isNumericLike(currentClean) && nextClean === "per" && afterClean === "cent") {
      merged.push({ raw: `${current.raw} ${next.raw} ${afterNext.raw}`, paragraphBreakBefore: current.paragraphBreakBefore });
      index += 2;
      continue;
    }

    if (isNumericLike(currentClean) && (isNumberSuffix(nextClean) || nextClean === "%")) {
      merged.push({
        raw: nextClean === "%" ? `${current.raw}${next.raw}` : `${current.raw} ${next.raw}`,
        paragraphBreakBefore: current.paragraphBreakBefore
      });
      index += 1;
      continue;
    }

    merged.push({ ...current });
  }
  return merged;
}

function sentenceStartAtOrBefore(tokens, index) {
  for (let candidate = index; candidate >= 0; candidate -= 1) {
    if (tokens[candidate].sentenceStart) return candidate;
  }
  return 0;
}

function isSentenceEnding(rawToken) {
  const token = String(rawToken || "").trim();
  if (!token) return false;
  const withoutClosers = token.replace(/["'”’)}\]]+$/gu, "");
  const lower = withoutClosers.toLowerCase();
  if (NON_TERMINAL_ABBREVIATIONS.has(lower)) return false;
  if (/^(?:\p{L}\.){2,}$/u.test(withoutClosers)) return false;
  if (/^\p{Lu}\.$/u.test(withoutClosers)) return false;
  return /(?:[!?…]|\.{1,3})$/u.test(withoutClosers);
}

function hasTrailingPausePunctuation(rawToken) {
  const withoutClosers = String(rawToken || "").replace(/["'”’)}\]]+$/gu, "");
  return /[,;:]$/u.test(withoutClosers);
}

function countWords(value) {
  return Math.max(1, (String(value || "").match(/[\p{L}\p{N}]+(?:[.'’:-][\p{L}\p{N}]+)*/gu) || []).length);
}

function cleanForMatching(value) {
  return stripOuterPunctuation(String(value || "")).replace(/[,.]+$/gu, "").toLowerCase();
}

function stripOuterPunctuation(value) {
  return value
    .replace(/^[^\p{L}\p{N}$£€¥₹₩₽₺₫₪₦₱%°+\-]+/gu, "")
    .replace(/[^\p{L}\p{N}$£€¥₹₩₽₺₫₪₦₱%°./:+\-]+$/gu, "");
}

function isMonth(value) { return MONTHS.has(String(value || "").replace(/\.$/u, "")); }
function isDayLike(value) { return /^\d{1,2}(?:st|nd|rd|th)?$/iu.test(String(value || "").replace(/,$/u, "")); }
function isYearLike(value) { return /^\d{2,4}$/u.test(String(value || "").replace(/[,.]$/gu, "")); }
function isNumericLike(value) { return /^[+\-]?(?:[$£€¥₹₩₽₺₫₪₦₱])?\d[\d,.]*(?:st|nd|rd|th)?$/iu.test(String(value || "")); }
function isTimeLike(value) { return /^\d{1,2}:\d{2}$/u.test(String(value || "")); }
function isCurrencySymbol(value) { return /^[$£€¥₹₩₽₺₫₪₦₱]$/u.test(String(value || "")); }
function isNumberSuffix(value) { return NUMBER_SUFFIXES.has(String(value || "").replace(/[,.]$/gu, "")); }
function unique(values) { return [...new Set(values)]; }
function clamp(value, minimum, maximum) { return Math.min(maximum, Math.max(minimum, value)); }
