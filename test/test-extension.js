// ================= Page Sentinel — Integration Test Suite =================
// Загрузите test-page.html в браузере, затем откройте консоль DevTools и выполните:
//   1. Убедитесь что расширение загружено: chrome.runtime?.id
//   2. Вставьте этот скрипт в консоль на test-page.html
//
// Или используйте: node test/test-extension.js (если установлен Puppeteer)

const TESTS = [];

let passed = 0;
let failed = 0;

function test(name, fn) {
  TESTS.push({ name, fn });
}

function assert(condition, msg) {
  if (!condition) throw new Error('Assertion failed: ' + msg);
}

function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}. ${msg || ''}`);
  }
}

// ================= TESTS =================

// --- safeQuery ---
test('safeQuery: существующий элемент по ID', () => {
  const S = window.__sentinel;
  const el = S.safeQuery('#btn-submit');
  assert(el instanceof HTMLElement, 'Элемент не найден');
  assertEqual(el.id, 'btn-submit', 'ID не совпадает');
});

test('safeQuery: несуществующий элемент', () => {
  const S = window.__sentinel;
  const el = S.safeQuery('#nonexistent-element-12345');
  assert(el === null, 'Должен вернуть null');
});

test('safeQuery: некорректный селектор', () => {
  const S = window.__sentinel;
  const el = S.safeQuery('%%%invalid');
  assert(el === null, 'Должен вернуть null при некорректном селекторе');
});

// --- getAttrValue ---
test('getAttrValue: textContent', () => {
  const S = window.__sentinel;
  const el = document.querySelector('#status-text');
  const val = S.getAttrValue(el, 'textContent');
  assert(typeof val === 'string', 'textContent должен быть строкой');
  assert(val.includes('обработке') || val.includes('Готово'), 'Неверное содержимое');
});

test('getAttrValue: disabled (boolean)', () => {
  const S = window.__sentinel;
  const el = document.querySelector('#btn-submit');
  const val = S.getAttrValue(el, 'disabled');
  assert(typeof val === 'boolean', 'disabled должен быть boolean');
});

test('getAttrValue: data-*', () => {
  const S = window.__sentinel;
  const el = document.querySelector('#status-badge');
  const val = S.getAttrValue(el, 'data-status');
  assert(['pending', 'completed'].includes(val), 'data-status должен быть pending или completed');
});

test('getAttrValue: style.*', () => {
  const S = window.__sentinel;
  const loader = document.querySelector('#loader-container');
  const val = S.getAttrValue(loader, 'style.display');
  assert(typeof val === 'string' || val === undefined, 'style.display должен быть строкой');
});

// --- evaluateCondition ---
test('evaluateCondition: equals', () => {
  const S = window.__sentinel;
  assert(S.evaluateCondition('ready', 'equals', 'ready') === true);
  assert(S.evaluateCondition('ready', 'equals', 'done') === false);
});

test('evaluateCondition: contains', () => {
  const S = window.__sentinel;
  assert(S.evaluateCondition('Ответ готов', 'contains', 'готов') === true);
  assert(S.evaluateCondition('Ответ готов', 'contains', 'ошибка') === false);
});

test('evaluateCondition: exists', () => {
  const S = window.__sentinel;
  assert(S.evaluateCondition('some value', 'exists') === true);
  assert(S.evaluateCondition('', 'exists') === false);
  assert(S.evaluateCondition(undefined, 'exists') === false);
});

test('evaluateCondition: notExists', () => {
  const S = window.__sentinel;
  assert(S.evaluateCondition(undefined, 'notExists') === true);
  assert(S.evaluateCondition('', 'notExists') === true);
  assert(S.evaluateCondition('value', 'notExists') === false);
});

test('evaluateCondition: regex', () => {
  const S = window.__sentinel;
  assert(S.evaluateCondition('Ready 2024', 'regex', 'Ready \\d{4}') === true);
  assert(S.evaluateCondition('Ready', 'regex', '^Ready$') === true);
  assert(S.evaluateCondition('Not Ready', 'regex', '^Ready$') === false);
});

test('evaluateCondition: startsWith / endsWith', () => {
  const S = window.__sentinel;
  assert(S.evaluateCondition('Hello World', 'startsWith', 'Hello') === true);
  assert(S.evaluateCondition('Hello World', 'endsWith', 'World') === true);
  assert(S.evaluateCondition('Hello World', 'startsWith', 'World') === false);
});

// --- checkMonitor ---
test('checkMonitor: элемент найден, условие выполнено', () => {
  const S = window.__sentinel;
  const el = document.querySelector('#status-text');
  const originalText = el.textContent;
  el.textContent = '✅ Готово!';
  const result = S.checkMonitor({
    selector: '#status-text',
    attribute: 'textContent',
    operator: 'contains',
    expectedValue: 'Готово'
  });
  assertEqual(result.status, 'ready', 'Статус должен быть ready');
  assert(result.value.includes('Готово'), 'Значение должно содержать "Готово"');
  el.textContent = originalText;
});

test('checkMonitor: элемент найден, условие НЕ выполнено', () => {
  const S = window.__sentinel;
  const result = S.checkMonitor({
    selector: '#status-text',
    attribute: 'textContent',
    operator: 'contains',
    expectedValue: 'НЕСУЩЕСТВУЮЩИЙ_ТЕКСТ_12345'
  });
  assertEqual(result.status, 'watching', 'Статус должен быть watching');
});

test('checkMonitor: элемент не найден', () => {
  const S = window.__sentinel;
  const result = S.checkMonitor({
    selector: '#nonexistent-12345',
    attribute: 'textContent',
    operator: 'contains',
    expectedValue: 'test'
  });
  assertEqual(result.status, 'error', 'Статус должен быть error');
  assert(result.message.includes('не найден'), 'Сообщение должно быть об ошибке');
});

test('checkMonitor: notExists — элемент не найден (успех)', () => {
  const S = window.__sentinel;
  const result = S.checkMonitor({
    selector: '#element-that-does-not-exist-999',
    attribute: 'textContent',
    operator: 'notExists',
    expectedValue: ''
  });
  assertEqual(result.status, 'ready', 'notExists без элемента = ready');
});

test('checkMonitor: disabled=false (кнопка активна)', () => {
  const S = window.__sentinel;
  const btn = document.querySelector('#btn-submit');
  const original = btn.disabled;
  btn.disabled = false;
  const result = S.checkMonitor({
    selector: '#btn-submit',
    attribute: 'disabled',
    operator: 'equals',
    expectedValue: 'false'
  });
  assertEqual(result.status, 'ready', 'disabled = false = готово');
  btn.disabled = original;
});

// --- generateSelector ---
test('generateSelector: по ID', () => {
  const S = window.__sentinel;
  const el = document.querySelector('#btn-submit');
  const selector = S.generateSelector(el);
  assertEqual(selector, '#btn-submit', 'Селектор должен быть по ID');
});

test('generateSelector: по data-status', () => {
  const S = window.__sentinel;
  const el = document.querySelector('[data-status]');
  const selector = S.generateSelector(el);
  assert(selector.includes('#status-badge') || selector.includes('[data-status'),
    'Селектор должен содержать ID или data-атрибут');
});

// ================= RUNNER =================

async function runAllTests() {
  if (!window.__sentinel) {
    console.log('%c❌ window.__sentinel не найден. Убедитесь что test-page.html открыт и CONFIG.DEBUG=true', 'color:red;font-size:14px');
    console.log('%c💡 Временно включите DEBUG в config.js или выполните: window.SENTINEL_CONFIG.DEBUG = true', 'font-size:13px');
    return;
  }

  console.log('%c🧪 Page Sentinel Test Suite', 'font-size:18px;font-weight:bold');
  console.log(`%cЗапуск ${TESTS.length} тестов...\n`, 'font-size:14px');

  for (const t of TESTS) {
    try {
      await t.fn();
      console.log(`%c  ✅ ${t.name}`, 'color:green');
      passed++;
    } catch (e) {
      console.log(`%c  ❌ ${t.name}`, 'color:red');
      console.log(`     ${e.message}`);
      failed++;
    }
  }

  console.log(`\n%cРезультат: ${passed}/${TESTS.length} пройдено, ${failed} ошибок`,
    failed === 0 ? 'color:green;font-size:16px;font-weight:bold' : 'color:red;font-size:16px;font-weight:bold');

  if (failed === 0) {
    console.log('%c🎉 Все тесты пройдены!', 'color:green;font-size:14px');
  } else {
    console.log(`%c⚠️ ${failed} тестов не пройдено`, 'color:red;font-size:14px');
  }
}

// Экспортируем в глобальную область для консоли
window.__sentinelTests = { runAllTests, TESTS };

console.log('%c📋 Page Sentinel тесты загружены. Запустите: __sentinelTests.runAllTests()',
  'font-size:13px;background:#1e293b;color:white;padding:8px;border-radius:4px');