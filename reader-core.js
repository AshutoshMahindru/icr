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
    return {
      before: token.slice(0, -1),
      focus: token.slice(-1),
      after: ""
    };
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

export function previousSentenceIndex(tokens, index) {
  if (!tokens.length) return 0;
  const safeIndex = clamp(Math.trunc(Number(index) || 0), 0, tokens.length - 1);
  const currentStart = sentenceStartAtOrBefore(tokens, safeIndex);

  if (safeIndex > currentStart) return currentStart;

  for (let candidate = currentStart - 1; candidate >= 0; candidate -= 1) {
    if (tokens[candidate].sentenceStart) return candidate;
  }

  return 0;
}

export function nextSentenceIndex(tokens, index) {
  if (!tokens.length) return 0;
  const safeIndex = clamp(Math.trunc(Number(index) || 0), 0, tokens.length - 1);

  for (let candidate = safeIndex + 1; candidate < tokens.length; candidate += 1) {
    if (tokens[candidate].sentenceStart) return candidate;
  }

  return tokens.length - 1;
}

export function delayForToken(tokens, index, wordsPerMinute) {
  const wpm = clamp(Number(wordsPerMinute) || 300, 50, 2_000);
  const token = tokens[index]?.raw || "";
  const kind = tokens[index]?.kind || classifyReadingUnit(token);
  const baseDelay = 60_000 / wpm;
  let multiplier = 1;

  const characterCount = Array.from(token).length;
  if (characterCount >= 18) multiplier += 0.55;
  else if (characterCount >= 12) multiplier += 0.35;
  else if (characterCount >= 8) multiplier += 0.15;

  if (kind === "date") multiplier += 0.75;
  else if (kind === "number") multiplier += 0.45;

  if (tokens[index]?.sentenceEnd ?? isSentenceEnding(token)) multiplier += 1.2;
  else if (hasTrailingPausePunctuation(token)) multiplier += 0.5;

  if (tokens[index + 1]?.paragraphBreakBefore) multiplier += 1;

  return Math.round(baseDelay * Math.min(multiplier, 4.25));
}

export function estimateRemainingSeconds(tokens, index, wordsPerMinute) {
  if (!tokens.length || index >= tokens.length - 1) return 0;
  const remaining = tokens.length - index - 1;
  return Math.ceil((remaining / clamp(Number(wordsPerMinute) || 300, 50, 2_000)) * 60);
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
  ) {
    return "date";
  }

  if (
    /^[+\-]?(?:[$£€¥₹₩₽₺₫₪₦₱])?\d[\d,.]*(?:st|nd|rd|th)?(?:\s+(?:[\p{L}°%]+|per cent))?$/iu.test(token)
    || /^(?:[$£€¥₹₩₽₺₫₪₦₱])\s*\d/u.test(token)
    || /^\d{1,2}:\d{2}(?:\s*[ap]m)?$/iu.test(token)
  ) {
    return "number";
  }

  return "word";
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
      if (isNumberSuffix(suffix)) {
        raw += ` ${baseTokens[index + 2].raw}`;
        consumed += 1;
      }
      merged.push({ raw, paragraphBreakBefore: current.paragraphBreakBefore });
      index += consumed;
      continue;
    }

    if (isMonth(currentClean) && isDayLike(nextClean)) {
      let raw = `${current.raw} ${next.raw}`;
      let consumed = 1;
      if (isYearLike(afterClean)) {
        raw += ` ${afterNext.raw}`;
        consumed += 1;
      }
      merged.push({ raw, paragraphBreakBefore: current.paragraphBreakBefore });
      index += consumed;
      continue;
    }

    if (isDayLike(currentClean) && isMonth(nextClean)) {
      let raw = `${current.raw} ${next.raw}`;
      let consumed = 1;
      if (isYearLike(afterClean)) {
        raw += ` ${afterNext.raw}`;
        consumed += 1;
      }
      merged.push({ raw, paragraphBreakBefore: current.paragraphBreakBefore });
      index += consumed;
      continue;
    }

    if (isTimeLike(currentClean) && (nextClean === "am" || nextClean === "pm")) {
      merged.push({
        raw: `${current.raw} ${next.raw}`,
        paragraphBreakBefore: current.paragraphBreakBefore
      });
      index += 1;
      continue;
    }

    if (isNumericLike(currentClean) && nextClean === "per" && afterClean === "cent") {
      merged.push({
        raw: `${current.raw} ${next.raw} ${afterNext.raw}`,
        paragraphBreakBefore: current.paragraphBreakBefore
      });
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

function cleanForMatching(value) {
  return stripOuterPunctuation(String(value || ""))
    .replace(/[,.]+$/gu, "")
    .toLowerCase();
}

function stripOuterPunctuation(value) {
  return value
    .replace(/^[^\p{L}\p{N}$£€¥₹₩₽₺₫₪₦₱%°+\-]+/gu, "")
    .replace(/[^\p{L}\p{N}$£€¥₹₩₽₺₫₪₦₱%°./:+\-]+$/gu, "");
}

function isMonth(value) {
  return MONTHS.has(String(value || "").replace(/\.$/u, ""));
}

function isDayLike(value) {
  return /^\d{1,2}(?:st|nd|rd|th)?$/iu.test(String(value || "").replace(/,$/u, ""));
}

function isYearLike(value) {
  return /^\d{2,4}$/u.test(String(value || "").replace(/[,.]$/gu, ""));
}

function isNumericLike(value) {
  return /^[+\-]?(?:[$£€¥₹₩₽₺₫₪₦₱])?\d[\d,.]*(?:st|nd|rd|th)?$/iu.test(String(value || ""));
}

function isTimeLike(value) {
  return /^\d{1,2}:\d{2}$/u.test(String(value || ""));
}

function isCurrencySymbol(value) {
  return /^[$£€¥₹₩₽₺₫₪₦₱]$/u.test(String(value || ""));
}

function isNumberSuffix(value) {
  return NUMBER_SUFFIXES.has(String(value || "").replace(/[,.]$/gu, ""));
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
