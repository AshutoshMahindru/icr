# One Word Reader

A dependency-free Chrome extension that extracts the main article or uses selected text, then displays it one focused reading unit at a time.

## Version 0.2 features

- Click the extension on an article to extract its main readable content automatically.
- Select text and click the extension, or right-click **Speed-read selection**.
- Right-click a page and choose **Speed-read main article**.
- Move to the previous or next sentence using buttons or `Shift + Left/Right`.
- Adjust reading speed from 100 to 1,000 WPM.
- Adjust the display font from 32px to 112px.
- Enter and leave full-screen mode with the button or `F`.
- Automatically save reading position locally and resume the same article or pasted text later.
- Use **Save & close** to persist progress immediately.
- Resume the most recent reading from the paste panel.
- Treat dates, currencies, percentages, decimal values, times, and common numeric units as meaningful reading units.
- Apply longer display times to dates, numbers, punctuation, long units, and paragraph breaks.
- Keep a fixed focus letter to reduce eye movement.
- Remember speed and font-size preferences.

## Install locally

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this repository folder.
6. Pin **One Word Reader** from the Extensions menu.

After editing code, return to `chrome://extensions` and click the extension's reload button.

## Use it

### Automatically extract an article

1. Open an ordinary article page.
2. Click the **One Word Reader** toolbar icon.
3. If no text is selected, the extension identifies and extracts the main article automatically.
4. Press **Space** to start or pause.

### Read selected text

1. Select text on a webpage.
2. Right-click and choose **Speed-read selection**, or click the extension icon.

### Resume reading

Progress is saved automatically every few seconds, when playback pauses, when you navigate, and when you click **Save & close**. Opening the same article or loading the same pasted text resumes its saved position. The paste panel also provides **Resume last reading**.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Left / Right | Move 10 reading units |
| Shift + Left / Right | Previous or next sentence |
| Up / Down | Change speed by 25 WPM |
| F | Enter or leave full screen |
| R | Restart |
| Escape | Leave full screen, then close the reader |

## How article extraction works

The extension scores likely article containers such as `article`, `main`, and content-oriented sections. It rewards paragraph-rich, low-link-density content and removes navigation, adverts, social controls, related-content panels, forms, and other common page furniture before reading.

The extraction is intentionally local and dependency-free. Some highly dynamic or unusually structured sites may still require text selection or pasting.

## Saved-data behaviour

- Reading text and progress are stored only in `chrome.storage.local` on the current Chrome profile.
- The ten most recent reading sessions are retained.
- Removing the extension clears this data.
- No text or reading history is sent to a server.

## Development

No build step is required.

```bash
npm test
npm run check
```

## Publish to GitHub

```bash
git init
git add .
git commit -m "Build One Word Reader v0.2"
git branch -M main
gh repo create one-word-reader --public --source=. --remote=origin --push
```

## Create a release

The GitHub Actions release workflow tests the code and creates a downloadable extension ZIP whenever you push a version tag:

```bash
git tag v0.2.0
git push origin v0.2.0
```

## Current limitations

- Article extraction is heuristic rather than site-specific.
- The extension cannot run on protected browser pages such as `chrome://` pages.
- It does not yet support EPUB files or scanned PDFs.
- Saved reading sessions are local to the current Chrome profile.
- It is not yet packaged or signed for the Chrome Web Store.
