# ICR

ICR is a Manifest V3 browser extension that presents reading content at a fixed visual point. It can display either one reading unit or a short phrase at a time.

## Features

- Read selected webpage text.
- Extract the main article automatically.
- Apply tailored extraction rules on supported websites.
- Import embedded text from local PDF files.
- Switch between one-word and phrase-reading modes.
- Choose Focus, Context, or Document visual layouts.
- Reveal sentence and paragraph context more strongly when playback is paused.
- Adjust speed from 100 to 1,000 words per minute.
- Adjust display font size.
- Navigate by ten units or by sentence.
- Use full-screen mode.
- Save reading progress automatically.
- Resume, restart, and delete items from reading history.
- Take automatic comprehension checks and retain scores locally.
- Preserve dates, times, currencies, percentages, and quantities as meaningful reading units.

## Install locally

1. Download and unzip the extension package.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Choose the unzipped `icr` folder.

## Use ICR

### Webpages

Select text and use **ICR: Read selection**, or click the ICR toolbar icon to extract the main article. Supported sites use a tailored extraction rule; other sites use the generic article extractor.

### PDFs

Open ICR and select **Open PDF**, then choose a local `.pdf` file. Import runs locally. This version supports text-based PDFs; image-only or scanned PDFs require OCR and are reported as unsupported.

You can also select text in a PDF and use the **ICR: Read selection** context-menu command where the browser exposes selected PDF text.

### Visual context layouts

Choose a layout from the reader settings:

- **Focus:** the original distraction-minimised RSVP reader.
- **Context:** a 65/35 split showing the RSVP display beside the current paragraph.
- **Document:** an equal split showing the RSVP display beside the full text.

During playback, the context pane keeps the active word or phrase at full visibility, the active sentence subdued, and surrounding text faint. Pausing makes the active sentence fully readable and strengthens the rest of the paragraph or document. The pane recentres only when the sentence changes or the user navigates manually. Press **L** to cycle layouts.

### Phrase mode

Choose **Phrase** under Reading mode and select a maximum phrase size from two to five units. ICR avoids joining content across sentence or paragraph boundaries.

### Comprehension and history

Select **Comprehension** to take an automatically generated cloze check. Select **History** to view saved readings, completion percentage, reading mode, and the latest comprehension score.

## Keyboard controls

| Action | Shortcut |
|---|---|
| Play or pause | Space |
| Back or forward 10 units | Left / Right |
| Previous or next sentence | Shift + Left / Right |
| Increase or decrease speed | Up / Down |
| Restart | R |
| Cycle Focus, Context, and Document layouts | L |
| Toggle full screen | F |
| Close panel, full screen, or reader | Escape |

## Development

```bash
npm test
npm run check
```

The repository has no runtime package dependencies. All reading data, history, settings, and comprehension results are stored in `chrome.storage.local` within the current browser profile.

## Release

```bash
git tag v0.4.0
git push origin v0.4.0
```

The included GitHub Actions workflow validates the code and publishes `icr-extension-v0.4.0.zip` as a GitHub release asset.

## PDF limitations

ICR extracts embedded PDF text and supports common stream encodings. It does not currently perform OCR, open password-protected PDFs, or guarantee correct reading order for every complex multi-column PDF.

## Privacy

ICR does not send article, PDF, history, progress, or comprehension data to an external service.
