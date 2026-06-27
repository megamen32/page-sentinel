// ================= DASHBOARD APP =================
(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  let monitors = [];
  let editingId = null;
  let monitorStates = {};
  let currentTabUrl = '';

  const queryActiveTab = () => new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs?.[0] || null);
    });
  });

  const sendMessageToTab = (tabId, message) => new Promise((resolve, reject) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
      resolve(response);
    });
  });

  const sendMessageToBackground = (message) => new Promise((resolve) => {
    chrome.runtime.sendMessage(message, (response) => {
      if (chrome.runtime.lastError) resolve(null);
      else resolve(response);
    });
  });

  const isTabSupportedForPicker = (tab) => {
    if (!tab?.url) return false;
    return /^(https?:|file:|ftp:)/.test(tab.url);
  };

  const matchUrlPattern = (url, pattern) => {
    if (!pattern) return true;
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    try {
      return new RegExp('^' + escaped + '$', 'i').test(url);
    } catch {
      return false;
    }
  };

  const init = async () => {
    const tab = await queryActiveTab();
    currentTabUrl = tab?.url || '';
    await loadMonitors();
    await loadMonitorStates();
    populateSelects();
    setupEventListeners();
    renderMonitors();
    updatePageInfo();
  };

  const loadMonitors = () => new Promise((resolve) => {
    chrome.storage.sync.get(['sentinelMonitors'], (result) => {
      monitors = result.sentinelMonitors || [];
      resolve();
    });
  });

  const loadMonitorStates = async () => {
    const states = await sendMessageToBackground({ action: 'getMonitorStates' });
    if (states) monitorStates = states;
  };

  const saveMonitors = () => {
    chrome.storage.sync.set({ sentinelMonitors: monitors });
  };

  const updatePageInfo = () => {
    const el = $('#current-page');
    if (el && currentTabUrl) {
      el.textContent = '📄 ' + currentTabUrl;
      el.title = currentTabUrl;
    }
  };

  const renderMonitors = () => {
    const container = $('#monitors-container');

    if (!monitors.length) {
      container.innerHTML = `
        <div class="empty-state" id="empty-state">
          <p>Нет активных мониторов</p>
          <button id="btn-add-empty" class="btn btn-primary">Создать первый монитор</button>
        </div>
      `;
      document.getElementById('btn-add-empty').addEventListener('click', () => openModal());
      return;
    }

    container.innerHTML = '';

    const sorted = [...monitors].sort((a, b) => {
      const order = { ready: 0, watching: 1, error: 2, idle: 3 };
      const aStatus = a.enabled ? (monitorStates[a.id] || 'watching') : 'idle';
      const bStatus = b.enabled ? (monitorStates[b.id] || 'watching') : 'idle';
      return (order[aStatus] ?? 99) - (order[bStatus] ?? 99);
    });

    sorted.forEach((monitor) => container.appendChild(createMonitorCard(monitor)));
  };

  const getScopeLabel = (monitor) => {
    const scope = monitor.scope || 'all';
    if (scope === 'all') return '🌐 всё';
    if (scope === 'match') return '🔒 ' + (monitor.url ? truncate(monitor.url, 20) : 'текущая');
    if (scope === 'notMatch') return '🚫 ' + (monitor.url ? truncate(monitor.url, 20) : 'исключая');
    return '';
  };

  const createMonitorCard = (monitor) => {
    const status = monitor.enabled ? (monitorStates[monitor.id] || 'watching') : 'idle';
    const card = document.createElement('div');
    card.className = `monitor-card status-${status}`;
    card.dataset.id = monitor.id;

    const activeStyle = currentTabUrl && monitor.url && matchUrlPattern(currentTabUrl, monitor.url) && monitor.scope !== 'all'
      ? ' style="background: rgba(59,130,246,0.08); border-color: var(--primary);"'
      : '';

    const mutationIcon = monitor.mutationObserver ? '🔔' : '⏱';
    const mutationLabel = monitor.mutationObserver ? 'MutationObserver' : 'Interval';

    let selectorInfo = '';
    if (monitor.selectorMode === 'js') {
      selectorInfo = `<span>💻 JS Mode</span>`;
    } else {
      const selectorTypeLabel = {
        css: 'CSS',
        xpath: 'XPath',
        getElementById: 'ID',
        querySelector: 'QS'
      }[monitor.selectorType || 'css'] || 'CSS';
      selectorInfo = `<span>🎯 [${selectorTypeLabel}] <code>${escapeHtml(truncate(monitor.selector, 25))}</code></span>`;
    }

    const conditionInfo = monitor.selectorMode === 'js' && monitor.checkCode 
      ? `<span>⚙️ Custom check function</span>`
      : monitor.selectorMode === 'js'
        ? '<span>⚙️ Element exists</span>'
        : `<span>⚙️ ${escapeHtml(monitor.attribute)} ${escapeHtml(getOperatorLabel(monitor.operator))} "${escapeHtml(truncate(monitor.expectedValue, 15))}"</span>`;

    card.innerHTML = `
      <div class="status-dot ${status}"></div>
      <div class="monitor-info"${activeStyle}>
        <div class="monitor-name">${escapeHtml(monitor.name)}</div>
        <div class="monitor-meta">
          ${monitor.url ? `<span>🌐 ${escapeHtml(truncate(monitor.url, 30))}</span>` : ''}
          <span class="scope-badge scope-${monitor.scope || 'all'}">${getScopeLabel(monitor)}</span>
          ${selectorInfo}
          <span>${mutationIcon} ${mutationLabel}</span>
          ${conditionInfo}
        </div>
      </div>
      <div class="monitor-actions">
        <button class="btn btn-sm btn-ghost btn-toggle" title="${monitor.enabled ? 'Выключить' : 'Включить'}">
          ${monitor.enabled ? '👁' : '🚫'}
        </button>
        <button class="btn btn-sm btn-ghost btn-edit" title="Редактировать">✏️</button>
        <button class="btn btn-sm btn-danger btn-delete" title="Удалить">🗑</button>
      </div>
    `;

    const toggleBtn = card.querySelector('.btn-toggle');
    const editBtn = card.querySelector('.btn-edit');
    const deleteBtn = card.querySelector('.btn-delete');

    toggleBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleMonitor(monitor.id);
    });
    editBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openModal(monitor);
    });
    deleteBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      if (confirm('Удалить этот монитор?')) {
        deleteMonitor(monitor.id);
      }
    });
    card.addEventListener('click', () => openModal(monitor));

    return card;
  };

  const populateSelects = () => {
    const config = window.SENTINEL_CONFIG || {};
    const attrSelect = $('#sel-attribute');
    const opSelect = $('#sel-operator');

    if (!attrSelect || !opSelect || !config.TRACKABLE_ATTRS || !config.OPERATORS) return;

    attrSelect.innerHTML = '';
    config.TRACKABLE_ATTRS.forEach((attr) => {
      const option = document.createElement('option');
      option.value = attr.value;
      option.textContent = attr.label;
      attrSelect.appendChild(option);
    });

    opSelect.innerHTML = '';
    config.OPERATORS.forEach((operator) => {
      const option = document.createElement('option');
      option.value = operator.value;
      option.textContent = operator.label;
      opSelect.appendChild(option);
    });
  };

  const setupEventListeners = () => {
    $('#btn-add').addEventListener('click', () => openModal());
    $('#btn-add-empty').addEventListener('click', () => openModal());
    $('#btn-settings').addEventListener('click', () => {
      if (chrome.runtime.openOptionsPage) {
        chrome.runtime.openOptionsPage();
      } else {
        chrome.tabs.create({ url: chrome.runtime.getURL('settings/index.html') });
      }
      window.close();
    });
    $('#btn-refresh').addEventListener('click', async () => {
      const tab = await queryActiveTab();
      if (tab?.url) currentTabUrl = tab.url;
      await loadMonitorStates();
      updatePageInfo();
      $('#status-bar').textContent = 'Обновлено: ' + new Date().toLocaleTimeString();
      renderMonitors();
    });

    $('#btn-use-current-url').addEventListener('click', async () => {
      const tab = await queryActiveTab();
      if (!tab?.url) {
        alert('Не удалось определить URL текущей вкладки.');
        return;
      }
      $('#inp-url').value = tab.url;
      $('#sel-scope').value = 'match';
    });

    // ===== SELECTOR TYPE HANDLING =====
    document.querySelectorAll('input[name="selector-type"]').forEach(radio => {
      radio.addEventListener('change', () => {
        updateSelectorPreview();
      });
    });

    // ===== MODE SWITCHING (UI vs JS) =====
    document.querySelectorAll('input[name="selector-mode"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        const mode = e.target.value;
        $('#ui-mode').style.display = mode === 'ui' ? 'block' : 'none';
        $('#js-mode').style.display = mode === 'js' ? 'block' : 'none';
      });
    });

    // ===== CONDITION MODE SWITCHING (Any vs Specific) =====
    document.querySelectorAll('input[name="condition-mode"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        const mode = e.target.value;
        const specificBox = $('#condition-specific');
        if (specificBox) {
          specificBox.style.display = mode === 'specific' ? 'block' : 'none';
        }
      });
    });

    // ===== LIVE SELECTOR PREVIEW =====
    $('#inp-selector').addEventListener('input', debounce(() => {
      updateSelectorPreview();
    }, 300));

    // ===== MUTATION OBSERVER TOGGLES =====
    ['#chk-mutation-childlist', '#chk-mutation-attributes', '#chk-mutation-text', '#chk-mutation-subtree'].forEach(sel => {
      const el = $(sel);
      if (el) el.addEventListener('change', () => {
        // Live preview обновляется при смене опций
      });
    });

    const injectContentScript = (tabId) => chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    });

    $('#btn-picker').addEventListener('click', async () => {
      const tab = await queryActiveTab();
      if (!tab?.id) {
        alert('Не удалось найти активную вкладку. Откройте страницу для выбора элемента.');
        return;
      }

      if (!isTabSupportedForPicker(tab)) {
        alert('Выберите обычную веб-страницу (http(s)://, file:// или ftp://). Внутренние страницы браузера, chrome:// и расширения не поддерживаются.');
        return;
      }

      const tryStartPicker = async () => {
        const result = await sendMessageToTab(tab.id, { action: 'startPicker' });
        if (!result) return;
        if (result.selector) {
          $('#inp-selector').value = result.selector;
          document.querySelector('input[name="selector-type"][value="css"]').checked = true;
          updateSelectorPreview();
        }
      };

      try {
        await tryStartPicker();
      } catch (e) {
        // Контент-скрипт не загружен — внедряем динамически
        try {
          $('#status-bar').textContent = '⏳ Внедрение контент-скрипта...';
          await injectContentScript(tab.id);
          await new Promise(r => setTimeout(r, 100));
          await tryStartPicker();
        } catch (e2) {
          if (confirm('Не удалось запустить выбор элемента на этой странице. Хотите ввести селектор вручную?')) {
            $('#inp-selector').focus();
          }
        }
      }
    });

    const form = document.querySelector('#modal-monitor form');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      saveMonitorFromForm();
    });

    $('#btn-cancel').addEventListener('click', () => $('#modal-monitor').close());
    $('#btn-delete').addEventListener('click', () => {
      if (!editingId) return;
      if (confirm('Удалить этот монитор?')) {
        deleteMonitor(editingId);
        $('#modal-monitor').close();
      }
    });
  };

  const debounce = (func, delay) => {
    let timeoutId;
    return function(...args) {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => func(...args), delay);
    };
  };

  const updateSelectorPreview = async () => {
    const selector = $('#inp-selector').value.trim();
    const selectorType = document.querySelector('input[name="selector-type"]:checked')?.value || 'css';
    const previewBox = $('#picker-preview');
    const errorBox = $('#picker-error');
    
    if (!selector) {
      previewBox.style.display = 'none';
      errorBox.style.display = 'none';
      return;
    }

    const tab = await queryActiveTab();
    if (!tab?.id) return;

    try {
      const response = await sendMessageToTab(tab.id, {
        action: 'testSelector',
        selector: selector,
        selectorType: selectorType
      });

      if (response && response.found) {
        previewBox.style.display = 'block';
        errorBox.style.display = 'none';
        const content = document.getElementById('preview-content');
        if (content) {
          content.innerHTML = `
            <div><strong>Tag:</strong> &lt;${escapeHtml(response.tagName)}&gt;</div>
            <div><strong>Текст:</strong> ${escapeHtml(response.text?.slice(0, 100) || '(пусто)')}</div>
            <div style="margin-top: 6px;"><strong>Класс:</strong> ${escapeHtml(response.className || '—')}</div>
            <div><strong>Атрибуты:</strong> ${escapeHtml(JSON.stringify(response.attributes || {}))}</div>
          `;
        }
      } else {
        previewBox.style.display = 'none';
        errorBox.style.display = 'block';
        const errContent = document.getElementById('error-content');
        if (errContent) {
          errContent.textContent = response?.error || 'Элемент не найден на странице';
        }
      }
    } catch (e) {
      previewBox.style.display = 'none';
      errorBox.style.display = 'block';
      const errContent = document.getElementById('error-content');
      if (errContent) {
        errContent.textContent = 'Не удалось проверить селектор. Убедитесь, что контент-скрипт загружен.';
      }
    }
  };

  const openModal = (monitor = null) => {
    editingId = monitor?.id || null;
    $('#modal-title').textContent = monitor ? 'Редактировать монитор' : 'Новый монитор';

    if (monitor) {
      $('#inp-name').value = monitor.name || '';
      $('#inp-url').value = monitor.url || '';
      $('#sel-scope').value = monitor.scope || 'all';
      $('#chk-once').checked = monitor.once || false;
      $('#chk-enabled').checked = monitor.enabled !== false;
      $('#inp-interval').value = monitor.checkInterval || window.SENTINEL_CONFIG?.CHECK_INTERVAL_DEFAULT || 2000;
      
      // Load MutationObserver settings
      const mutationConfig = monitor.mutationObserver || {};
      $('#chk-mutation-childlist').checked = mutationConfig.childList !== false;
      $('#chk-mutation-attributes').checked = mutationConfig.attributes !== false;
      $('#chk-mutation-text').checked = mutationConfig.characterData !== false;
      $('#chk-mutation-subtree').checked = mutationConfig.subtree !== false;

      // Load selector mode
      const selectorMode = monitor.selectorMode || 'ui';
      const modeRadio = document.querySelector(`input[name="selector-mode"][value="${selectorMode}"]`);
      if (modeRadio) modeRadio.checked = true;
      
      // Update UI visibility
      $('#ui-mode').style.display = selectorMode === 'ui' ? 'block' : 'none';
      $('#js-mode').style.display = selectorMode === 'js' ? 'block' : 'none';

      // Load condition mode
      const conditionMode = monitor.conditionMode || 'any';
      const condRadio = document.querySelector(`input[name="condition-mode"][value="${conditionMode}"]`);
      if (condRadio) condRadio.checked = true;
      
      const condSpecificBox = $('#condition-specific');
      if (condSpecificBox) {
        condSpecificBox.style.display = conditionMode === 'specific' ? 'block' : 'none';
      }

      if (selectorMode === 'ui') {
        // UI Mode
        $('#inp-selector').value = monitor.selector || '';
        const selectorType = monitor.selectorType || 'css';
        const typeRadio = document.querySelector(`input[name="selector-type"][value="${selectorType}"]`);
        if (typeRadio) typeRadio.checked = true;
        
        $('#sel-attribute').value = monitor.attribute || 'textContent';
        $('#sel-operator').value = monitor.operator || 'contains';
        $('#inp-expected').value = monitor.expectedValue || '';
      } else {
        // JS Mode
        $('#inp-selector-js').value = monitor.selectorCode || '';
        $('#inp-check-js').value = monitor.checkCode || '';
      }
      
      $('#btn-delete').classList.remove('hidden');
    } else {
      const form = document.querySelector('#modal-monitor form');
      form.reset();
      $('#sel-scope').value = 'all';
      $('#inp-interval').value = window.SENTINEL_CONFIG?.CHECK_INTERVAL_DEFAULT || 2000;
      $('#chk-mutation-childlist').checked = true;
      $('#chk-mutation-attributes').checked = false;
      $('#chk-mutation-text').checked = true;
      $('#chk-mutation-subtree').checked = true;
      $('#btn-delete').classList.add('hidden');
      
      document.querySelector('input[name="selector-mode"][value="ui"]').checked = true;
      document.querySelector('input[name="selector-type"][value="css"]').checked = true;
      $('#ui-mode').style.display = 'block';
      $('#js-mode').style.display = 'none';
      
      $('#sel-attribute').value = 'textContent';
      $('#sel-operator').value = 'contains';
    }

    $('#picker-preview').style.display = 'none';
    $('#picker-error').style.display = 'none';
    $('#modal-monitor').showModal();
  };

  const saveMonitorFromForm = () => {
    const selectorMode = document.querySelector('input[name="selector-mode"]:checked')?.value || 'ui';
    
    const data = {
      id: editingId || generateId(),
      name: $('#inp-name').value.trim(),
      url: $('#inp-url').value.trim(),
      scope: $('#sel-scope').value || 'all',
      selectorMode: selectorMode,
      once: $('#chk-once').checked,
      enabled: $('#chk-enabled').checked,
      checkInterval: parseInt($('#inp-interval').value, 10) || window.SENTINEL_CONFIG?.CHECK_INTERVAL_DEFAULT || 2000,
      mutationObserver: {
        childList: $('#chk-mutation-childlist').checked,
        attributes: $('#chk-mutation-attributes').checked,
        characterData: $('#chk-mutation-text').checked,
        subtree: $('#chk-mutation-subtree').checked,
        attributeFilter: ['class', 'style', 'data-*', 'aria-*']
      },
      createdAt: editingId ? monitors.find((m) => m.id === editingId)?.createdAt : Date.now()
    };

    if (!data.name) {
      alert('Заполните название монитора.');
      return;
    }

    if (selectorMode === 'ui') {
      // UI MODE
      const selector = $('#inp-selector').value.trim();
      if (!selector) {
        alert('Заполните селектор или нажмите «Выбрать элемент» для выбора на странице.');
        return;
      }
      data.selector = selector;
      data.selectorType = document.querySelector('input[name="selector-type"]:checked')?.value || 'css';
      data.attribute = $('#sel-attribute').value;
      data.operator = $('#sel-operator').value;
      data.expectedValue = $('#inp-expected').value;
    } else {
      // JS MODE
      const selectorCode = $('#inp-selector-js').value.trim();
      if (!selectorCode) {
        alert('Заполните функцию для получения элемента.');
        return;
      }
      
      // Validate JS syntax
      try {
        new Function(selectorCode);
      } catch (e) {
        alert('Ошибка в функции селектора:\n' + e.message);
        return;
      }
      
      const checkCode = $('#inp-check-js').value.trim();
      if (checkCode) {
        try {
          new Function('el', checkCode);
        } catch (e) {
          alert('Ошибка в функции проверки:\n' + e.message);
          return;
        }
      }
      
      data.selectorCode = selectorCode;
      data.checkCode = checkCode;
      // These are required for UI mode but not for JS mode
      data.attribute = 'custom';
      data.operator = 'custom';
    }

    if (editingId) {
      const index = monitors.findIndex((m) => m.id === editingId);
      if (index !== -1) {
        monitors[index] = data;
      }
    } else {
      monitors.push(data);
    }

    saveMonitors();
    renderMonitors();
    $('#modal-monitor').close();
  };

  const toggleMonitor = (id) => {
    const monitor = monitors.find((item) => item.id === id);
    if (!monitor) return;
    monitor.enabled = !monitor.enabled;
    saveMonitors();
    renderMonitors();
  };

  const deleteMonitor = (id) => {
    monitors = monitors.filter((item) => item.id !== id);
    saveMonitors();
    renderMonitors();
  };

  const refreshStatuses = () => {
    renderMonitors();
  };

  const generateId = () => {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return 'monitor-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  };

  const escapeHtml = (value) => {
    if (!value) return '';
    const div = document.createElement('div');
    div.textContent = value;
    return div.innerHTML;
  };

  const truncate = (value, length) => {
    if (!value) return '';
    return value.length > length ? value.slice(0, length) + '…' : value;
  };

  const getOperatorLabel = (operator) => {
    const config = window.SENTINEL_CONFIG || {};
    return config.OPERATORS?.find((item) => item.value === operator)?.label || operator;
  };

  window.addEventListener('beforeunload', () => {
    queryActiveTab().then(tab => {
      if (tab?.id) chrome.tabs.sendMessage(tab.id, { action: 'stopPicker' }).catch(() => {});
    }).catch(() => {});
  });

  init();
})();
