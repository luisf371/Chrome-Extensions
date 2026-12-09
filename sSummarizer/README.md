![sSummarizer Banner](./images/ss-marquee.png)

![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg) ![Language: JavaScript](https://img.shields.io/badge/Language-JavaScript-F7DF1E.svg) ![Version: 2.1](https://img.shields.io/badge/Version-2.1-green.svg)

🌍 **Supported Languages:** English, Spanish, French, Japanese, Portuguese (Brazil), Chinese (Simplified)

## The Problem with the Modern Web

The web is noisy. You click an article, 4,000 words. YouTubers include sponsor and filler content. Check a Reddit thread, 200+ nested comments.

sSummarizer cuts through the noise. One click turns any page into a clean, readable summary.

## Overview

sSummarizer is a lightweight, browser-native extension that runs entirely on your device. It uses a custom content extractor to identify the main body of text, video transcripts, or nested comment structures, then sends that context directly to your chosen AI provider for an accurate, high-quality summary.

## Key Features

*   **Multi-Platform Support**: Summarize web pages, news articles, YouTube videos and Shorts, and Reddit threads.
*   **Clickable YouTube Timestamps**: Time references like `[03:45]` jump the YouTube video straight to that moment, with optional 15-second transcript timestamp grouping to reduce token usage.
*   **AI Provider Choice**: Connect directly to OpenAI, Azure OpenAI, Anthropic Claude, Google Gemini, Groq, OpenRouter, Perplexity, or GLM, with separate saved API key and model settings per provider.
*   **Custom Slash Commands**: Create and save personalized shortcuts like `/tldr`, `/faq`, or `/bullets` and star one as your default command.
*   **Quick Slash Selection**: Choose from your saved commands to instantly generate the summary in your preferred style.
*   **Interactive Chat**: Keep the conversation going by asking follow-up questions in context.
*   **Local Summary History**: Caches the last 25 page summaries locally by URL so reopening a page shows the saved summary right away, with **Refresh** and **Clear History** controls.
*   **Keyboard Shortcut**: Press `Alt+Shift+S` (`Ctrl+Shift+S` on macOS) to summarize the active page, customizable in Chrome's extension shortcuts settings.
*   **Streaming Support**: Watch the summary write itself in real-time. Dropped or overloaded streams retry automatically and continue where they stopped.
*   **Context Menu**: Highlight any text on a page, right-click, and summarize just that selection using your starred default command.

## Quick Start

### Install from Chrome Web Store
1. Visit [sSummarizer on the Chrome Web Store](https://chromewebstore.google.com/detail/mfeinoceemlohofficjnlgdbfaomhhpj).
2. Click **Add to Chrome**.

### Manual Installation
```bash
# 1. Download this repository as a ZIP and extract it.
# 2. Open Chrome and navigate to:
chrome://extensions/
```
1. Enable **Developer mode** in the top right corner.
2. Click **Load unpacked** and select the extracted `sSummarizer` folder.
3. Open the extension **Options** and add your AI API key to get started.

## FAQ

**Q: What does the 's' in the name mean?**
A: It stands for simple. No bloat, no tracking, no ads—just a lightweight tool that does one thing well.

**Q: Do I need my own API key?**
A: Yes. We don't markup AI costs or act as a middleman. Grab a key from any supported provider and you're set. Many providers offer free tiers.

**Q: Does it work on YouTube?**
A: Yes! It automatically pulls the transcript from the current video and summarizes based on your prompt.

**Q: Can I change the summary style?**
A: Yes. Edit the global "System Prompt" in settings or use custom Slash Commands to instruct the AI exactly how to write your summary.

**Q: Is my browsing data private?**
A: Page content is sent only to the AI provider you configure, over HTTPS. The extension has no backend server, so the developer never receives your content, browsing data, or API key.

**Q: Can I ask follow-up questions after generating a summary?**
A: Yes! After the initial summary completes, you can continue the chat to ask follow-up questions, request deeper explanations, or clarify specific parts of the text.

## Permissions

sSummarizer minimally requests only the following browser permissions to function properly:
*   **activeTab**: To read the page you're currently viewing when you activate the extension
*   **scripting**: To inject our content extractor for complex sites like YouTube/Reddit
*   **storage**: To save your API keys and custom slash commands locally on your device
*   **contextMenus**: To add "Summarize selection" to your right-click menu
*   **Host access to the supported provider APIs** (OpenAI, Azure OpenAI, Anthropic, Gemini, Groq, OpenRouter, Perplexity, Z.ai): To send requests straight from your browser to the provider you choose

## Privacy

sSummarizer is designed with a privacy-first approach. It only accesses webpage content when you explicitly activate it to generate a summary. The extracted text is then sent over HTTPS to your configured AI provider's API, and to no one else. Your API key is stored locally in `chrome.storage.local`; note that this storage is not encrypted at rest, so it offers the same protection as other data saved in your browser profile. The key is sent only to the provider endpoint you configure, to authenticate your requests. The extension has no backend of its own, so it does not collect, store, transmit, or monetize your personal data, browsing history, or API keys.

## Development checks

From the repository root, run the offline regressions with Node.js 22 or newer:

```bash
node sSummarizer/tests/background.test.cjs
node sSummarizer/tests/content.test.cjs
node sSummarizer/tests/options.test.cjs
node sSummarizer/tests/scraper.test.cjs
```

These tests use Node built-ins with synthetic requests and browser boundaries. They need no packages, API keys, provider calls, or Chrome profile. The scoped GitHub Actions workflow also checks every runtime JavaScript file and parses the manifest and all six locale JSON files.

Streaming requests make up to three attempts (waits of 1 s, then 2 s, or a provider Retry-After of up to 10 s) on network drops, overloads, and other transient errors; bad requests, invalid keys, and context-length errors fail immediately. A request times out after 120 seconds without provider progress and is not retried.

The options connection test validates a complete non-streaming provider response within 30 seconds; it does not certify streaming. Source retrieval has a shared 15-second deadline and falls back to local page content when available.

## License

MIT License

## From the Maker

If this saves you time, consider starring the repo or checking out my other extensions at tekky.cc.
