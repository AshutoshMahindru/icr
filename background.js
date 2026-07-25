import { getExtractionRule } from "./extraction-rules.js";

const MENU_SELECTION_ID = "icr-selection";
const MENU_ARTICLE_ID = "icr-article";
const MAX_TEXT_LENGTH = 250_000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_SELECTION_ID,
      title: "ICR: Read selection",
      contexts: ["selection"]
    });

    chrome.contextMenus.create({
      id: MENU_ARTICLE_ID,
      title: "ICR: Read main article",
      contexts: ["page"]
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_SELECTION_ID) {
    await openReader({
      text: info.selectionText || "",
      sourceTitle: tab?.title || "Selected text",
      sourceUrl: tab?.url || "",
      extractionMethod: "selection"
    });
    return;
  }

  if (info.menuItemId === MENU_ARTICLE_ID) {
    await readCurrentPage(tab, { ignoreSelection: true });
  }
});

chrome.action.onClicked.addListener(async (tab) => {
  await readCurrentPage(tab, { ignoreSelection: false });
});

async function readCurrentPage(tab, { ignoreSelection }) {
  try {
    if (!tab?.id) throw new Error("No active tab is available.");

    if (isPdfLikeUrl(tab.url || "")) {
      await openReader({
        text: "",
        sourceTitle: tab.title || "PDF document",
        sourceUrl: tab.url || "",
        extractionMethod: "pdf",
        message: "Use Open PDF to import the complete document, or select PDF text and use the ICR context menu."
      });
      return;
    }

    const hostname = safeHostname(tab.url || "");
    const siteRule = getExtractionRule(hostname);
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractReadingContent,
      args: [Boolean(ignoreSelection), siteRule]
    });

    const extracted = results?.[0]?.result || {};
    const text = String(extracted.text || "").trim();

    await openReader({
      text,
      sourceTitle: extracted.title || tab.title || "Main article",
      sourceUrl: tab.url || "",
      extractionMethod: extracted.method || "article",
      message: text
        ? extracted.ruleName
          ? `Extracted using the ${extracted.ruleName} website rule.`
          : extracted.method === "article"
            ? "The main article was extracted automatically."
            : ""
        : "No readable article was found on this page. Paste text below or resume your last reading."
    });
  } catch (error) {
    console.error("Could not extract readable content:", error);
    await openReader({
      text: "",
      sourceTitle: tab?.title || "ICR",
      sourceUrl: tab?.url || "",
      extractionMethod: "unavailable",
      message: "This browser page does not allow article extraction. Paste text below or resume your last reading."
    });
  }
}

async function openReader({
  text,
  sourceTitle,
  sourceUrl,
  extractionMethod = "unknown",
  message = ""
}) {
  const cleanedText = String(text || "").trim();
  const wasTrimmed = cleanedText.length > MAX_TEXT_LENGTH;
  const readerId = crypto.randomUUID();
  const storageKey = `reader:${readerId}`;

  await chrome.storage.local.set({
    [storageKey]: {
      text: cleanedText.slice(0, MAX_TEXT_LENGTH),
      sourceTitle,
      sourceUrl,
      extractionMethod,
      message: wasTrimmed
        ? `The text was trimmed to ${MAX_TEXT_LENGTH.toLocaleString()} characters.`
        : message,
      createdAt: Date.now()
    }
  });

  const readerUrl = new URL(chrome.runtime.getURL("reader.html"));
  readerUrl.searchParams.set("id", readerId);

  await chrome.windows.create({
    url: readerUrl.toString(),
    type: "popup",
    width: 980,
    height: 680,
    focused: true
  });
}

function extractReadingContent(ignoreSelection, siteRule) {
  const normalise = (value) => String(value || "")
    .replace(/\u00a0/gu, " ")
    .replace(/[ \t]+/gu, " ")
    .replace(/\n[ \t]+/gu, "\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();

  const selectedText = normalise(window.getSelection?.().toString());
  if (!ignoreSelection && selectedText) {
    return {
      text: selectedText,
      title: document.title || "Selected text",
      method: "selection"
    };
  }

  const excludedSelector = [
    "script", "style", "noscript", "template", "svg", "canvas", "iframe",
    "nav", "aside", "footer", "form", "button", "input", "select", "textarea",
    "[hidden]", "[aria-hidden='true']", "[role='navigation']", "[role='complementary']",
    ".advertisement", ".advert", ".ads", ".social-share", ".share-buttons",
    ".comments", ".comment", ".newsletter", ".related", ".recommendations"
  ].join(",");

  const siteCandidates = Array.isArray(siteRule?.contentSelectors)
    ? siteRule.contentSelectors.flatMap((selector) => Array.from(document.querySelectorAll(selector)))
    : [];
  const genericCandidates = Array.from(document.querySelectorAll(
    "article, main, [role='main'], .article, .article-body, .article-content, .entry-content, .post-content, section, div"
  ));
  const candidates = [...new Set([...siteCandidates, ...genericCandidates])];

  const scoreCandidate = (element) => {
    if (!(element instanceof HTMLElement)) return Number.NEGATIVE_INFINITY;
    if (element.closest("nav, aside, footer, form, [role='navigation'], [role='complementary']")) {
      return Number.NEGATIVE_INFINITY;
    }

    const text = normalise(element.innerText);
    if (text.length < 200) return Number.NEGATIVE_INFINITY;

    const paragraphCount = Array.from(element.querySelectorAll("p"))
      .filter((paragraph) => normalise(paragraph.innerText).length >= 40)
      .length;
    const headingCount = element.querySelectorAll("h1, h2, h3").length;
    const linkTextLength = Array.from(element.querySelectorAll("a"))
      .reduce((total, link) => total + normalise(link.innerText).length, 0);
    const linkDensity = text.length ? linkTextLength / text.length : 1;
    const punctuationCount = (text.match(/[.!?](?:\s|$)/gu) || []).length;
    const siteRuleBonus = siteCandidates.includes(element) ? 5_000 : 0;
    const tagBonus = element.matches("article")
      ? 1_500
      : element.matches("main, [role='main']")
        ? 1_000
        : 0;
    const classAndId = `${element.className || ""} ${element.id || ""}`.toLowerCase();
    const semanticBonus = /(article|story|post|entry|content|body)/u.test(classAndId) ? 550 : 0;
    const negativePenalty = /(nav|menu|footer|sidebar|comment|promo|related|recommend|share|social|ad-)/u.test(classAndId)
      ? 1_500
      : 0;

    return text.length
      + paragraphCount * 180
      + headingCount * 50
      + punctuationCount * 30
      + siteRuleBonus
      + tagBonus
      + semanticBonus
      - linkDensity * text.length * 1.8
      - negativePenalty;
  };

  let best = null;
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of candidates) {
    const score = scoreCandidate(candidate);
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  if (!best) best = document.querySelector("article, main, [role='main']") || document.body;
  if (!best) return { text: "", title: document.title || "Main article", method: "article" };

  const clone = best.cloneNode(true);
  const siteExclusions = Array.isArray(siteRule?.excludeSelectors)
    ? siteRule.excludeSelectors.join(",")
    : "";
  const combinedExclusions = [excludedSelector, siteExclusions].filter(Boolean).join(",");
  for (const unwanted of clone.querySelectorAll(combinedExclusions)) unwanted.remove();

  const blocks = [];
  const blockElements = clone.querySelectorAll("h1, h2, h3, p, blockquote, pre, li");

  for (const block of blockElements) {
    if (block.matches("li") && block.querySelector("p")) continue;
    const text = normalise(block.textContent);
    if (text.length >= 20 && !blocks.includes(text)) blocks.push(text);
  }

  let articleText = blocks.join("\n\n");
  if (articleText.length < 200) articleText = normalise(best.innerText || best.textContent);

  const heading = normalise(best.querySelector("h1")?.textContent)
    || normalise(document.querySelector("h1")?.textContent)
    || document.title
    || "Main article";

  return {
    text: articleText,
    title: heading,
    method: siteRule ? `site-rule:${siteRule.id}` : "article",
    ruleName: siteRule?.name || ""
  };
}

function safeHostname(url) {
  try { return new URL(url).hostname; } catch { return ""; }
}

function isPdfLikeUrl(url) {
  return /\.pdf(?:$|[?#])/iu.test(String(url || "")) || String(url || "").startsWith("file:") && /\.pdf(?:$|[?#])/iu.test(String(url || ""));
}
