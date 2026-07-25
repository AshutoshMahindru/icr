import {
  delayForToken,
  estimateRemainingSeconds,
  formatDuration,
  splitTokenAtFocus,
  tokenize
} from "./reader-core.js";

const elements = {
  sourceLabel: document.querySelector("#sourceLabel"),
  messageBanner: document.querySelector("#messageBanner"),
  inputPanel: document.querySelector("#inputPanel"),
  textInput: document.querySelector("#textInput"),
  startTextButton: document.querySelector("#startTextButton"),
  cancelInputButton: document.querySelector("#cancelInputButton"),
  pasteToggleButton: document.querySelector("#pasteToggleButton"),
  wordBefore: document.querySelector("#wordBefore"),
  wordFocus: document.querySelector("#wordFocus"),
  wordAfter: document.querySelector("#wordAfter"),
  progressBar: document.querySelector("#progressBar"),
  wordCount: document.querySelector("#wordCount"),
  timeRemaining: document.querySelector("#timeRemaining"),
  rewindButton: document.querySelector("#rewindButton"),
  playButton: document.querySelector("#playButton"),
  forwardButton: document.querySelector("#forwardButton"),
  restartButton: document.querySelector("#restartButton"),
  speedRange: document.querySelector("#speedRange"),
  speedOutput: document.querySelector("#speedOutput")
};

let tokens = [];
let currentIndex = 0;
let isPlaying = false;
let playbackTimer = null;
let wordsPerMinute = 300;

await initialise();

async function initialise() {
  const saved = await chrome.storage.local.get({ wordsPerMinute: 300 });
  wordsPerMinute = Number(saved.wordsPerMinute) || 300;
  elements.speedRange.value = String(wordsPerMinute);
  updateSpeedOutput();

  const readerId = new URLSearchParams(window.location.search).get("id");
  let payload = null;

  if (readerId) {
    const storageKey = `reader:${readerId}`;
    const result = await chrome.storage.local.get(storageKey);
    payload = result[storageKey] || null;
    await chrome.storage.local.remove(storageKey);
  }

  bindEvents();

  if (payload?.message) showMessage(payload.message);
  if (payload?.sourceTitle) elements.sourceLabel.textContent = payload.sourceTitle;

  if (payload?.text) {
    loadText(payload.text);
  } else {
    showInputPanel(true);
    setControlState();
  }
}

function bindEvents() {
  elements.playButton.addEventListener("click", togglePlayback);
  elements.rewindButton.addEventListener("click", () => jumpBy(-10));
  elements.forwardButton.addEventListener("click", () => jumpBy(10));
  elements.restartButton.addEventListener("click", restart);

  elements.speedRange.addEventListener("input", () => {
    wordsPerMinute = Number(elements.speedRange.value);
    updateSpeedOutput();
    renderProgress();
    chrome.storage.local.set({ wordsPerMinute });

    if (isPlaying) scheduleNextWord();
  });

  elements.pasteToggleButton.addEventListener("click", () => {
    pause();
    showInputPanel(true);
  });

  elements.cancelInputButton.addEventListener("click", () => {
    showInputPanel(false);
  });

  elements.startTextButton.addEventListener("click", () => {
    const text = elements.textInput.value.trim();
    if (!text) {
      showMessage("Paste some text before starting.");
      elements.textInput.focus();
      return;
    }

    elements.sourceLabel.textContent = "Pasted text";
    hideMessage();
    loadText(text);
    showInputPanel(false);
  });

  document.addEventListener("keydown", handleKeyboard);
}

function loadText(text) {
  pause();
  tokens = tokenize(text);
  currentIndex = 0;
  renderWord();
  renderProgress();
  setControlState();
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
  if (currentIndex >= tokens.length - 1) currentIndex = 0;

  isPlaying = true;
  elements.playButton.textContent = "Pause";
  scheduleNextWord();
}

function pause() {
  isPlaying = false;
  elements.playButton.textContent = "Play";
  clearTimeout(playbackTimer);
  playbackTimer = null;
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
    scheduleNextWord();
  }, delayForToken(tokens, currentIndex, wordsPerMinute));
}

function jumpBy(amount) {
  if (!tokens.length) return;
  currentIndex = clamp(currentIndex + amount, 0, tokens.length - 1);
  renderWord();
  renderProgress();
  if (isPlaying) scheduleNextWord();
}

function restart() {
  if (!tokens.length) return;
  currentIndex = 0;
  renderWord();
  renderProgress();
  if (isPlaying) scheduleNextWord();
}

function renderWord() {
  if (!tokens.length) {
    elements.wordBefore.textContent = "";
    elements.wordFocus.textContent = "—";
    elements.wordAfter.textContent = "";
    return;
  }

  const { before, focus, after } = splitTokenAtFocus(tokens[currentIndex].raw);
  elements.wordBefore.textContent = before;
  elements.wordFocus.textContent = focus;
  elements.wordAfter.textContent = after;
}

function renderProgress() {
  const total = tokens.length;
  const current = total ? currentIndex + 1 : 0;
  elements.progressBar.max = Math.max(1, total);
  elements.progressBar.value = current;
  elements.wordCount.textContent = `${current.toLocaleString()} / ${total.toLocaleString()}`;

  const seconds = estimateRemainingSeconds(tokens, currentIndex, wordsPerMinute);
  elements.timeRemaining.textContent = `${formatDuration(seconds)} remaining`;
}

function updateSpeedOutput() {
  elements.speedOutput.textContent = `${wordsPerMinute} WPM`;
}

function setControlState() {
  const disabled = tokens.length === 0;
  elements.playButton.disabled = disabled;
  elements.rewindButton.disabled = disabled;
  elements.forwardButton.disabled = disabled;
  elements.restartButton.disabled = disabled;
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

function handleKeyboard(event) {
  const isTyping = event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement;
  if (isTyping && event.key !== "Escape") return;

  if (event.code === "Space") {
    event.preventDefault();
    togglePlayback();
  } else if (event.key === "ArrowLeft") {
    event.preventDefault();
    jumpBy(-10);
  } else if (event.key === "ArrowRight") {
    event.preventDefault();
    jumpBy(10);
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    adjustSpeed(25);
  } else if (event.key === "ArrowDown") {
    event.preventDefault();
    adjustSpeed(-25);
  } else if (event.key.toLowerCase() === "r") {
    event.preventDefault();
    restart();
  } else if (event.key === "Escape") {
    window.close();
  }
}

function adjustSpeed(amount) {
  wordsPerMinute = clamp(wordsPerMinute + amount, 100, 1000);
  elements.speedRange.value = String(wordsPerMinute);
  updateSpeedOutput();
  renderProgress();
  chrome.storage.local.set({ wordsPerMinute });
  if (isPlaying) scheduleNextWord();
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}
