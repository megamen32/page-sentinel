// ================= PAGE SENTINEL — CONTENT SCRIPT =================
(() => {
  'use strict';
  
  // Ждём конфиг (может быть загружен позже)
  const getConfig = () => window.SENTINEL_CONFIG || {};
  
  // ================= STATE =================
  let monitors = [];
  let intervals = new Map();
  let isPickerActive = false;
  let pickerOverlay = null;
  let pickerHoverHandler = null;
  let pickerClickHandler = null;
  let pickerEscapeHandler = null;
  
  // ================= UTILS =================
  const log = (...args) => {
    if (getConfig().DEBUG) console.log('👁 [Sentinel]', ...args);
  };
  
  const safeQuery = (selector) => {
    try {
      return document.querySelector(selector);
    } catch (e) {
      log('❌ Invalid selector:', selector, e);
      return null;
    }
  };

  // ===== MULTI-TYPE SELECTOR RESOLVER =====
  const resolveSelector = (selector, selectorType = 'css') => {
    try {
      switch (selectorType) {
        case 'css':
          return document.querySelector(selector);
        
        case 'xpath': {
          const result = document.evaluate(
            selector,
            document,
            null,
            XPathResult.FIRST_ORDERED_NODE_TYPE,
            null
          );
          return result.singleNodeValue;
        }
        
        case 'getElementById': {
          // Remove # if present
          const id = selector.replace(/^#/, '');
          return document.getElementById(id);
        }
        
        case 'querySelector':
          return document.querySelector(selector);
        
        default:
          return document.querySelector(selector);
      }
    } catch (e) {
      log('❌ Selector error:', selectorType, selector, e);
      return null;
    }
  };

  const extractElementInfo = (el) => {
    if (!el) return null;
    const attrs = {};
    ['id', 'class', 'role', 'aria-label', 'data-testid', 'data-status'].forEach(attr => {
      const val = el.getAttribute(attr);
      if (val) attrs[attr] = val;
    });
    return {
      tagName: el.tagName.toLowerCase(),
      text: (el.textContent?.trim() || '').slice(0, 150),
      className: el.className || '',
      attributes: attrs
    };
  };
  
  const getAttrValue = (el, attrName) => {
    if (!el) return undefined;
    
    if (attrName === 'textContent') return el.textContent?.trim();
    if (attrName === 'innerText') return el.innerText?.trim();
    if (attrName === 'className') return el.className;
    if (attrName.startsWith('data-')) return el.getAttribute(attrName);
    if (attrName.startsWith('style.')) {
      const styleProp = attrName.split('.')[1];
      return el.style?.[styleProp];
    }
    if (['disabled', 'checked', 'selected'].includes(attrName)) {
      return el[attrName];
    }
    return el.getAttribute(attrName);
  };
  
  const evaluateCondition = (value, operator, expectedValue) => {
    if (value === undefined) return false;
    
    switch (operator) {
      case 'equals': return String(value) === String(expectedValue);
      case 'contains': return String(value).includes(String(expectedValue));
      case 'startsWith': return String(value).startsWith(String(expectedValue));
      case 'endsWith': return String(value).endsWith(String(expectedValue));
      case 'regex':
        try {
          const regex = new RegExp(expectedValue);
          return regex.test(String(value));
        } catch { return false; }
      case 'notEquals': return String(value) !== String(expectedValue);
      case 'exists': return value !== null && value !== undefined && value !== '';
      case 'notExists': return value === null || value === undefined || value === '';
      default: return false;
    }
  };
  
// ================= URL MATCHING =================
const matchUrlPattern = (url, pattern) => {
  if (!pattern) return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  try {
    return new RegExp('^' + escaped + '$', 'i').test(url);
  } catch {
    return false;
  }
};

const shouldMonitorRun = (monitor) => {
  const scope = monitor.scope || 'all';
  if (scope === 'all' || !monitor.url) return true;
  const matches = matchUrlPattern(location.href, monitor.url);
  return scope === 'match' ? matches : !matches;
};

// ================= MONITOR CORE =================
const checkMonitor = (monitor) => {
    // ===== JS MODE =====
    if (monitor.selectorMode === 'js') {
      try {
        // Compile selector function
        const selectorFn = new Function(monitor.selectorCode);
        const el = selectorFn();
        
        if (!el) {
          return { status: 'error', value: null, message: 'Селектор вернул null' };
        }
        
        // Check if custom check function provided
        if (monitor.checkCode) {
          try {
            const checkFn = new Function('el', monitor.checkCode);
            const result = checkFn(el);
            
            if (typeof result === 'boolean') {
              return {
                status: result ? 'ready' : 'watching',
                value: result.toString(),
                message: result ? 'Условие выполнено ✓' : 'Ожидание...'
              };
            } else {
              // If not boolean, treat truthy/falsy
              const isReady = !!result;
              return {
                status: isReady ? 'ready' : 'watching',
                value: String(result),
                message: isReady ? 'Условие выполнено ✓' : 'Ожидание...'
              };
            }
          } catch (e) {
            log('❌ Check function error:', e);
            return { status: 'error', value: null, message: 'Ошибка в функции проверки: ' + e.message };
          }
        } else {
          // Default check: element exists
          return {
            status: 'ready',
            value: 'Элемент найден',
            message: 'Условие выполнено ✓'
          };
        }
      } catch (e) {
        log('❌ Selector function error:', e);
        return { status: 'error', value: null, message: 'Ошибка в функции селектора: ' + e.message };
      }
    }
    
    // ===== UI MODE =====
    const selectorType = monitor.selectorType || 'css';
    const el = resolveSelector(monitor.selector, selectorType);
    
    if (!el) {
      if (monitor.operator === 'notExists') {
        return { status: 'ready', value: null, message: 'Элемент не найден (как и ожидалось)' };
      }
      return { status: 'error', value: null, message: 'Элемент не найден' };
    }
    
    if (monitor.operator === 'notExists') {
      return { status: 'watching', value: getAttrValue(el, monitor.attribute), message: 'Элемент существует' };
    }
    
    const currentValue = getAttrValue(el, monitor.attribute);
    const isReady = evaluateCondition(currentValue, monitor.operator, monitor.expectedValue);
    
    return {
      status: isReady ? 'ready' : 'watching',
      value: currentValue,
      message: isReady ? 'Условие выполнено ✓' : 'Ожидание...'
    };
  };
  
  const startMonitoring = (monitor) => {
    if (intervals.has(monitor.id)) return;
    
    log('▶ Start monitoring:', monitor.name);
    
    // ===== SETUP INTERVAL (fallback) =====
    const interval = setInterval(() => {
      const result = checkMonitor(monitor);
      
      // Отправляем результат в background для уведомлений
      chrome.runtime.sendMessage({
        action: 'monitorUpdate',
        monitorId: monitor.id,
        ...result,
        timestamp: Date.now()
      }).catch(() => {}); // Игнорируем ошибки, если background недоступен
      
      // Если статус "ready" и одноразовый — останавливаем
      if (result.status === 'ready' && monitor.once) {
        stopMonitoring(monitor.id);
      }
    }, monitor.checkInterval || getConfig().CHECK_INTERVAL_DEFAULT);
    
    intervals.set(monitor.id, interval);

    // ===== SETUP MUTATION OBSERVER (if enabled) =====
    const mutationConfig = monitor.mutationObserver;
    if (mutationConfig && (mutationConfig.childList || mutationConfig.attributes || mutationConfig.characterData)) {
      try {
        let targetEl = null;
        
        if (monitor.selectorMode === 'js') {
          // JS Mode: call selector function
          try {
            const selectorFn = new Function(monitor.selectorCode);
            targetEl = selectorFn();
          } catch (e) {
            log('❌ MutationObserver: Error executing selector function:', e);
          }
        } else {
          // UI Mode: use resolveSelector
          const selectorType = monitor.selectorType || 'css';
          targetEl = resolveSelector(monitor.selector, selectorType);
        }
        
        if (targetEl) {
          const mutationObserver = new MutationObserver(() => {
            // При изменении сразу проверяем, не нужно ждать интервала
            const result = checkMonitor(monitor);
            chrome.runtime.sendMessage({
              action: 'monitorUpdate',
              monitorId: monitor.id,
              ...result,
              timestamp: Date.now()
            }).catch(() => {});
            
            if (result.status === 'ready' && monitor.once) {
              stopMonitoring(monitor.id);
            }
          });
          
          const observerConfig = {
            childList: mutationConfig.childList !== false,
            attributes: mutationConfig.attributes !== false,
            characterData: mutationConfig.characterData !== false,
            subtree: mutationConfig.subtree !== false,
            attributeFilter: mutationConfig.attributeFilter || ['class', 'style', 'data-*', 'aria-*']
          };
          
          mutationObserver.observe(targetEl, observerConfig);
          
          // Сохраняем observer для последующей очистки
          if (!intervals.has(monitor.id + '_observer')) {
            intervals.set(monitor.id + '_observer', mutationObserver);
          }
          
          log('🔍 MutationObserver started for:', monitor.name, observerConfig);
        }
      } catch (e) {
        log('❌ MutationObserver error:', e);
      }
    }
  };
  
  const stopMonitoring = (monitorId) => {
    if (intervals.has(monitorId)) {
      clearInterval(intervals.get(monitorId));
      intervals.delete(monitorId);
      log('⏹ Stop monitoring:', monitorId);
    }
    
    // Cleanup MutationObserver
    const observerKey = monitorId + '_observer';
    if (intervals.has(observerKey)) {
      const observer = intervals.get(observerKey);
      observer.disconnect();
      intervals.delete(observerKey);
      log('🛑 MutationObserver stopped:', monitorId);
    }
  };
  
  // ================= MESSAGE HANDLING =================
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    log('📨 Content message:', message.action);
    
    switch (message.action) {
      case 'getMonitors':
        sendResponse({ monitors });
        break;
        
      case 'setMonitors':
        monitors = message.monitors || [];
        // Перезапускаем интервалы
        intervals.forEach((_, id) => stopMonitoring(id));
        monitors.filter(m => m.enabled && shouldMonitorRun(m)).forEach(startMonitoring);
        sendResponse({ ok: true });
        break;
        
      case 'startPicker':
        startElementPicker(sendResponse);
        return true; // async
        break;
        
      case 'stopPicker':
        stopElementPicker();
        sendResponse({ ok: true });
        break;
        
      case 'getSelectorForElement':
        const el = safeQuery(message.selector);
        sendResponse({
          selector: message.selector,
          text: el?.textContent?.trim().slice(0, 100),
          attributes: el ? extractKeyAttributes(el) : {}
        });
        break;
      
      case 'testSelector': {
        const selectorType = message.selectorType || 'css';
        const selector = message.selector;
        try {
          const testEl = resolveSelector(selector, selectorType);
          if (testEl) {
            const info = extractElementInfo(testEl);
            sendResponse({
              found: true,
              ...info
            });
          } else {
            sendResponse({
              found: false,
              error: `Элемент не найден (тип: ${selectorType})`
            });
          }
        } catch (e) {
          sendResponse({
            found: false,
            error: e.message || 'Ошибка при обработке селектора'
          });
        }
        break;
      }
        
      case 'ping':
        sendResponse({ ok: true, url: location.href, title: document.title });
        break;
    }
  });
  
  const extractKeyAttributes = (el) => {
    const attrs = {};
    ['id', 'class', 'role', 'aria-label', 'data-testid', 'data-status'].forEach(attr => {
      const val = el.getAttribute(attr);
      if (val) attrs[attr] = val;
    });
    return attrs;
  };
  
  // ================= ELEMENT PICKER =================
  const startElementPicker = (callback) => {
    if (isPickerActive) return;
    isPickerActive = true;
    
    // Создаём оверлей
    pickerOverlay = document.createElement('div');
    pickerOverlay.id = 'sentinel-picker-overlay';
    pickerOverlay.style.cssText = `
      position: fixed; inset: 0; z-index: 2147483647;
      background: rgba(0,0,0,0.4); cursor: crosshair;
      display: flex; align-items: flex-start; justify-content: center;
      padding-top: 20px; font-family: system-ui, sans-serif;
      pointer-events: none;
    `;
    
    pickerOverlay.innerHTML = `
      <div class="sentinel-picker-panel">
        <div class="sentinel-picker-header">
          <span>🎯 Выберите элемент для мониторинга</span>
          <button type="button" id="sentinel-picker-close" class="sentinel-picker-close-btn">✕</button>
        </div>
        <div class="sentinel-picker-hint">Кликните на любой элемент страницы или нажмите ESC для отмены.</div>
        <div id="sentinel-picker-info" class="sentinel-picker-info">Наведите на элемент</div>
      </div>
    `;
    
    document.body.appendChild(pickerOverlay);
    
    // Обработчики
    pickerHoverHandler = (e) => {
      e.stopPropagation();
      let target = e.target;
      if (pickerOverlay && pickerOverlay.contains(target)) {
        const els = document.elementsFromPoint(e.clientX, e.clientY);
        target = els.find(el => !pickerOverlay || !pickerOverlay.contains(el));
      }
      if (!target || (pickerOverlay && pickerOverlay.contains(target))) return;
      
      // Подсветка
      document.querySelectorAll('.' + getConfig().SELECTORS.HIGHLIGHT_CLASS)
        .forEach(el => el.classList.remove(getConfig().SELECTORS.HIGHLIGHT_CLASS));
      target.classList.add(getConfig().SELECTORS.HIGHLIGHT_CLASS);
      
      // Показываем инфо
      const info = document.getElementById('sentinel-picker-info');
      if (info) {
        const selector = generateSelector(target);
        info.innerHTML = `
          <div><strong>Tag:</strong> &#x3C;${target.tagName.toLowerCase()}&#x3E;</div>
          <div><strong>Text:</strong> ${(target.textContent?.trim() || '').slice(0, 80)}${target.textContent?.length > 80 ? '...' : ''}</div>
          <div><strong>Selector:</strong> <code style="background:#111;padding:2px 4px;border-radius:3px">${selector}</code></div>
          <div style="margin-top:6px"><strong>Атрибуты:</strong> ${JSON.stringify(extractKeyAttributes(target))}</div>
        `;
      }
    };
    
    pickerClickHandler = (e) => {
      e.preventDefault();
      e.stopPropagation();
      let target = e.target;
      if (pickerOverlay && pickerOverlay.contains(target)) {
        const els = document.elementsFromPoint(e.clientX, e.clientY);
        target = els.find(el => !pickerOverlay || !pickerOverlay.contains(el));
      }
      if (!target || (pickerOverlay && pickerOverlay.contains(target))) return;
      
      const selector = generateSelector(target);
      callback({ 
        selector, 
        text: target.textContent?.trim(), 
        attributes: extractKeyAttributes(target),
        tagName: target.tagName.toLowerCase()
      });
      
      stopElementPicker();
    };
    
    const closeBtn = document.getElementById('sentinel-picker-close');
    if (closeBtn) {
      closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        stopElementPicker();
        callback(null);
      });
    }
    
    pickerEscapeHandler = (e) => {
      if (e.key === 'Escape') {
        stopElementPicker();
        callback(null);
      }
    };
    
    document.addEventListener('mouseover', pickerHoverHandler, true);
    document.addEventListener('click', pickerClickHandler, true);
    document.addEventListener('keydown', pickerEscapeHandler);
    
    // Стили для подсветки
    const style = document.createElement('style');
    style.textContent = `
      .${getConfig().SELECTORS.HIGHLIGHT_CLASS} {
        outline: 2px dashed #3b82f6 !important;
        outline-offset: 2px !important;
        background: rgba(59, 130, 246, 0.1) !important;
      }
      .sentinel-picker-panel {
        background:#1f2937;color:white;border-radius:8px;
        box-shadow:0 4px 20px rgba(0,0,0,0.3);max-width:420px;
        pointer-events:auto;overflow:hidden;
      }
      .sentinel-picker-header {
        display:flex;align-items:center;justify-content:space-between;
        padding:10px 14px;font-weight:600;font-size:13px;
        background:#374151;border-bottom:1px solid #4b5563;
      }
      .sentinel-picker-close-btn {
        background:none;border:none;color:#9ca3af;font-size:16px;
        cursor:pointer;padding:2px 6px;border-radius:4px;line-height:1;
      }
      .sentinel-picker-close-btn:hover {
        background:#4b5563;color:white;
      }
      .sentinel-picker-hint {
        padding:6px 14px 0;font-size:11px;opacity:0.7;
      }
      .sentinel-picker-info {
        padding:8px 14px 12px;font-size:11px;max-height:160px;overflow:auto;
      }
      .sentinel-picker-info code {
        word-break:break-all;font-family:monospace;
        background:#111;padding:1px 4px;border-radius:3px;
      }
    `;
    document.head.appendChild(style);
    pickerOverlay.styleSheet = style;
  };
  
  const stopElementPicker = () => {
    if (!isPickerActive) return;
    isPickerActive = false;
    
    if (pickerHoverHandler) {
      document.removeEventListener('mouseover', pickerHoverHandler, true);
      pickerHoverHandler = null;
    }
    if (pickerClickHandler) {
      document.removeEventListener('click', pickerClickHandler, true);
      pickerClickHandler = null;
    }
    if (pickerEscapeHandler) {
      document.removeEventListener('keydown', pickerEscapeHandler);
      pickerEscapeHandler = null;
    }
    
    if (pickerOverlay) {
      pickerOverlay.remove();
      pickerOverlay = null;
    }
    document.querySelectorAll('.' + getConfig().SELECTORS.HIGHLIGHT_CLASS)
      .forEach(el => el.classList.remove(getConfig().SELECTORS.HIGHLIGHT_CLASS));
  };
  
  // ================= SELECTOR GENERATOR =================
  const generateSelector = (el) => {
    // Приоритет: id > data-testid > уникальные классы > путь
    if (el.id) return '#' + CSS.escape(el.id);
    if (el.getAttribute('data-testid')) return '[data-testid="' + el.getAttribute('data-testid') + '"]';
    if (el.getAttribute('role') && el.getAttribute('aria-label')) {
      return '[role="' + el.getAttribute('role') + '"][aria-label="' + el.getAttribute('aria-label') + '"]';
    }
    
    // Пробуем классы
    if (el.className) {
      const classes = el.className.split(' ').filter(c => c && !c.startsWith('!'));
      if (classes.length > 0) {
        const testSelector = '.' + classes.map(c => CSS.escape(c)).join('.');
        if (document.querySelectorAll(testSelector).length === 1) {
          return el.tagName.toLowerCase() + testSelector;
        }
      }
    }
    
    // Fallback: CSS путь
    return generateCSSPath(el);
  };
  
  const generateCSSPath = (el) => {
    const path = [];
    while (el && el.nodeType === Node.ELEMENT_NODE) {
      let selector = el.nodeName.toLowerCase();
      if (el.id) {
        selector += '#' + CSS.escape(el.id);
        path.unshift(selector);
        break;
      } else {
        let sibling = el;
        let nth = 1;
        while (sibling = sibling.previousElementSibling) {
          if (sibling.nodeName.toLowerCase() === selector) nth++;
        }
        if (nth > 1) selector += ':nth-of-type(' + nth + ')';
      }
      path.unshift(selector);
      el = el.parentElement;
    }
    return path.join(' > ');
  };
  
  // ================= INIT =================
  const init = () => {
    // Загружаем мониторы из storage
    chrome.storage.sync.get(['sentinelMonitors'], (result) => {
      monitors = result.sentinelMonitors || [];
      monitors.filter(m => m.enabled && shouldMonitorRun(m)).forEach(startMonitoring);
    });
    
    // Слушаем изменения в storage
    chrome.storage.onChanged.addListener((changes, namespace) => {
      if (namespace === 'sync' && changes.sentinelMonitors) {
        monitors = changes.sentinelMonitors.newValue || [];
        // Пересоздаём интервалы
        intervals.forEach((_, id) => stopMonitoring(id));
        monitors.filter(m => m.enabled && shouldMonitorRun(m)).forEach(startMonitoring);
      }
    });
    
    log('✅ Content script initialized');
  };
  
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
  
  // Export for testing (exposed in DEBUG mode)
  if (getConfig().DEBUG) {
    window.__sentinel = {
      safeQuery, getAttrValue, evaluateCondition, checkMonitor,
      generateSelector, generateCSSPath, startElementPicker, stopElementPicker,
      extractKeyAttributes
    };
  }

  // Cleanup
  const cleanupSentinel = () => {
    intervals.forEach((interval) => clearInterval(interval));
    intervals.clear();
    stopElementPicker();
  };

  window.addEventListener('pagehide', cleanupSentinel);
})();