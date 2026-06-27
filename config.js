// ================= GLOBAL CONFIG =================
window.SENTINEL_CONFIG = {
  // Отладка (включено для тестов; отключите в продакшене)
  DEBUG: true,

  // Поведение
  CHECK_INTERVAL_DEFAULT: 2000,        // Интервал опроса элементов (мс)
  NOTIFICATION_COOLDOWN: 30000,        // Мин. время между уведомлениями (мс)
  MAX_RETRIES_ON_ERROR: 3,             // Попытки перед отметкой "ошибка"
  
  // Селекторы для внутреннего использования
  SELECTORS: {
    PICKER_BUTTON: '#sentinel-picker-btn',
    OVERLAY: '#sentinel-overlay',
    HIGHLIGHT_CLASS: 'sentinel-highlight'
  },
  
  // Атрибуты, которые можно мониторить
  TRACKABLE_ATTRS: [
    { value: 'textContent', label: 'Текст элемента' },
    { value: 'innerText', label: 'Видимый текст' },
    { value: 'className', label: 'CSS классы' },
    { value: 'data-status', label: 'data-status атрибут' },
    { value: 'disabled', label: 'Атрибут disabled (boolean)' },
    { value: 'aria-busy', label: 'aria-busy атрибут' },
    { value: 'style.display', label: 'display style' },
    { value: 'style.visibility', label: 'visibility style' },
    { value: 'custom', label: 'Кастомный атрибут' }
  ],
  
  // Операторы сравнения для правил
  OPERATORS: [
    { value: 'equals', label: 'Равно (===)' },
    { value: 'contains', label: 'Содержит' },
    { value: 'startsWith', label: 'Начинается с' },
    { value: 'endsWith', label: 'Заканчивается на' },
    { value: 'regex', label: 'RegExp' },
    { value: 'notEquals', label: 'Не равно' },
    { value: 'exists', label: 'Элемент существует' },
    { value: 'notExists', label: 'Элемент не существует' }
  ],
  
  // Значения статуса
  STATUS: {
    IDLE: 'idle',           // Ожидание
    WATCHING: 'watching',   // Активный мониторинг
    READY: 'ready',         // Условие выполнено ✅
    ERROR: 'error'          // Ошибка (элемент не найден и т.д.) ❌
  },
  
  // Цвета для UI
  COLORS: {
    idle: '#6b7280',
    watching: '#f59e0b',
    ready: '#10b981',
    error: '#ef4444'
  }
};