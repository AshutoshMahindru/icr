import {
  buildReadingUnits,
  calculateProgressPercent,
  completedWordCount,
  createSessionId,
  delayForToken,
  estimateRemainingSeconds,
  findUnitForSourceIndex,
  formatDuration,
  generateComprehensionQuestions,
  getContextBounds,
  nextSentenceIndex,
  normaliseReaderLayout,
  previousSentenceIndex,
  scoreComprehensionAnswers,
  splitTokenAtFocus,
  tokenize,
  totalWordCount
} from "./reader-core.js";
import { extractTextFromPdf } from "./pdf-extractor.js";

const MAX_SAVED_SESSIONS = 50;
const SAVE_INTERVAL_MS = 3_000;

const elements = {
  sourceLabel: document.querySelector("#sourceLabel"),
  messageBanner: document.querySelector("#messageBanner"),
  inputPanel: document.querySelector("#inputPanel"),
  textInput: document.querySelector("#textInput"),
  startTextButton: document.querySelector("#startTextButton"),
  cancelInputButton: document.querySelector("#cancelInputButton"),
  resumeLastButton: document.querySelector("#resumeLastButton"),
  pasteToggleButton: document.querySelector("#pasteToggleButton"),
  openPdfButton: document.querySelector("#openPdfButton"),
  pdfFileInput: document.querySelector("#pdfFileInput"),
  historyButton: document.querySelector("#historyButton"),
  historyPanel: document.querySelector("#historyPanel"),
  historyList: document.querySelector("#historyList"),
  closeHistoryButton: document.querySelector("#closeHistoryButton"),
  comprehensionPanel: document.querySelector("#comprehensionPanel"),
  comprehensionForm: document.querySelector("#comprehensionForm"),
  comprehensionIntro: document.querySelector("#comprehensionIntro"),
  comprehensionResult: document.querySelector("#comprehensionResult"),
  closeComprehensionButton: document.querySelector("#closeComprehensionButton"),
  comprehensionButton: document.querySelector("#comprehensionButton"),
  fullscreenButton: document.querySelector("#fullscreenButton"),
  saveCloseButton: document.querySelector("#saveCloseButton"),
  wordStage: document.querySelector("#wordStage"),
  wordBefore: document.querySelector("#wordBefore"),
  wordFocus: document.querySelector("#wordFocus"),
  wordAfter: document.querySelector("#wordAfter"),
  progressBar: document.querySelector("#progressBar"),
  wordCount: document.querySelector("#wordCount"),
  timeRemaining: document.querySelector("#timeRemaining"),
  previousSentenceButton: document.querySelector("#previousSentenceButton"),
  rewindButton: document.querySelector("#rewindButton"),
  playButton: document.querySelector("#playButton"),
  forwardButton: document.querySelector("#forwardButton"),
  nextSentenceButton: document.querySelector("#nextSentenceButton"),
  restartButton: document.querySelector("#restartButton"),
  speedRange: document.querySelector("#speedRange"),
  speedOutput: document.querySelector("#speedOutput"),
  fontSizeRange: document.querySelector("#fontSizeRange"),
  fontSizeOutput: document.querySelector("#fontSizeOutput"),
  readingModeSelect: document.querySelector("#readingModeSelect"),
  phraseSizeSelect: document.querySelector("#phraseSizeSelect"),
  readerLayoutSelect: document.querySelector("#readerLayoutSelect"),
  readerWorkspace: document.querySelector("#readerWorkspace"),
  contextPanel: document.querySelector("#contextPanel"),
  contextViewport: document.querySelector("#contextViewport"),
  contextText: document.querySelector("#contextText"),
  contextScopeLabel: document.querySelector("#contextScopeLabel"),
  contextPositionLabel: document.querySelector("#contextPositionLabel")
};

let sourceTokens = [];
let units = [];
let currentIndex = 0;
let currentText = "";
let currentSourceTitle = "";
let currentSourceUrl = "";
let currentExtractionMethod = "unknown";
let currentSessionId = "";
let currentComprehensionAttempts = [];
let currentQuestions = [];
let isPlaying = false;
let playbackTimer = null;
let progressSaveTimer = null;
let saveQueue = Promise.resolve();
let wordsPerMinute = 300;
let fontSize = 72;
let readingMode = "word";
let phraseSize = 3;
let readerLayout = "focus";
let contextTokenElements = [];
let contextParagraphElements = [];
let contextParagraphForToken = [];
let contextParagraphNumberForToken = [];
let lastContextBounds = null;
let lastContextSourceStart = -1;
let lastContextSourceEnd = -1;
let lastScrolledSentenceStart = -1;

await initialise();

async function initialise() {
  const saved = await chrome.storage.local.get({
    wordsPerMinute: 300,
    fontSize: 72,
    readingMode: "word",
    phraseSize: 3,
    readerLayout: "focus",
    lastSessionId: ""
  });

  wordsPerMinute = clamp(Number(saved.wordsPerMinute) || 300, 100, 1_000);
  fontSize = clamp(Number(saved.fontSize) || 72, 32, 112);
  readingMode = saved.readingMode === "phrase" ? "phrase" : "word";
  phraseSize = clamp(Number(saved.phraseSize) || 3, 2, 5);
  readerLayout = normaliseReaderLayout(saved.readerLayout);

  elements.speedRange.value = String(wordsPerMinute);
  elements.fontSizeRange.value = String(fontSize);
  elements.readingModeSelect.value = readingMode;
  elements.phraseSizeSelect.value = String(phraseSize);
  elements.readerLayoutSelect.value = readerLayout;
  updateSpeedOutput();
  updateFontSizeOutput();
  updateModeControls();
  applyReaderLayout();
  updatePlaybackVisualState();
  await updateResumeButton(saved.lastSessionId);

  bindEvents();

  const readerId = new URLSearchParams(window.location.search).get("id");
  let payload = null;
  if (readerId) {
    const storageKey = `reader:${readerId}`;
    const result = await chrome.storage.local.get(storageKey);
    payload = result[storageKey] || null;
    await chrome.storage.local.remove(storageKey);
  }

  if (payload?.text) {
    const resumed = await loadText(payload.text, {
      sourceTitle: payload.sourceTitle,
      sourceUrl: payload.sourceUrl,
      extractionMethod: payload.extractionMethod,
      resumeSavedPosition: true
    });
    if (resumed) showMessage(`Resumed at ${calculateProgressPercent(currentIndex, units.length)}%.`);
    else if (payload.message) showMessage(payload.message);
  } else {
    if (payload?.message) showMessage(payload.message);
    if (payload?.sourceTitle) elements.sourceLabel.textContent = payload.sourceTitle;
    showInputPanel(true);
    setControlState();
  }
}

function bindEvents() {
  elements.playButton.addEventListener("click", togglePlayback);
  elements.rewindButton.addEventListener("click", () => jumpBy(-10));
  elements.forwardButton.addEventListener("click", () => jumpBy(10));
  elements.previousSentenceButton.addEventListener("click", () => jumpSentence(-1));
  elements.nextSentenceButton.addEventListener("click", () => jumpSentence(1));
  elements.restartButton.addEventListener("click", restart);
  elements.fullscreenButton.addEventListener("click", toggleFullscreen);
  elements.saveCloseButton.addEventListener("click", saveAndClose);
  elements.resumeLastButton.addEventListener("click", resumeLastReading);
  elements.comprehensionButton.addEventListener("click", openComprehension);
  elements.closeComprehensionButton.addEventListener("click", () => showComprehensionPanel(false));

  elements.openPdfButton.addEventListener("click", () => elements.pdfFileInput.click());
  elements.pdfFileInput.addEventListener("change", importSelectedPdf);

  elements.historyButton.addEventListener("click", openHistory);
  elements.closeHistoryButton.addEventListener("click", () => showHistoryPanel(false));
  elements.historyList.addEventListener("click", handleHistoryAction);

  elements.speedRange.addEventListener("input", () => {
    wordsPerMinute = Number(elements.speedRange.value);
    updateSpeedOutput();
    renderProgress();
    chrome.storage.local.set({ wordsPerMinute });
    if (isPlaying) scheduleNextWord();
  });

  elements.fontSizeRange.addEventListener("input", () => {
    fontSize = Number(elements.fontSizeRange.value);
    updateFontSizeOutput();
    applyDisplayFontSize();
    chrome.storage.local.set({ fontSize });
  });

  elements.readingModeSelect.addEventListener("change", () => {
    readingMode = elements.readingModeSelect.value === "phrase" ? "phrase" : "word";
    chrome.storage.local.set({ readingMode });
    rebuildUnitsPreservingPosition();
    updateModeControls();
  });

  elements.phraseSizeSelect.addEventListener("change", () => {
    phraseSize = clamp(Number(elements.phraseSizeSelect.value) || 3, 2, 5);
    chrome.storage.local.set({ phraseSize });
    if (readingMode === "phrase") rebuildUnitsPreservingPosition();
  });

  elements.readerLayoutSelect.addEventListener("change", () => {
    pause();
    readerLayout = normaliseReaderLayout(elements.readerLayoutSelect.value);
    chrome.storage.local.set({ readerLayout });
    applyReaderLayout({ forceScroll: true });
    saveProgressNow();
  });

  elements.pasteToggleButton.addEventListener("click", () => {
    pause();
    hideUtilityPanels();
    showInputPanel(true);
  });
  elements.cancelInputButton.addEventListener("click", () => showInputPanel(false));
  elements.startTextButton.addEventListener("click", startPastedText);

  document.addEventListener("keydown", handleKeyboard);
  document.addEventListener("fullscreenchange", updateFullscreenButton);
  window.addEventListener("pagehide", () => {
    clearTimeout(progressSaveTimer);
    saveProgressNow();
  });
}

async function startPastedText() {
  const text = elements.textInput.value.trim();
  if (!text) {
    showMessage("Paste some text before starting.");
    elements.textInput.focus();
    return;
  }

  hideMessage();
  const resumed = await loadText(text, {
    sourceTitle: "Pasted text",
    sourceUrl: "",
    extractionMethod: "paste",
    resumeSavedPosition: true
  });
  showInputPanel(false);
  if (resumed) showMessage(`Resumed saved pasted text at ${calculateProgressPercent(currentIndex, units.length)}%.`);
}

async function importSelectedPdf() {
  const file = elements.pdfFileInput.files?.[0];
  elements.pdfFileInput.value = "";
  if (!file) return;

  pause();
  hideUtilityPanels();
  showInputPanel(false);
  document.body.classList.add("loading-state");
  elements.openPdfButton.disabled = true;
  showMessage(`Reading ${file.name}…`);

  try {
    const result = await extractTextFromPdf(await file.arrayBuffer(), ({ page, totalPages }) => {
      if (totalPages) showMessage(`Extracting PDF text: page ${page.toLocaleString()} of ${totalPages.toLocaleString()}…`);
    });
    await loadText(result.text, {
      sourceTitle: file.name,
      sourceUrl: `pdf:${file.name}:${file.size}`,
      extractionMethod: "pdf-import",
      resumeSavedPosition: true
    });
    showMessage(`Imported ${result.pages.toLocaleString()} PDF page${result.pages === 1 ? "" : "s"}.`);
  } catch (error) {
    console.error("Could not import PDF:", error);
    showMessage(error instanceof Error ? error.message : "The PDF could not be imported.");
    showInputPanel(true);
  } finally {
    document.body.classList.remove("loading-state");
    elements.openPdfButton.disabled = false;
  }
}

async function loadText(text, {
  sourceTitle = "Reading",
  sourceUrl = "",
  extractionMethod = "unknown",
  resumeSavedPosition = false,
  sessionId = "",
  sourceTokenIndex = 0,
  savedReadingMode = "",
  savedPhraseSize = 0,
  savedReaderLayout = "",
  comprehensionAttempts = []
} = {}) {
  pause({ save: false });
  clearTimeout(progressSaveTimer);
  progressSaveTimer = null;

  currentText = String(text || "").trim();
  currentSourceTitle = sourceTitle || "Reading";
  currentSourceUrl = sourceUrl || "";
  currentExtractionMethod = extractionMethod || "unknown";
  currentSessionId = sessionId || createSessionId(currentText, currentSourceUrl);
  currentComprehensionAttempts = Array.isArray(comprehensionAttempts) ? comprehensionAttempts : [];
  sourceTokens = tokenize(currentText);
  let targetSourceIndex = Math.max(0, Number(sourceTokenIndex) || 0);
  let resumed = false;

  if (resumeSavedPosition && currentSessionId) {
    const storageKey = sessionStorageKey(currentSessionId);
    const result = await chrome.storage.local.get(storageKey);
    const savedSession = result[storageKey];
    if (savedSession?.text === currentText) {
      savedReadingMode = savedSession.readingMode || savedReadingMode;
      savedPhraseSize = savedSession.phraseSize || savedPhraseSize;
      savedReaderLayout = savedSession.readerLayout || savedReaderLayout;
      targetSourceIndex = savedSession.completed ? 0 : Number(savedSession.sourceTokenIndex) || 0;
      currentComprehensionAttempts = Array.isArray(savedSession.comprehensionAttempts)
        ? savedSession.comprehensionAttempts
        : currentComprehensionAttempts;
      resumed = !savedSession.completed && targetSourceIndex > 0;
    }
  }

  if (savedReadingMode) readingMode = savedReadingMode === "phrase" ? "phrase" : "word";
  if (savedPhraseSize) phraseSize = clamp(Number(savedPhraseSize) || 3, 2, 5);
  if (savedReaderLayout) readerLayout = normaliseReaderLayout(savedReaderLayout);
  elements.readingModeSelect.value = readingMode;
  elements.phraseSizeSelect.value = String(phraseSize);
  elements.readerLayoutSelect.value = readerLayout;
  updateModeControls();

  units = buildReadingUnits(sourceTokens, readingMode, phraseSize);
  currentIndex = findUnitForSourceIndex(units, targetSourceIndex);
  resetContextRendering();
  applyReaderLayout();

  elements.sourceLabel.textContent = currentSourceTitle;
  elements.textInput.value = "";
  hideUtilityPanels();
  renderWord();
  renderProgress();
  setControlState();
  showInputPanel(false);
  scheduleProgressSave();
  return resumed;
}

function rebuildUnitsPreservingPosition() {
  const sourceIndex = currentSourcePosition();
  pause();
  units = buildReadingUnits(sourceTokens, readingMode, phraseSize);
  currentIndex = findUnitForSourceIndex(units, sourceIndex);
  renderWord();
  renderProgress();
  setControlState();
  saveProgressNow();
}

function currentSourcePosition() {
  return units[currentIndex]?.sourceStart || 0;
}

function resetContextRendering() {
  elements.contextText.replaceChildren();
  contextTokenElements = [];
  contextParagraphElements = [];
  contextParagraphForToken = [];
  contextParagraphNumberForToken = [];
  lastContextBounds = null;
  lastContextSourceStart = -1;
  lastContextSourceEnd = -1;
  lastScrolledSentenceStart = -1;
}

function applyReaderLayout({ forceScroll = false } = {}) {
  readerLayout = normaliseReaderLayout(readerLayout);
  elements.readerLayoutSelect.value = readerLayout;
  elements.readerWorkspace.dataset.layout = readerLayout;
  const showContext = readerLayout !== "focus" && sourceTokens.length > 0;
  elements.contextPanel.hidden = !showContext;
  elements.contextScopeLabel.textContent = readerLayout === "document" ? "Full document" : "Current paragraph";
  if (!showContext) return;
  ensureContextRendered();
  updateContext({ forceScroll: forceScroll || lastContextBounds === null });
}

function ensureContextRendered() {
  if (contextTokenElements.length === sourceTokens.length && sourceTokens.length > 0) return;
  resetContextRendering();
  const fragment = document.createDocumentFragment();
  let paragraph = null;
  let paragraphNumber = 0;

  sourceTokens.forEach((token, index) => {
    if (!paragraph || token.paragraphBreakBefore) {
      paragraph = document.createElement("p");
      paragraph.className = "context-paragraph";
      paragraphNumber += 1;
      paragraph.dataset.paragraphNumber = String(paragraphNumber);
      contextParagraphElements.push(paragraph);
      fragment.append(paragraph);
    }

    if (paragraph.childNodes.length) paragraph.append(document.createTextNode(" "));
    const span = document.createElement("span");
    span.className = "context-token";
    span.textContent = token.raw;
    span.dataset.sourceIndex = String(index);
    paragraph.append(span);
    contextTokenElements[index] = span;
    contextParagraphForToken[index] = paragraph;
    contextParagraphNumberForToken[index] = paragraphNumber;
  });

  elements.contextText.append(fragment);
}

function updateContext({ forceScroll = false } = {}) {
  if (readerLayout === "focus" || !sourceTokens.length || !units.length) return;
  ensureContextRendered();

  const unit = units[currentIndex];
  const sourceStart = clamp(Number(unit?.sourceStart) || 0, 0, sourceTokens.length - 1);
  const sourceEnd = clamp(Number(unit?.sourceEnd) || sourceStart, sourceStart, sourceTokens.length - 1);
  const bounds = getContextBounds(sourceTokens, sourceStart);

  const paragraphChanged = !lastContextBounds
    || bounds.paragraphStart !== lastContextBounds.paragraphStart
    || bounds.paragraphEnd !== lastContextBounds.paragraphEnd;
  const sentenceChanged = !lastContextBounds
    || bounds.sentenceStart !== lastContextBounds.sentenceStart
    || bounds.sentenceEnd !== lastContextBounds.sentenceEnd;

  if (lastContextBounds && paragraphChanged) {
    toggleContextRange(lastContextBounds.paragraphStart, lastContextBounds.paragraphEnd, "is-current-paragraph", false);
    contextParagraphForToken[lastContextBounds.sourceIndex]?.classList.remove("is-current-paragraph");
  }
  if (lastContextBounds && sentenceChanged) {
    toggleContextRange(lastContextBounds.sentenceStart, lastContextBounds.sentenceEnd, "is-current-sentence", false);
  }
  if (lastContextSourceStart >= 0) {
    for (let index = lastContextSourceStart; index <= lastContextSourceEnd; index += 1) {
      contextTokenElements[index]?.classList.remove("is-current");
      contextTokenElements[index]?.removeAttribute("aria-current");
    }
  }

  if (paragraphChanged) {
    toggleContextRange(bounds.paragraphStart, bounds.paragraphEnd, "is-current-paragraph", true);
    contextParagraphForToken[sourceStart]?.classList.add("is-current-paragraph");
  }
  if (sentenceChanged) {
    toggleContextRange(bounds.sentenceStart, bounds.sentenceEnd, "is-current-sentence", true);
  }
  for (let index = sourceStart; index <= sourceEnd; index += 1) {
    contextTokenElements[index]?.classList.add("is-current");
    contextTokenElements[index]?.setAttribute("aria-current", "true");
  }

  const paragraphNumber = contextParagraphNumberForToken[sourceStart] || 1;
  const progress = calculateProgressPercent(currentIndex, units.length);
  elements.contextPositionLabel.textContent = `Paragraph ${paragraphNumber.toLocaleString()} of ${contextParagraphElements.length.toLocaleString()} · ${progress}%`;

  const shouldRecenter = bounds.sentenceStart !== lastScrolledSentenceStart;
  if (forceScroll || shouldRecenter) {
    const target = contextTokenElements[sourceStart];
    requestAnimationFrame(() => {
      target?.scrollIntoView({
        block: "center",
        inline: "nearest",
        behavior: isPlaying ? "auto" : "smooth"
      });
    });
    lastScrolledSentenceStart = bounds.sentenceStart;
  }

  lastContextBounds = bounds;
  lastContextSourceStart = sourceStart;
  lastContextSourceEnd = sourceEnd;
}

function toggleContextRange(start, end, className, enabled) {
  const safeStart = clamp(Number(start) || 0, 0, Math.max(0, contextTokenElements.length - 1));
  const safeEnd = clamp(Number(end) || safeStart, safeStart, Math.max(safeStart, contextTokenElements.length - 1));
  for (let index = safeStart; index <= safeEnd; index += 1) {
    contextTokenElements[index]?.classList.toggle(className, enabled);
  }
}

function updatePlaybackVisualState() {
  document.body.classList.toggle("is-playing", isPlaying);
}

function cycleReaderLayout() {
  const layouts = ["focus", "context", "document"];
  const nextIndex = (layouts.indexOf(readerLayout) + 1) % layouts.length;
  pause();
  readerLayout = layouts[nextIndex];
  chrome.storage.local.set({ readerLayout });
  applyReaderLayout({ forceScroll: true });
  saveProgressNow();
}

function togglePlayback() {
  if (!units.length) {
    showInputPanel(true);
    return;
  }
  if (isPlaying) pause();
  else play();
}

function play() {
  if (!units.length) return;
  hideUtilityPanels();
  if (currentIndex >= units.length - 1) {
    currentIndex = 0;
    renderWord();
    renderProgress();
  }
  isPlaying = true;
  elements.playButton.textContent = "Pause";
  updatePlaybackVisualState();
  updateContext();
  scheduleNextWord();
}

function pause({ save = true } = {}) {
  isPlaying = false;
  elements.playButton.textContent = "Play";
  clearTimeout(playbackTimer);
  playbackTimer = null;
  updatePlaybackVisualState();
  updateContext();
  if (save) saveProgressNow();
}

function scheduleNextWord() {
  clearTimeout(playbackTimer);
  if (!isPlaying) return;
  playbackTimer = setTimeout(() => {
    if (currentIndex >= units.length - 1) {
      pause();
      renderProgress();
      showMessage("Reading complete. Try the comprehension check or review it in History.");
      return;
    }
    currentIndex += 1;
    renderWord();
    renderProgress();
    scheduleProgressSave();
    scheduleNextWord();
  }, delayForToken(units, currentIndex, wordsPerMinute));
}

function jumpBy(amount) {
  if (!units.length) return;
  currentIndex = clamp(currentIndex + amount, 0, units.length - 1);
  afterManualNavigation();
}

function jumpSentence(direction) {
  if (!units.length) return;
  currentIndex = direction < 0
    ? previousSentenceIndex(units, currentIndex)
    : nextSentenceIndex(units, currentIndex);
  afterManualNavigation();
}

function afterManualNavigation() {
  renderWord();
  updateContext({ forceScroll: true });
  renderProgress();
  setControlState();
  saveProgressNow();
  if (isPlaying) scheduleNextWord();
}

function restart() {
  if (!units.length) return;
  currentIndex = 0;
  afterManualNavigation();
}

function renderWord() {
  if (!units.length) {
    elements.wordBefore.textContent = "";
    elements.wordFocus.textContent = "—";
    elements.wordAfter.textContent = "";
    elements.wordStage.dataset.kind = "word";
    applyDisplayFontSize();
    return;
  }

  const unit = units[currentIndex];
  const { before, focus, after } = splitTokenAtFocus(unit.raw);
  elements.wordBefore.textContent = before;
  elements.wordFocus.textContent = focus;
  elements.wordAfter.textContent = after;
  elements.wordStage.dataset.kind = unit.kind || "word";
  applyDisplayFontSize();
  updateContext();
}

function applyDisplayFontSize() {
  const characterCount = units.length ? Array.from(units[currentIndex]?.raw || "").length : 1;
  const fittingWidth = readingMode === "phrase" ? 42 : 24;
  const minimum = readingMode === "phrase" ? 24 : 30;
  const scale = Math.min(1, fittingWidth / Math.max(1, characterCount));
  elements.wordStage.style.fontSize = `${Math.max(minimum, Math.round(fontSize * scale))}px`;
}

function renderProgress() {
  const totalWords = totalWordCount(units);
  const readWords = units.length ? completedWordCount(units, currentIndex) : 0;
  elements.progressBar.max = Math.max(1, totalWords);
  elements.progressBar.value = readWords;
  elements.wordCount.textContent = `${readWords.toLocaleString()} / ${totalWords.toLocaleString()} words · ${Math.min(currentIndex + 1, units.length).toLocaleString()} / ${units.length.toLocaleString()} units`;
  const seconds = estimateRemainingSeconds(units, currentIndex, wordsPerMinute);
  elements.timeRemaining.textContent = `${formatDuration(seconds)} remaining`;
  setControlState();
}

function updateSpeedOutput() { elements.speedOutput.textContent = `${wordsPerMinute} WPM`; }
function updateFontSizeOutput() { elements.fontSizeOutput.textContent = `${fontSize}px`; }

function updateModeControls() {
  elements.phraseSizeSelect.disabled = readingMode !== "phrase";
  elements.phraseSizeSelect.title = readingMode === "phrase" ? "Maximum reading units per phrase" : "Select phrase mode first";
}

function setControlState() {
  const disabled = units.length === 0;
  elements.playButton.disabled = disabled;
  elements.rewindButton.disabled = disabled;
  elements.forwardButton.disabled = disabled;
  elements.restartButton.disabled = disabled;
  elements.saveCloseButton.disabled = disabled;
  elements.comprehensionButton.disabled = disabled;
  elements.previousSentenceButton.disabled = disabled || currentIndex === 0;
  elements.nextSentenceButton.disabled = disabled || currentIndex >= units.length - 1;
}

function showInputPanel(show) {
  elements.inputPanel.hidden = !show;
  if (show) setTimeout(() => elements.textInput.focus(), 0);
}

function showMessage(message) {
  elements.messageBanner.textContent = message;
  elements.messageBanner.hidden = false;
}

function hideMessage() {
  elements.messageBanner.hidden = true;
  elements.messageBanner.textContent = "";
}

function hideUtilityPanels() {
  showHistoryPanel(false);
  showComprehensionPanel(false);
}

function showHistoryPanel(show) {
  elements.historyPanel.hidden = !show;
}

function showComprehensionPanel(show) {
  elements.comprehensionPanel.hidden = !show;
}

async function openHistory() {
  pause();
  showInputPanel(false);
  showComprehensionPanel(false);
  showHistoryPanel(true);
  elements.historyList.innerHTML = '<p class="history-empty">Loading history…</p>';

  const indexResult = await chrome.storage.local.get({ readingSessionIndex: [] });
  const ids = Array.isArray(indexResult.readingSessionIndex) ? indexResult.readingSessionIndex : [];
  if (!ids.length) {
    elements.historyList.innerHTML = '<p class="history-empty">No reading history yet.</p>';
    return;
  }

  const keys = ids.map(sessionStorageKey);
  const stored = await chrome.storage.local.get(keys);
  const sessions = ids.map((id) => stored[sessionStorageKey(id)]).filter((session) => session?.text);
  elements.historyList.innerHTML = "";

  if (!sessions.length) {
    elements.historyList.innerHTML = '<p class="history-empty">No reading history yet.</p>';
    return;
  }

  for (const session of sessions) elements.historyList.append(createHistoryItem(session));
}

function createHistoryItem(session) {
  const item = document.createElement("article");
  item.className = "history-item";
  const details = document.createElement("div");
  const title = document.createElement("p");
  title.className = "history-title";
  title.textContent = session.sourceTitle || "Saved reading";
  const meta = document.createElement("div");
  meta.className = "history-meta";
  const progress = session.completed ? 100 : calculateProgressPercent(session.index, session.totalUnits);
  const latestAttempt = session.comprehensionAttempts?.at(-1);
  const score = latestAttempt ? ` · comprehension ${latestAttempt.percent}%` : "";
  const mode = session.readingMode === "phrase" ? `phrase ×${session.phraseSize || 3}` : "one word";
  const layout = normaliseReaderLayout(session.readerLayout);
  meta.textContent = `${progress}% · ${mode} · ${layout} layout${score} · ${formatDateTime(session.updatedAt)}`;
  details.append(title, meta);

  const actions = document.createElement("div");
  actions.className = "history-actions";
  actions.append(
    historyActionButton(session.completed ? "Read again" : "Resume", "resume", session.id),
    historyActionButton("Restart", "restart", session.id),
    historyActionButton("Delete", "delete", session.id)
  );
  item.append(details, actions);
  return item;
}

function historyActionButton(label, action, sessionId) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = action === "resume" ? "primary-button" : "secondary-button";
  button.textContent = label;
  button.dataset.historyAction = action;
  button.dataset.sessionId = sessionId;
  return button;
}

async function handleHistoryAction(event) {
  const button = event.target.closest("button[data-history-action]");
  if (!button) return;
  const sessionId = button.dataset.sessionId;
  const action = button.dataset.historyAction;
  const storageKey = sessionStorageKey(sessionId);

  if (action === "delete") {
    const result = await chrome.storage.local.get({ readingSessionIndex: [], lastSessionId: "" });
    const remaining = result.readingSessionIndex.filter((id) => id !== sessionId);
    const updates = { readingSessionIndex: remaining };
    if (result.lastSessionId === sessionId) updates.lastSessionId = remaining[0] || "";
    await chrome.storage.local.remove(storageKey);
    await chrome.storage.local.set(updates);
    await openHistory();
    await updateResumeButton(updates.lastSessionId || result.lastSessionId);
    return;
  }

  const result = await chrome.storage.local.get(storageKey);
  const session = result[storageKey];
  if (!session?.text) {
    showMessage("That history entry could not be found.");
    return;
  }

  await loadText(session.text, {
    sourceTitle: session.sourceTitle,
    sourceUrl: session.sourceUrl,
    extractionMethod: session.extractionMethod,
    sessionId: session.id,
    sourceTokenIndex: action === "restart" || session.completed ? 0 : session.sourceTokenIndex,
    savedReadingMode: session.readingMode,
    savedPhraseSize: session.phraseSize,
    savedReaderLayout: session.readerLayout,
    comprehensionAttempts: session.comprehensionAttempts
  });
  showMessage(action === "restart" ? "Restarted from the beginning." : `Resumed at ${calculateProgressPercent(currentIndex, units.length)}%.`);
}

function openComprehension() {
  if (!currentText) return;
  pause();
  showInputPanel(false);
  showHistoryPanel(false);
  currentQuestions = generateComprehensionQuestions(currentText, 3);
  elements.comprehensionForm.innerHTML = "";
  elements.comprehensionForm.hidden = false;
  elements.comprehensionResult.hidden = true;

  if (!currentQuestions.length) {
    elements.comprehensionIntro.textContent = "This text is too short or does not contain enough suitable sentences for an automatic check.";
    showComprehensionPanel(true);
    return;
  }

  elements.comprehensionIntro.textContent = "Fill each blank using the best answer from the source text.";
  currentQuestions.forEach((question, questionIndex) => {
    const fieldset = document.createElement("fieldset");
    fieldset.className = "comprehension-question";
    const legend = document.createElement("legend");
    legend.textContent = `${questionIndex + 1}. ${question.prompt}`;
    fieldset.append(legend);

    question.options.forEach((option, optionIndex) => {
      const label = document.createElement("label");
      label.className = "comprehension-option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = question.id;
      input.value = option;
      input.required = true;
      input.id = `${question.id}-${optionIndex}`;
      const text = document.createElement("span");
      text.textContent = option;
      label.append(input, text);
      fieldset.append(label);
    });
    elements.comprehensionForm.append(fieldset);
  });

  const actions = document.createElement("div");
  actions.className = "comprehension-actions";
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "primary-button";
  submit.textContent = "Check answers";
  actions.append(submit);
  elements.comprehensionForm.append(actions);
  elements.comprehensionForm.onsubmit = submitComprehension;
  showComprehensionPanel(true);
}

async function submitComprehension(event) {
  event.preventDefault();
  const formData = new FormData(elements.comprehensionForm);
  const answers = Object.fromEntries(formData.entries());
  const result = scoreComprehensionAnswers(currentQuestions, answers);
  const attempt = { ...result, createdAt: Date.now() };
  currentComprehensionAttempts = [...currentComprehensionAttempts, attempt].slice(-20);
  elements.comprehensionForm.hidden = true;
  elements.comprehensionResult.hidden = false;
  elements.comprehensionResult.textContent = `Score: ${result.correct} of ${result.total} (${result.percent}%).`;
  await saveProgressNow();
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) {
    console.error("Could not change full-screen mode:", error);
    showMessage("Full-screen mode was not permitted by the browser.");
  }
}

function updateFullscreenButton() {
  elements.fullscreenButton.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
}

async function saveAndClose() {
  pause({ save: false });
  await saveProgressNow();
  window.close();
}

function scheduleProgressSave() {
  if (!currentSessionId || progressSaveTimer) return;
  progressSaveTimer = setTimeout(() => {
    progressSaveTimer = null;
    saveProgressNow();
  }, SAVE_INTERVAL_MS);
}

function saveProgressNow() {
  if (!currentSessionId || !currentText || !units.length) return saveQueue;
  const snapshot = {
    id: currentSessionId,
    text: currentText,
    sourceTitle: currentSourceTitle,
    sourceUrl: currentSourceUrl,
    extractionMethod: currentExtractionMethod,
    index: currentIndex,
    sourceTokenIndex: currentSourcePosition(),
    totalUnits: units.length,
    totalWords: totalWordCount(units),
    completed: currentIndex >= units.length - 1,
    readingMode,
    phraseSize,
    readerLayout,
    comprehensionAttempts: currentComprehensionAttempts,
    updatedAt: Date.now()
  };

  saveQueue = saveQueue
    .then(() => persistSession(snapshot))
    .catch((error) => console.error("Could not save reading progress:", error));
  return saveQueue;
}

async function persistSession(snapshot) {
  const storageKey = sessionStorageKey(snapshot.id);
  const indexResult = await chrome.storage.local.get({ readingSessionIndex: [] });
  const previousIds = Array.isArray(indexResult.readingSessionIndex) ? indexResult.readingSessionIndex : [];
  const orderedIds = [snapshot.id, ...previousIds.filter((id) => id !== snapshot.id)];
  const retainedIds = orderedIds.slice(0, MAX_SAVED_SESSIONS);
  const removedIds = orderedIds.slice(MAX_SAVED_SESSIONS);

  await chrome.storage.local.set({
    [storageKey]: snapshot,
    readingSessionIndex: retainedIds,
    lastSessionId: snapshot.id
  });
  if (removedIds.length) await chrome.storage.local.remove(removedIds.map(sessionStorageKey));
  await updateResumeButton(snapshot.id);
}

async function updateResumeButton(lastSessionId = "") {
  if (!lastSessionId) {
    const result = await chrome.storage.local.get({ lastSessionId: "" });
    lastSessionId = result.lastSessionId;
  }
  if (!lastSessionId) {
    elements.resumeLastButton.hidden = true;
    return;
  }

  const storageKey = sessionStorageKey(lastSessionId);
  const result = await chrome.storage.local.get(storageKey);
  const session = result[storageKey];
  if (!session?.text) {
    elements.resumeLastButton.hidden = true;
    return;
  }
  elements.resumeLastButton.hidden = false;
  elements.resumeLastButton.textContent = session.completed ? "Read last again" : "Resume last reading";
}

async function resumeLastReading() {
  const result = await chrome.storage.local.get({ lastSessionId: "" });
  if (!result.lastSessionId) return;
  const storageKey = sessionStorageKey(result.lastSessionId);
  const sessionResult = await chrome.storage.local.get(storageKey);
  const session = sessionResult[storageKey];

  if (!session?.text) {
    showMessage("The previous reading could not be found.");
    await updateResumeButton("");
    return;
  }

  await loadText(session.text, {
    sourceTitle: session.sourceTitle || "Saved reading",
    sourceUrl: session.sourceUrl || "",
    extractionMethod: session.extractionMethod,
    sessionId: session.id || result.lastSessionId,
    sourceTokenIndex: session.completed ? 0 : session.sourceTokenIndex,
    savedReadingMode: session.readingMode,
    savedPhraseSize: session.phraseSize,
    savedReaderLayout: session.readerLayout,
    comprehensionAttempts: session.comprehensionAttempts
  });
  showMessage(session.completed
    ? "The last reading was complete, so it has restarted from the beginning."
    : `Resumed at ${calculateProgressPercent(currentIndex, units.length)}%.`);
}

function handleKeyboard(event) {
  const isTyping = event.target instanceof HTMLTextAreaElement
    || event.target instanceof HTMLInputElement
    || event.target instanceof HTMLSelectElement;
  if (isTyping && event.key !== "Escape") return;

  if (event.code === "Space") {
    event.preventDefault();
    togglePlayback();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    if (event.shiftKey) jumpSentence(-1);
    else jumpBy(-10);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    if (event.shiftKey) jumpSentence(1);
    else jumpBy(10);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    adjustSpeed(25);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    adjustSpeed(-25);
  } else if (event.key.toLowerCase() === "r") {
    event.preventDefault();
    restart();
  } else if (event.key.toLowerCase() === "l") {
    event.preventDefault();
    cycleReaderLayout();
  } else if (event.key.toLowerCase() === "f") {
    event.preventDefault();
    toggleFullscreen();
  } else if (event.key === "Escape") {
    if (!elements.historyPanel.hidden || !elements.comprehensionPanel.hidden || !elements.inputPanel.hidden) {
      hideUtilityPanels();
      showInputPanel(false);
    } else if (document.fullscreenElement) {
      event.preventDefault();
      document.exitFullscreen();
    } else {
      window.close();
    }
  }
}

function adjustSpeed(amount) {
  wordsPerMinute = clamp(wordsPerMinute + amount, 100, 1_000);
  elements.speedRange.value = String(wordsPerMinute);
  updateSpeedOutput();
  renderProgress();
  chrome.storage.local.set({ wordsPerMinute });
  if (isPlaying) scheduleNextWord();
}

function formatDateTime(timestamp) {
  if (!timestamp) return "unknown date";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(timestamp));
}

function sessionStorageKey(sessionId) { return `session:${sessionId}`; }
function clamp(value, minimum, maximum) { return Math.min(maximum, Math.max(minimum, value)); }
