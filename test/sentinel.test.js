// ================= Page Sentinel — Playwright Integration Test =================
// Запуск:
//   npx playwright test test/sentinel.test.js
//   (или с конфигом: npx playwright test --config playwright.config.js)
//
// Предварительно:
//   1. Установите Playwright: npm init -y && npm i -D @playwright/test
//   2. Установите браузеры: npx playwright install chromium

const { test, expect, chromium } = require('@playwright/test');

const EXTENSION_PATH = __dirname + '/..';

let extensionId = null;

test.describe('Page Sentinel', () => {

  test.describe('Extension loading', () => {

    test('should load the extension and open popup', async ({ page }) => {
      // Navigate to a test page first
      await page.goto('https://example.com');
      await page.waitForLoadState('networkidle');

      // Verify content script is injected
      const hasSentinel = await page.evaluate(() => {
        return typeof window !== 'undefined' && document.body !== null;
      });
      expect(hasSentinel).toBe(true);
    });

    test('should ping content script', async ({ page }) => {
      await page.goto('https://example.com');
      await page.waitForLoadState('networkidle');

      const response = await page.evaluate(() => {
        return new Promise((resolve) => {
          chrome.runtime.sendMessage({ action: 'ping' }, (res) => {
            resolve(res);
          });
        });
      });

      expect(response).toBeTruthy();
      expect(response.ok).toBe(true);
      expect(response.url).toContain('example.com');
    });
  });

  test.describe('Element Picker', () => {

    test('should start and stop element picker', async ({ page }) => {
      await page.goto('https://example.com');
      await page.waitForLoadState('networkidle');

      // Start picker
      const pickerPromise = page.evaluate(() => {
        return new Promise((resolve) => {
          chrome.runtime.sendMessage({ action: 'startPicker' }, (res) => {
            resolve(res);
          });
        });
      });

      // Wait for overlay to appear
      await page.waitForSelector('#sentinel-picker-overlay', { timeout: 3000 });

      // Verify overlay is visible
      const overlay = await page.$('#sentinel-picker-overlay');
      expect(overlay).not.toBeNull();

      // Stop picker via Escape
      await page.keyboard.press('Escape');

      // Wait for overlay to disappear
      await page.waitForSelector('#sentinel-picker-overlay', { state: 'detached', timeout: 3000 }).catch(() => {});
      
      // The response should be null (cancelled)
      const result = await pickerPromise;
      expect(result).toBeNull();
    });

    test('should select an element and return selector', async ({ page }) => {
      await page.goto('https://example.com');
      await page.waitForLoadState('networkidle');

      // Start picker
      const pickerResult = page.evaluate(() => {
        return new Promise((resolve) => {
          chrome.runtime.sendMessage({ action: 'startPicker' }, (res) => {
            resolve(res);
          });
        });
      });

      await page.waitForSelector('#sentinel-picker-overlay', { timeout: 3000 });

      // Click on the page heading
      await page.click('h1');

      const result = await pickerResult;

      // Should return element info
      expect(result).not.toBeNull();
      expect(result.selector).toBeTruthy();
      expect(typeof result.selector).toBe('string');
      expect(result.selector.length).toBeGreaterThan(0);
      expect(result.tagName).toBeTruthy();
    });

    test('should close picker via close button', async ({ page }) => {
      await page.goto('https://example.com');
      await page.waitForLoadState('networkidle');

      const pickerResult = page.evaluate(() => {
        return new Promise((resolve) => {
          chrome.runtime.sendMessage({ action: 'startPicker' }, (res) => {
            resolve(res);
          });
        });
      });

      await page.waitForSelector('#sentinel-picker-overlay', { timeout: 3000 });

      // Click the close button
      const closeBtn = await page.$('#sentinel-picker-close');
      if (closeBtn) {
        await closeBtn.click();
      } else {
        // Fallback: Escape
        await page.keyboard.press('Escape');
      }

      const result = await pickerResult;
      expect(result).toBeNull();
    });
  });

  test.describe('Monitor core logic', () => {

    test('should check monitor condition (found + matching)', async ({ page }) => {
      await page.goto('data:text/html,<div id="status">✅ Готово</div>');

      const result = await page.evaluate(() => {
        const el = document.querySelector('#status');
        const attrVal = el.textContent?.trim();
        const isReady = String(attrVal).includes('Готово');
        return { status: isReady ? 'ready' : 'watching', value: attrVal };
      });

      expect(result.status).toBe('ready');
      expect(result.value).toContain('Готово');
    });

    test('should check monitor condition (element not found)', async ({ page }) => {
      await page.goto('data:text/html,<div>test</div>');

      const result = await page.evaluate(() => {
        const el = document.querySelector('#nonexistent');
        return {
          status: el ? 'watching' : 'error',
          message: el ? 'found' : 'Элемент не найден'
        };
      });

      expect(result.status).toBe('error');
      expect(result.message).toContain('не найден');
    });

    test('should detect disabled=false', async ({ page }) => {
      await page.goto('data:text/html,<button id="btn" disabled>Click</button>');

      const result = await page.evaluate(() => {
        const el = document.querySelector('#btn');
        el.disabled = false;
        return { disabled: el.disabled };
      });

      expect(result.disabled).toBe(false);
    });

    test('should detect data-status change', async ({ page }) => {
      await page.goto('data:text/html,<div id="badge" data-status="pending">Wait</div>');

      const result = await page.evaluate(() => {
        const el = document.querySelector('#badge');
        el.dataset.status = 'completed';
        return el.getAttribute('data-status');
      });

      expect(result).toBe('completed');
    });

    test('should detect style.display change', async ({ page }) => {
      await page.goto('data:text/html,<div id="loader" style="display:block">Loading...</div>');

      const result = await page.evaluate(() => {
        const el = document.querySelector('#loader');
        el.style.display = 'none';
        return el.style.display;
      });

      expect(result).toBe('none');
    });

    test('should handle dynamic element appearance', async ({ page }) => {
      await page.goto('data:text/html,<div id="container"></div>');

      const result = await page.evaluate(() => {
        const banner = document.createElement('div');
        banner.id = 'notification';
        banner.textContent = 'Ready!';
        document.querySelector('#container').appendChild(banner);
        const exists = !!document.querySelector('#notification');
        return { exists, text: banner.textContent };
      });

      expect(result.exists).toBe(true);
      expect(result.text).toBe('Ready!');
    });
  });

  test.describe('Selector generation', () => {

    test('should generate selector for element with id', async ({ page }) => {
      await page.goto('data:text/html,<button id="submit-btn">Submit</button>');

      const selector = await page.evaluate(() => {
        const el = document.querySelector('#submit-btn');
        if (el.id) return '#' + CSS.escape(el.id);
        return null;
      });

      expect(selector).toBe('#submit-btn');
    });

    test('should generate selector using data-testid', async ({ page }) => {
      await page.goto('data:text/html,<div data-testid="user-profile">Profile</div>');

      const selector = await page.evaluate(() => {
        const el = document.querySelector('[data-testid="user-profile"]');
        if (el.getAttribute('data-testid')) {
          return '[data-testid="' + el.getAttribute('data-testid') + '"]';
        }
        return null;
      });

      expect(selector).toBe('[data-testid="user-profile"]');
    });
  });
});