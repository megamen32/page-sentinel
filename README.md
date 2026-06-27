# Page Sentinel — Status Monitor

> Russian documentation: [README.ru.md](README.ru.md)

A Chrome extension for monitoring page elements and getting browser or Telegram notifications when a condition becomes true.

![Page Sentinel dashboard](assets/screenshot.png)

Page Sentinel is useful when you need to wait for something on a web page: an AI response to finish, a button to become enabled, a status text to change, a loader to disappear, or any other DOM-based condition.

## Features

- Monitor elements on any web page.
- Visual element picker for building selectors.
- Supports CSS selectors, XPath, element IDs, `querySelector`, and custom JavaScript checks.
- Track text, attributes, classes, visibility-related styles, and element existence.
- Browser notifications when a monitored condition is ready.
- Optional Telegram notifications.
- Import/export rules as JSON.
- Dashboard popup for managing monitors.
- Settings page for notification and sync options.

## Example rules

| Use case | Attribute | Operator | Expected value |
| --- | --- | --- | --- |
| AI finished responding | `textContent` | `contains` | `Done` |
| Button became clickable | `disabled` | `equals` | `false` |
| Loader disappeared | `textContent` | `notExists` | empty |
| Status changed | `data-status` | `equals` | `ready` |

## Installation

1. Open `chrome://extensions/`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this project folder.
5. Open the extension popup and add your first monitor.

## Telegram setup

Telegram notifications are optional. Create a bot with BotFather, enter the bot token and chat ID in the settings page, then send a test notification.

The token and chat ID are stored in Chrome extension storage on your browser profile. Do not share exported settings publicly if they contain private Telegram credentials.

## Project structure

```text
page-sentinel/
├── manifest.json
├── config.js
├── content.js
├── content.css
├── background.js
├── dashboard/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── settings/
│   ├── index.html
│   ├── styles.css
│   └── app.js
├── test/
└── icons/
```

## Development

The extension has no build step. Edit the files, then reload the unpacked extension from `chrome://extensions/`.

For debugging, set `DEBUG` in `config.js` and inspect the target page with DevTools.

## Privacy

Page Sentinel does not include external analytics. Rules and settings are stored in Chrome extension storage. Telegram notifications are sent only when you enable Telegram and configure your own bot credentials.

## License

MIT
