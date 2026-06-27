// ================= SETTINGS APP =================
(() => {
  'use strict';
  
  const $ = (sel) => document.querySelector(sel);
  let settings = {};
  
  const init = async () => {
    await loadSettings();
    populateForm();
    setupListeners();
  };
  
  const loadSettings = () => new Promise((resolve) => {
    chrome.storage.sync.get(['sentinelSettings'], (result) => {
      settings = result.sentinelSettings || getDefaultSettings();
      resolve();
    });
  });
  
  const getDefaultSettings = () => ({
    browserNotifications: true,
    telegram: { enabled: false, token: '', chatId: '' },
    sound: true,
    checkIntervalDefault: 2000,
    autoPauseOnActive: false,
    syncEnabled: true
  });
  
  const saveSettings = () => {
    chrome.storage.sync.set({ sentinelSettings: settings }, () => {
      showStatus('✅ Настройки сохранены', 'success');
    });
  };
  
  const populateForm = () => {
    $('#chk-browser-notif').checked = settings.browserNotifications;
    $('#chk-sound').checked = settings.sound;
    $('#chk-tg-enabled').checked = settings.telegram?.enabled;
    $('#inp-tg-token').value = settings.telegram?.token || '';
    $('#inp-tg-chatid').value = settings.telegram?.chatId || '';
    $('#inp-default-interval').value = settings.checkIntervalDefault || 2000;
    $('#chk-auto-pause').checked = settings.autoPauseOnActive;
    $('#chk-sync').checked = settings.syncEnabled;
    
    toggleTelegramForm(settings.telegram?.enabled);
  };
  
  const toggleTelegramForm = (enabled) => {
    $('#tg-form').style.opacity = enabled ? '1' : '0.5';
    document.querySelectorAll('#tg-form input').forEach(el => el.disabled = !enabled);
    $('#btn-test-tg').disabled = !enabled;
  };
  
  const setupListeners = () => {
    $('#btn-back').onclick = () => window.close();
    
    $('#chk-browser-notif').onchange = (e) => {
      settings.browserNotifications = e.target.checked;
      if (e.target.checked) requestBrowserPermission();
    };
    
    $('#chk-sound').onchange = (e) => settings.sound = e.target.checked;
    
    $('#chk-tg-enabled').onchange = (e) => {
      settings.telegram = settings.telegram || {};
      settings.telegram.enabled = e.target.checked;
      toggleTelegramForm(e.target.checked);
    };
    
    $('#inp-tg-token').oninput = (e) => {
      settings.telegram = settings.telegram || {};
      settings.telegram.token = e.target.value;
    };
    
    $('#inp-tg-chatid').oninput = (e) => {
      settings.telegram = settings.telegram || {};
      settings.telegram.chatId = e.target.value;
    };
    
    $('#inp-default-interval').oninput = (e) => {
      settings.checkIntervalDefault = parseInt(e.target.value) || 2000;
    };
    
    $('#chk-auto-pause').onchange = (e) => settings.autoPauseOnActive = e.target.checked;
    $('#chk-sync').onchange = (e) => settings.syncEnabled = e.target.checked;
    
    $('#btn-test-browser').onclick = testBrowserNotification;
    $('#btn-test-tg').onclick = testTelegram;
    
    $('#btn-save').onclick = () => {
      saveSettings();
    };
    
    $('#btn-clear').onclick = () => {
      if (confirm('Удалить ВСЕ мониторы и настройки? Это действие необратимо.')) {
        chrome.storage.sync.clear();
        chrome.storage.local.clear();
        alert('✅ Все данные очищены');
        location.reload();
      }
    };
    
    $('#btn-export').onclick = exportData;
    $('#btn-import').onclick = () => $('#inp-import').click();
    $('#inp-import').onchange = importData;
  };
  
  const requestBrowserPermission = async () => {
    chrome.notifications.getPermissionLevel((level) => {
      if (level === 'denied') {
        alert('❌ Уведомления заблокированы. Разрешите их в настройках браузера.');
        $('#chk-browser-notif').checked = false;
        settings.browserNotifications = false;
      }
    });
  };
  
  const testBrowserNotification = async () => {
    try {
      await chrome.runtime.sendMessage({ action: 'testNotification' });
      showStatus('🔔 Проверьте системные уведомления', 'success', '#browser-status');
    } catch (e) {
      showStatus('❌ Ошибка: ' + e.message, 'error', '#browser-status');
    }
  };
  
  const testTelegram = async () => {
    if (!settings.telegram?.token || !settings.telegram?.chatId) {
      showStatus('⚠ Заполните Token и Chat ID', 'error');
      return;
    }
    
    $('#tg-status').textContent = 'Отправка...';
    $('#tg-status').className = 'status-msg';
    
    try {
      const response = await fetch(`https://api.telegram.org/bot${settings.telegram.token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: settings.telegram.chatId,
          text: '✅ *Page Sentinel*\n\nТестовое сообщение от вашего расширения. Если вы это видите — всё работает!',
          parse_mode: 'Markdown'
        })
      });
      
      const result = await response.json();
      if (result.ok) {
        showStatus('✅ Сообщение отправлено!', 'success');
      } else {
        showStatus('❌ Ошибка Telegram: ' + (result.description || 'unknown'), 'error');
      }
    } catch (e) {
      showStatus('❌ Ошибка сети: ' + e.message, 'error');
    }
  };
  
  const showStatus = (msg, type, selector = '#tg-status') => {
    const el = $(selector);
    if (!el) return;
    el.textContent = msg;
    el.className = `status-msg ${type}`;
    setTimeout(() => { el.textContent = ''; el.className = 'status-msg'; }, 5000);
  };
  
  const exportData = async () => {
    const [monitors, cfg] = await Promise.all([
      new Promise(r => chrome.storage.sync.get(['sentinelMonitors'], d => r(d.sentinelMonitors || []))),
      new Promise(r => chrome.storage.sync.get(['sentinelSettings'], d => r(d.sentinelSettings || {})))
    ]);
    
    const data = {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      monitors,
      settings: cfg
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sentinel-export-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  
  const importData = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (!data.monitors || !data.settings) throw new Error('Неверный формат файла');
        
        if (confirm(`Импортировать ${data.monitors.length} мониторов и настройки? Текущие данные будут заменены.`)) {
          await chrome.storage.sync.set({
            sentinelMonitors: data.monitors,
            sentinelSettings: data.settings
          });
          alert('✅ Импорт завершён! Перезагрузите расширение.');
          location.reload();
        }
      } catch (err) {
        alert('❌ Ошибка импорта: ' + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };
  
  init();
})();