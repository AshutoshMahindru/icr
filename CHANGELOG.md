# Changelog

## 0.4.0

- Added Focus, Context, and Document reader layouts.
- Added a 65/35 current-paragraph context view and an equal-split full-document view.
- Kept the active word or phrase at full visibility while reducing surrounding-text prominence during playback.
- Made the active sentence fully readable and strengthened surrounding context when playback is paused.
- Limited automatic context-pane movement to sentence changes and deliberate navigation.
- Saved the selected layout with reader preferences and individual reading sessions.
- Added the L keyboard shortcut to cycle layouts.
- Added context-boundary and layout-normalisation tests.

## 0.3.0

- Added local PDF text import for text-based PDFs, including common Flate, ASCIIHex, and ASCII85 streams.
- Added phrase-reading mode with configurable two-to-five-unit phrases that respect sentence and paragraph boundaries.
- Added automatic cloze-style comprehension checks and locally stored scores.
- Added reading history for up to 50 readings with resume, restart, delete, progress, mode, and comprehension information.
- Added website-specific extraction rules for Wikipedia, Medium, Substack, BBC, The Guardian, The New York Times, GitHub, MDN, and arXiv.
- Preserved reading position when switching between one-word and phrase modes.
- Expanded the automated test suite.

## 0.2.0

- Added automatic main-article extraction.
- Added previous- and next-sentence navigation.
- Added adjustable font size.
- Added full-screen mode.
- Added saved reading progress and resume support.
- Improved treatment of dates, times, currencies, percentages, and quantities.

## 0.1.0

- Initial one-word RSVP reader.
