import {
  createSessionId,
  delayForToken,
  estimateRemainingSeconds,
  formatDuration,
  nextSentenceIndex,
  previousSentenceIndex,
  splitTokenAtFocus,
  tokenize
} from "./reader-core.js";

const MAX_SAVED_SESSIONS = 10;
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
  fontSizeOutput: document.querySelector("#fontSizeOutput")
};

let tokens = [];
let currentIndex = 0;
let currentText = "";
let currentSourceTitle = "";
let currentSourceUrl = "";
let currentSessionId = "";
let isPlaying = false;
let playbackTimer = null;
let progressSaveTimer = null;
let saveQueue = Promise.resolve();
let wordsPerMinute = 300;
let fontSize = 72;

await initialise();

async function initialise() {
  const saved = await chrome.storage.local.get({
    wordsPerMinute: 300,
    fontSize: 72,
    lastSessionId: ""
  });

  wordsPerMinute = clamp(Number(saved.wordsPerMinute) || 300, 100, 1_000);
  fontSize = clamp(Number(saved.fontSize) || 72, 32, 112);
  elements.speedRange.value = String(wordsPerMinute);
  elements.fontSizeRange.value = String(fontSize);
  updateSpeedOutput();
  updateFontSizeOutput();
  await updateResumeButton(saved.lastSessionId);

  const readerId = new URLSearchParams(window.location.search).get("id");
  let payload = null;

  if (readerId) {
    const storageKey = `reader:${readerId}`;
    const result = await chrome.storage.local.get(storageKey);
    payload = result[storageKey] || null;
    await chrome.storage.local.remove(storageKey);
  }

  bindEvents();

  if (payload?.text) {
    const resumed = await loadText(payload.text, {
      sourceTitle: payload.sourceTitle,
      sourceUrl: payload.sourceUrl,
      resumeSavedPosition: true
    });

    if (resumed) {
      showMessage(`Resumed at unit ${(currentIndex + 1).toLocaleString()} of ${tokens.length.toLocaleString()}.`);
    } else if (payload.message) {
      showMessage(payload.message);
    }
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

  elements.pasteToggleButton.addEventListener("click", () => {
    pause();
    showInputPanel(true);
  });

  elements.cancelInputButton.addEventListener("click", () => {
    showInputPanel(false);
  });

  elements.startTextButton.addEventListener("click", async () => {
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
      resumeSavedPosition: true
    });
    showInputPanel(false);

    if (resumed) {
      showMessage(`Resumed saved pasted text at unit ${(currentIndex + 1).toLocaleString()}.`);
    }
  });

  document.addEventListener("keydown", handleKeyboard);
  document.addEventListener("fullscreenchange", updateFullscreenButton);
  window.addEventListener("pagehide", () => {
    clearTimeout(progressSaveTimer);
    saveProgressNow();
  });
}

async function loadText(text, {
  sourceTitle = "Reading",
  sourceUrl = "",
  resumeSavedPosition = false,
  sessionId = "",
  startIndex = 0
} = {}) {
  pause({ save: false });
  clearTimeout(progressSaveTimer);
  progressSaveTimer = null;

  currentText = String(text || "").trim();
  currentSourceTitle = sourceTitle || "Reading";
  currentSourceUrl = sourceUrl || "";
  currentSessionId = sessionId || createSessionId(currentText, currentSourceUrl);
  tokens = tokenize(currentText);
  currentIndex = clamp(Number(startIndex) || 0, 0, Math.max(0, tokens.length - 1));
  let resumed = false;

  if (resumeSavedPosition && currentSessionId) {
    const storageKey = sessionStorageKey(currentSessionId);
    const result = await chrome.storage.local.get(storageKey);
    const savedSession = result[storageKey];

    if (savedSession?.text === currentText && Number.isInteger(savedSession.index)) {
      const savedIndex = clamp(savedSession.index, 0, Math.max(0, tokens.length - 1));
      currentIndex = savedSession.completed ? 0 : savedIndex;
      resumed = !savedSession.completed && savedIndex > 0;
    }
  }

  elements.sourceLabel.textContent = currentSourceTitle;
  elements.textInput.value = "";
  renderWord();
  renderProgress();
  setControlState();
  showInputPanel(false);
  scheduleProgressSave();
  return resumed;
}

function togglePlayback() {
  if (!tokens.length) {
    showInputPanel(true);
    return;
  }

  if (isPlaying) pause();
  else play();
}

function play() {
  if (!tokens.length) return;
  if (currentIndex >= tokens.length - 1) {
    currentIndex = 0;
    renderWord();
    renderProgress();
  }

  isPlaying = true;
  elements.playButton.textContent = "Pause";
  scheduleNextWord();
}

function pause({ save = true } = {}) {
  isPlaying = false;
  elements.playButton.textContent = "Play";
  clearTimeout(playbackTimer);
  playbackTimer = null;
  if (save) saveProgressNow();
}

function scheduleNextWord() {
  clearTimeout(playbackTimer);
  if (!isPlaying) return;

  playbackTimer = setTimeout(() => {
    if (currentIndex >= tokens.length - 1) {
      pause();
      renderProgress();
      return;
    }

    currentIndex += 1;
    renderWord();
    renderProgress();
    scheduleProgressSave();
    scheduleNextWord();
  }, delayForToken(tokens, currentIndex, wordsPerMinute));
}

function jumpBy(amount) {
  if (!tokens.length) return;
  currentIndex = clamp(currentIndex + amount, 0, tokens.length - 1);
  afterManualNavigation();
}

function jumpSentence(direction) {
  if (!tokens.length) return;
  currentIndex = direction < 0
    ? previousSentenceIndex(tokens, currentIndex)
    : nextSentenceIndex(tokens, currentIndex);
  afterManualNavigation();
}

function afterManualNavigation() {
  renderWord();
  renderProgress();
  setControlState();
  saveProgressNow();
  if (isPlaying) scheduleNextWord();
}

function restart() {
  if (!tokens.length) return;
  currentIndex = 0;
  afterManualNavigation();
}

function renderWord() {
  if (!tokens.length) {
    elements.wordBefore.textContent = "";
    elements.wordFocus.textContent = "—";
    elements.wordAfter.textContent = "";
    elements.wordStage.dataset.kind = "word";
    applyDisplayFontSize();
    return;
  }

  const token = tokens[currentIndex];
  const { before, focus, after } = splitTokenAtFocus(token.raw);
  elements.wordBefore.textContent = before;
  elements.wordFocus.textContent = focus;
  elements.wordAfter.textContent = after;
  elements.wordStage.dataset.kind = token.kind || "word";
  applyDisplayFontSize();
}

function applyDisplayFontSize() {
  const characterCount = tokens.length
    ? Array.from(tokens[currentIndex]?.raw || "").length
    : 1;
  const scale = Math.min(1, 24 / Math.max(1, characterCount));
  const fittedSize = Math.max(30, Math.round(fontSize * scale));
  elements.wordStage.style.fontSize = `${fittedSize}px`;
}

function renderProgress() {
  const total = tokens.length;
  const current = total ? currentIndex + 1 : 0;
  elements.progressBar.max = Math.max(1, total);
  elements.progressBar.value = current;
  elements.wordCount.textContent = `${current.toLocaleString()} / ${total.toLocaleString()} units`;

  const seconds = estimateRemainingSeconds(tokens, currentIndex, wordsPerMinute);
  elements.timeRemaining.textContent = `${formatDuration(seconds)} remaining`;
  setControlState();
}

function updateSpeedOutput() {
  elements.speedOutput.textContent = `${wordsPerMinute} WPM`;
}

function updateFontSizeOutput() {
  elements.fontSizeOutput.textContent = `${fontSize}px`;
}

function setControlState() {
  const disabled = tokens.length === 0;
  elements.playButton.disabled = disabled;
  elements.rewindButton.disabled = disabled;
  elements.forwardButton.disabled = disabled;
  elements.restartButton.disabled = disabled;
  elements.saveCloseButton.disabled = disabled;
  elements.previousSentenceButton.disabled = disabled || currentIndex === 0;
  elements.nextSentenceButton.disabled = disabled || currentIndex >= tokens.length - 1;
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

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
    } else {
      await document.documentElement.requestFullscreen();
    }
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
  if (!currentSessionId || !currentText || !tokens.length) return saveQueue;

  const snapshot = {
    id: currentSessionId,
    text: currentText,
    sourceTitle: currentSourceTitle,
    sourceUrl: currentSourceUrl,
    index: currentIndex,
    totalUnits: tokens.length,
    completed: currentIndex >= tokens.length - 1,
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
  const previousIds = Array.isArray(indexResult.readingSessionIndex)
    ? indexResult.readingSessionIndex
    : [];
  const orderedIds = [snapshot.id, ...previousIds.filter((id) => id !== snapshot.id)];
  const retainedIds = orderedIds.slice(0, MAX_SAVED_SESSIONS);
  const removedIds = orderedIds.slice(MAX_SAVED_SESSIONS);

  await chrome.storage.local.set({
    [storageKey]: snapshot,
    readingSessionIndex: retainedIds,
    lastSessionId: snapshot.id
  });

  if (removedIds.length) {
    await chrome.storage.local.remove(removedIds.map(sessionStorageKey));
  }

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
    sessionId: session.id || result.lastSessionId,
    startIndex: session.completed ? 0 : session.index,
    resumeSavedPosition: false
  });

  showMessage(session.completed
    ? "The last reading was complete, so it has restarted from the beginning."
    : `Resumed at unit ${(currentIndex + 1).toLocaleString()} of ${tokens.length.toLocaleString()}.`);
}

function handleKeyboard(event) {
  const isTyping = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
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
  } else if (event.key.toLowerCase() === "f") {
    event.preventDefault();
    toggleFullscreen();
  } else if (event.key === "Escape") {
    if (document.fullscreenElement) {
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

function sessionStorageKey(sessionId) {
  return `session:${sessionId}`;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
