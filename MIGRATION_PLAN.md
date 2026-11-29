# PoE AutoTrader - План миграции Python → JavaScript (Electron)

**Дата создания:** Ноябрь 2025  
**Версия Python проекта:** 1.x (ML версия)  
**Версия JS проекта:** 1.0.0

---

## 📋 Обзор проекта

Автоматический трейдер для Path of Exile с ML детектом предметов (YOLO), подключением к Chrome WebSocket и автоматическими кликами.

### Основные функции Python проекта:
- ✅ ML детектор предметов (YOLO ONNX, DirectML, 93%+ точность)
- ✅ WebSocket подключение к Chrome CDP
- ✅ Автоматические клики (Ctrl+click)
- ✅ Teleport to HO (F5 после клика)
- ✅ Teleport Anyway
- ✅ UI на Tkinter

---

## 🎯 Tech Stack

| Компонент | Выбор | Версия |
|-----------|-------|--------|
| Framework | Electron | 28.x |
| UI | React + Vite | React 18.x, Vite 5.x |
| ML Runtime | onnxruntime-node | 1.30.0 (встроенный DirectML) |
| Chrome CDP | puppeteer-core | 21.x |
| Automation | nut.js | 1.7.x |
| Сборка .exe | electron-builder | 24.x |
| Язык | TypeScript | 5.3.x |

### Почему этот стек:
- **onnxruntime-node 1.30.0** - официальная поддержка DirectML на Windows
- **puppeteer-core** - управление Chrome через CDP без запуска браузера
- **nut.js** - современная alternative robotjs с TypeScript поддержкой

---

## 📂 Структура проекта

```
poe-autotrader-js/
├── src/
│   ├── main/                    # Electron Main Process
│   │   ├── index.ts             # Точка входа
│   │   ├── ipc-handlers.ts      # IPC обработчики
│   │   ├── tray.ts              # Системный трей
│   │   └── menu.ts              # Меню
│   │
│   ├── preload/                 # Preload Scripts
│   │   └── index.ts             # IPC мост
│   │
│   ├── renderer/                # React UI
│   │   ├── App.tsx              # Главный компонент
│   │   ├── main.tsx             # React entry
│   │   ├── index.html           # HTML template
│   │   ├── components/
│   │   │   ├── MainWindow.tsx   # Главное окно
│   │   │   ├── Checkboxes.tsx   # Чекбоксы настроек
│   │   │   ├── LogTabs.tsx      # Вкладки логов
│   │   │   ├── PingIndicator.tsx # Индикатор соединения
│   │   │   └── RegionSelector.tsx # Выбор области
│   │   ├── hooks/
│   │   │   ├── useState.ts      # Глобальное состояние
│   │   │   └── useSettings.ts   # Настройки
│   │   └── styles/
│   │       └── index.css        # Глобальные стили
│   │
│   ├── services/                # Core логика
│   │   ├── chrome/
│   │   │   ├── connector.ts     # Puppeteer подключение
│   │   │   ├── live-tabs.ts     # Поиск live вкладок
│   │   │   └── websocket.ts     # CDP WebSocket обработка
│   │   │
│   │   ├── ml/
│   │   │   ├── detector.ts      # ML Detector (YOLO)
│   │   │   ├── inference.ts     # ONNX Runtime wrapper
│   │   │   └── fallback.ts      # Color-based fallback
│   │   │
│   │   ├── automation/
│   │   │   ├── clicker.ts       # nut.js клики
│   │   │   ├── keyboard.ts      # Keyboard events
│   │   │   └── teleporter.ts    # Teleport логика
│   │   │
│   │   ├── state/
│   │   │   └── global-state.ts  # Глобальное состояние
│   │   │
│   │   └── utils/
│   │       ├── logger.ts        # Логирование
│   │       ├── config.ts        # Конфигурация (electron-store)
│   │       └── ping.ts          # Ping проверка
│   │
│   └── models/                  # ML модели
│       └── best.onnx            # YOLO модель (копия из Python)
│
├── resources/
│   └── icon.ico                 # Иконка приложения
│
├── package.json                 # Зависимости
├── tsconfig.json                # TypeScript конфиг
├── tsconfig.electron.json       # TypeScript для main process
├── vite.config.ts               # Vite конфиг
├── electron-builder.json        # Сборка .exe
└── README.md                    # Документация
```

---

## 🗓️ Детальный план миграции

### Этап 1: Базовая структура проекта
**Статус:** ⏳ Ожидает  
**Оценка:** 2 часа

| # | Задача | Файл | Описание |
|---|--------|------|----------|
| 1.1 | Инициализация проекта | package.json | Создать package.json с зависимостями |
| 1.2 | Конфиги TS | tsconfig.json, tsconfig.electron.json | Настройка компиляции |
| 1.3 | Vite конфиг | vite.config.ts | Dev server для React |
| 1.4 | Electron builder | electron-builder.json | Конфиг сборки .exe |
| 1.5 | Main process | src/main/index.ts | Создание окна, логирование |
| 1.6 | Preload | src/preload/index.ts | IPC мост |
| 1.7 | React entry | src/renderer/main.tsx, index.html | Базовая HTML+React |

### Этап 2: Chrome CDP сервисы
**Статус:** ⏳ Ожидает  
**Оценка:** 4 часа

| # | Задача | Файл | Описание |
|---|--------|------|----------|
| 2.1 | Puppeteer connector | src/services/chrome/connector.ts | Подключение к Chrome через remote-debugging |
| 2.2 | Live tabs finder | src/services/chrome/live-tabs.ts | Поиск /trade/search/live вкладок |
| 2.3 | CDP WebSocket | src/services/chrome/websocket.ts | Мониторинг Network/Console событий |
| 2.4 | Обработчики сообщений | - | handle_response_received, handle_console_log и т.д. |
| 2.5 | Интеграция с UI | - | Логирование в LogTabs |

**Python аналог:**
- `chrome/connection.py` → `chrome/connector.ts`, `live-tabs.ts`
- `chrome/websocket_handler.py` → `chrome/websocket.ts`

### Этап 3: ML Detector (YOLO + ONNX)
**Статус:** ⏳ Ожидает  
**Оценка:** 3 часа

| # | Задача | Файл | Описание |
|---|--------|------|----------|
| 3.1 | ONNX Runtime | src/services/ml/inference.ts | Загрузка модели, inference |
| 3.2 | Preprocessing | - | Letterbox resize, normalization, HWC→CHW |
| 3.3 | Postprocessing | - | NMS, confidence filtering, координаты |
| 3.4 | ML Detector | src/services/ml/detector.ts | Класс с fallback |
| 3.5 | Color fallback | src/services/ml/fallback.ts | Detection по фиолетовому цвету |
| 3.6 | Region support | - | Обрезание скриншота по region |

**Python аналог:**
- `ml_detector/inference_engine.py` → `ml/inference.ts`
- `automation/ml_item_detector.py` → `ml/detector.ts`

### Этап 4: Automation (клики и клавиатура)
**Статус:** ⏳ Ожидает  
**Оценка:** 2 часа

| # | Задача | Файл | Описание |
|---|--------|------|----------|
| 4.1 | nut.js clicker | src/services/automation/clicker.ts | Mouse click + Ctrl |
| 4.2 | nut.js keyboard | src/services/automation/keyboard.ts | Press F5, ESC |
| 4.3 | Click logic | - | wait_and_click_item логика |
| 4.4 | Teleport handlers | src/services/automation/teleporter.ts | Teleport Anyway, F5 after success |
| 4.5 | Region selector | - | Выбор области поиска |

**Python аналог:**
- `automation/clicker.py` → `automation/clicker.ts`, `keyboard.ts`
- `automation/teleporter.ts` (аналог из Python должен быть создан)

### Этап 5: State & Settings
**Статус:** ⏳ Ожидает  
**Оценка:** 2 часа

| # | Задача | Файл | Описание |
|---|--------|------|----------|
| 5.1 | Global state | src/services/state/global-state.ts | State management |
| 5.2 | Config storage | src/services/utils/config.ts | electron-store |
| 5.3 | Settings UI | src/renderer/components/Settings.tsx | UI для настроек |
| 5.4 | IPC handlers | src/main/ipc-handlers.ts | CRUD настроек |

**Python аналог:**
- `state/global_state.py` → `state/global-state.ts`
- `settings.py` → `utils/config.ts`

### Этап 6: UI компоненты
**Статус:** ⏳ Ожидает  
**Оценка:** 3 часа

| # | Задача | Файл | Описание |
|---|--------|------|----------|
| 6.1 | Main Window | src/renderer/components/MainWindow.tsx | Главное окно |
| 6.2 | Checkboxes | src/renderer/components/Checkboxes.tsx | Все чекбоксы |
| 6.3 | Log Tabs | src/renderer/components/LogTabs.tsx | Логи вкладок |
| 6.4 | Ping Indicator | src/renderer/components/PingIndicator.tsx | Статус соединения |
| 6.5 | Menu bar | src/main/menu.ts | Меню приложения |
| 6.6 | System tray | src/main/tray.ts | Трей иконка |

**Python аналог:**
- `ui/main_window.py` → все компоненты в renderer/
- `ui/ping_dialog.py` → PingIndicator
- `ui/region_selector.py` → RegionSelector

### Этап 7: Тестирование и сборка
**Статус:** ⏳ Ожидает  
**Оценка:** 3 часа

| # | Задача | Описание |
|---|--------|----------|
| 7.1 | Dev mode test | Запуск в режиме разработки |
| 7.2 | Функциональное тестирование | Все фичи работают |
| 7.3 | Сборка .exe | `npm run make` |
| 7.4 | Тест .exe | Проверка готового приложения |
| 7.5 | Debug оптимизация | Логи, обработка ошибок |

---

## 📊 Сопоставление Python → JavaScript

| Python модуль | JavaScript модуль | Статус |
|---------------|-------------------|--------|
| `__main__.py` | `main/index.ts` | ⏳ |
| `ui/main_window.py` | `renderer/components/MainWindow.tsx` | ⏳ |
| `ui/log_tab.py` | `renderer/components/LogTabs.tsx` | ⏳ |
| `ui/ping_dialog.py` | `renderer/components/PingIndicator.tsx` | ⏳ |
| `ui/region_selector.py` | `renderer/components/RegionSelector.tsx` | ⏳ |
| `chrome/connection.py` | `services/chrome/connector.ts` | ⏳ |
| `chrome/websocket_handler.py` | `services/chrome/websocket.ts` | ⏳ |
| `automation/ml_item_detector.py` | `services/ml/detector.ts` | ⏳ |
| `ml_detector/inference_engine.py` | `services/ml/inference.ts` | ⏳ |
| `automation/clicker.py` | `services/automation/clicker.ts` | ⏳ |
| `state/global_state.py` | `services/state/global-state.ts` | ⏳ |
| `utils/logger.py` | `services/utils/logger.ts` | ⏳ |
| `settings.py` | `services/utils/config.ts` | ⏳ |
| `automation/teleporter.py` | `services/automation/teleporter.ts` | ⏳ |

---

## ⚠️ Известные особенности и риски

### 1. DirectML в onnxruntime-node
- ✅ Встроен в официальный пакет 1.30.0
- ✅ Автоматически использует DmlExecutionProvider на Windows с DirectX 12
- ⚠️ Нужно протестировать реальную производительность

### 2. Screen Capture
- Python: PIL ImageGrab / mss
- JS: Electron desktopCapturer API
- ⚠️ Может потребоваться адаптация region selector

### 3. Puppeteer vs手动 WebSocket
- Python: ручное WebSocket подключение к Chrome
- JS: puppeteer-core управляет CDP
- ✅ Более надёжно, Puppeteer сам реконнектится

### 4. nut.js vs pyautogui
- nut.js более современный, но может иметь отличия
- ⚠️ Тестировать click delay и positioning

### 5. Сборка .exe
- Python: PyInstaller (относительно просто)
- JS: electron-builder (больше зависимостей)
- ⚠️ Нужен Visual C++ Redistributable

---

## 🎯 Критерии успеха

- [ ] Приложение запускается без ошибок
- [ ] Подключается к Chrome и находит live-search вкладки
- [ ] ML детектор работает с DirectML (или fallback на CPU)
- [ ] Клики по предметам выполняются корректно
- [ ] Все чекбоксы настроек работают
- [ ] Собранный .exe работает на Windows без Python

---

## 📝 Лог изменений

| Дата | Версия | Описание |
|------|--------|----------|
| 2025-11 | 1.0.0 | Начальный план миграции |

---

**План создан для поэтапной миграции Python проекта на JavaScript с использованием Electron.**