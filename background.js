// ================= PAGE SENTINEL — BACKGROUND =================
const CONFIG = {
  STORAGE_KEY: 'sentinelMonitors',
  TELEGRAM_API: 'https://api.telegram.org/bot',
  NOTIFICATION_TIMEOUT: 5000
};

let notificationCooldown = new Map(); // monitorId -> lastNotifyTime
let monitorsState = new Map(); // monitorId -> lastStatus (для детекта изменений)

// ================= UTILS =================
const log = (...args) => {
  // console.log('🔧 [Sentinel BG]', ...args);
};

const getMonitors = () => new Promise((resolve) => {
  chrome.storage.sync.get([CONFIG.STORAGE_KEY], (result) => {
    resolve(result[CONFIG.STORAGE_KEY] || []);
  });
});

const updateMonitorState = (monitorId, newStatus) => {
  const prev = monitorsState.get(monitorId);
  monitorsState.set(monitorId, newStatus);
  return { prev, current: newStatus, changed: prev !== newStatus };
};

// ================= NOTIFICATIONS =================
const sendBrowserNotification = async (monitor, message) => {
  try {
    const permission = await chrome.notifications.create({
      type: 'basic',
      iconUrl: 'icons/icon48.png',
      title: '🔔 Page Sentinel',
      message: `${monitor.name}\n${message}`,
      priority: 2,
      requireInteraction: true
    });
    log('🔔 Browser notification sent:', permission);
    return true;
  } catch (e) {
    log('❌ Browser notification failed:', e);
    return false;
  }
};

const sendTelegramNotification = async (settings, monitor, message) => {
  if (!settings.telegram?.enabled || !settings.telegram.token || !settings.telegram.chatId) {
    return false;
  }
  
  const text = `🔔 *Page Sentinel*\n\n*Монитор:* ${monitor.name}\n*Страница:* ${monitor.url || 'N/A'}\n*Статус:* ✅ ГОТОВО\n\n${message}\n\n_Отправлено автоматически_`;
  
  try {
    const response = await fetch(`${CONFIG.TELEGRAM_API}${settings.telegram.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: settings.telegram.chatId,
        text: text,
        parse_mode: 'Markdown',
        disable_web_page_preview: true
      })
    });
    
    const result = await response.json();
    if (result.ok) {
      log('📬 Telegram sent:', result.message_id);
      return true;
    } else {
      log('❌ Telegram error:', result);
      return false;
    }
  } catch (e) {
    log('❌ Telegram fetch failed:', e);
    return false;
  }
};

const shouldNotify = (monitorId) => {
  const lastTime = notificationCooldown.get(monitorId) || 0;
  const now = Date.now();
  const cooldown = 30000; // 30 сек по умолчанию
  
  if (now - lastTime < cooldown) return false;
  notificationCooldown.set(monitorId, now);
  return true;
};

// ================= MESSAGE HANDLING =================
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  log('📨 BG message:', message.action);
  
  switch (message.action) {
    case 'monitorUpdate':
      handleMonitorUpdate(message);
      sendResponse({ ok: true });
      break;
      
    case 'getSettings':
      chrome.storage.sync.get(['sentinelSettings'], (result) => {
        sendResponse(result.sentinelSettings || getDefaultSettings());
      });
      return true;
      
    case 'testNotification':
      testNotifications();
      sendResponse({ ok: true });
      break;
      
    case 'getMonitorStates':
      sendResponse(Object.fromEntries(monitorsState));
      break;

    case 'requestNotificationPermission':
      chrome.notifications.getPermissionLevel((level) => {
        sendResponse({ level });
        if (level === 'denied') {
          // Попытка запросить (работает не везде)
          chrome.notifications.create('request', {
            type: 'basic',
            title: 'Разрешите уведомления',
            message: 'Нажмите на это уведомление, чтобы разрешить оповещения от Page Sentinel'
          });
        }
      });
      return true;
  }
});

const getDefaultSettings = () => ({
  browserNotifications: true,
  telegram: {
    enabled: false,
    token: '',
    chatId: ''
  },
  sound: true,
  autoPauseOnActive: false
});

const handleMonitorUpdate = async (update) => {
  const { monitorId, status, value, message, timestamp } = update;
  
  const stateChange = updateMonitorState(monitorId, status);
  
  // Уведомляем только при переходе в "ready"
  if (status === 'ready' && stateChange.changed) {
    if (!shouldNotify(monitorId)) {
      log('⏭ Cooldown active, skipping notification');
      return;
    }
    
    const [monitors, settings] = await Promise.all([
      getMonitors(),
      new Promise(resolve => chrome.storage.sync.get(['sentinelSettings'], r => resolve(r.sentinelSettings || getDefaultSettings())))
    ]);
    
    const monitor = monitors.find(m => m.id === monitorId);
    if (!monitor) return;
    
    log('🎯 Ready detected:', monitor.name);
    
    // Браузер уведомление
    if (settings.browserNotifications) {
      await sendBrowserNotification(monitor, message + (value ? `\nЗначение: "${value}"` : ''));
    }
    
    // Telegram
    if (settings.telegram?.enabled) {
      await sendTelegramNotification(settings, monitor, message + (value ? `\nЗначение: "${value}"` : ''));
    }
    
    // Звук
    if (settings.sound) {
      chrome.tabs.query({}, (tabs) => {
        tabs.forEach(tab => {
          chrome.tabs.sendMessage(tab.id, { action: 'playNotificationSound' }).catch(() => {});
        });
      });
    }
  }
};

const testNotifications = async () => {
  const settings = await new Promise(resolve => 
    chrome.storage.sync.get(['sentinelSettings'], r => resolve(r.sentinelSettings || getDefaultSettings()))
  );
  
  const testMonitor = { name: 'Тестовый монитор', url: location.href };
  
  if (settings.browserNotifications) {
    await sendBrowserNotification(testMonitor, 'Это тестовое уведомление от Page Sentinel ✅');
  }
  
  if (settings.telegram?.enabled) {
    await sendTelegramNotification(settings, testMonitor, 'Это тестовое уведомление от Page Sentinel ✅');
  }
};

// ================= INIT =================
chrome.runtime.onInstalled.addListener((details) => {
  log('📦 Installed:', details.reason);
  // Инициализируем дефолтные настройки
  chrome.storage.sync.get(['sentinelSettings'], (result) => {
    if (!result.sentinelSettings) {
      chrome.storage.sync.set({ sentinelSettings: getDefaultSettings() });
    }
  });
});

// Проверка прав на уведомления при старте
chrome.notifications.getPermissionLevel((level) => {
  log('🔔 Notification permission:', level);
});

log('✅ Background initialized');