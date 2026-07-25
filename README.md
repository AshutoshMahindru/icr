# One Word Reader

A dependency-free Chrome extension that displays selected text one word at a time in a focused reader window.

## Version 0.1 features

- Select text on a webpage and right-click **Speed-read selection**.
- Click the extension toolbar icon after selecting text.
- Paste text directly into the reader.
- Play, pause, rewind, fast-forward, and restart.
- Adjustable speed from 100 to 1,000 words per minute.
- Longer pauses after punctuation and paragraph breaks.
- Fixed focus letter to reduce eye movement.
- Remembers the preferred reading speed.

## Install locally

1. Download or clone this repository.
2. Open `chrome://extensions` in Chrome.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select this repository folder.
6. Pin **One Word Reader** from the Extensions menu.

After editing code, return to `chrome://extensions` and click the extension's reload button.

## Use it

1. Select text on an ordinary webpage.
2. Right-click the selection.
3. Choose **Speed-read selection**.
4. Press **Space** to play or pause.

You can also select text and click the extension toolbar icon.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Space | Play or pause |
| Left / Right | Move 10 words |
| Up / Down | Change speed by 25 WPM |
| R | Restart |
| Escape | Close the reader window |

## Development

No build step is required.

```bash
npm test
npm run check
```

## Publish to your GitHub account

```bash
git init
git add .
git commit -m "Build first One Word Reader version"
git branch -M main
gh repo create one-word-reader --public --source=. --remote=origin --push
```

If you do not use GitHub CLI, create an empty repository on GitHub and follow the commands GitHub shows under **push an existing repository from the command line**.

## Create a release

The included GitHub Actions workflow creates a downloadable extension ZIP whenever you push a version tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

The ZIP will appear under the repository's **Releases** section.

## Current limitations

- Reads selected or pasted text only; article extraction is not included yet.
- Does not yet support EPUB files or scanned PDFs.
- The reader stores launch text briefly in extension local storage, then removes it after loading.
- Not yet packaged or signed for the Chrome Web Store.

## Suggested next release

Version 0.2 should add main-article extraction, sentence navigation, font-size controls, and saved reading position.
