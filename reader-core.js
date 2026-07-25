export function tokenize(text) {
  const source = String(text || "").replace(/\r\n?/g, "\n").trim();
  if (!source) return [];

  const tokens = [];
  const matcher = /\S+/gu;
  let previousEnd = 0;
  let match;

  while ((match = matcher.exec(source)) !== null) {
    const gap = source.slice(previousEnd, match.index);
    tokens.push({
      raw: match[0],
      paragraphBreakBefore: /\n\s*\n/u.test(gap)
    });
    previousEnd = matcher.lastIndex;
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

  const parts = token.match(/^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u);
  const prefix = parts?.[1] || "";
  const core = parts?.[2] || token;
  const suffix = parts?.[3] || "";

  if (!core) {
    return {
      before: token.slice(0, -1),
      focus: token.slice(-1),
      after: ""
    };
  }

  const focusIndex = Math.min(focusIndexForLength(core.length), core.length - 1);
  return {
    before: prefix + core.slice(0, focusIndex),
    focus: core[focusIndex],
    after: core.slice(focusIndex + 1) + suffix
  };
}

export function delayForToken(tokens, index, wordsPerMinute) {
  const wpm = clamp(Number(wordsPerMinute) || 300, 50, 2_000);
  const token = tokens[index]?.raw || "";
  const baseDelay = 60_000 / wpm;
  let multiplier = 1;

  if (token.length >= 12) multiplier += 0.35;
  else if (token.length >= 8) multiplier += 0.15;

  let withoutClosingQuotes = token;
  const closingPunctuation = `"'”’)}]`;
  while (withoutClosingQuotes && closingPunctuation.includes(withoutClosingQuotes.at(-1))) {
    withoutClosingQuotes = withoutClosingQuotes.slice(0, -1);
  }
  if (/[.!?…]$/u.test(withoutClosingQuotes)) multiplier += 1.2;
  else if (/[,;:]$/u.test(withoutClosingQuotes)) multiplier += 0.5;

  if (tokens[index + 1]?.paragraphBreakBefore) multiplier += 1;

  return Math.round(baseDelay * Math.min(multiplier, 3.5));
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

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
