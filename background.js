const MENU_ID = "one-word-reader-selection";
const MAX_TEXT_LENGTH = 250_000;

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID,
      title: "Speed-read selection",
      contexts: ["selection"]
    });
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== MENU_ID) return;

  await openReader({
    text: info.selectionText || "",
    sourceTitle: tab?.title || "Selected text",
    sourceUrl: tab?.url || ""
  });
});

chrome.action.onClicked.addListener(async (tab) => {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => window.getSelection?.().toString().trim() || ""
    });

    const text = results?.[0]?.result || "";
    await openReader({
      text,
      sourceTitle: tab.title || "Selected text",
      sourceUrl: tab.url || "",
      message: text ? "" : "Select text on the page, then click the extension again—or paste text below."
    });
  } catch (error) {
    console.error("Could not read the current selection:", error);
    await openReader({
      text: "",
      sourceTitle: "One Word Reader",
      sourceUrl: "",
      message: "This browser page does not allow extensions to read selections. Paste text below instead."
    });
  }
});

async function openReader({ text, sourceTitle, sourceUrl, message = "" }) {
  const cleanedText = String(text || "").trim();
  const wasTrimmed = cleanedText.length > MAX_TEXT_LENGTH;
  const readerId = crypto.randomUUID();
  const storageKey = `reader:${readerId}`;

  await chrome.storage.local.set({
    [storageKey]: {
      text: cleanedText.slice(0, MAX_TEXT_LENGTH),
      sourceTitle,
      sourceUrl,
      message: wasTrimmed
        ? `The selection was trimmed to ${MAX_TEXT_LENGTH.toLocaleString()} characters for this first version.`
        : message,
      createdAt: Date.now()
    }
  });

  const readerUrl = new URL(chrome.runtime.getURL("reader.html"));
  readerUrl.searchParams.set("id", readerId);

  await chrome.windows.create({
    url: readerUrl.toString(),
    type: "popup",
    width: 920,
    height: 560,
    focused: true
  });
}
