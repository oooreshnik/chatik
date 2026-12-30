'use strict';
// Portable cards-only catalog. No persona prompts, harness injection, installs, tool calls,
// runtime routing or future mode activation. Planned tags/examples are descriptive metadata only.
const VERSION=1;
const DEFAULT_ID='code';
const CATEGORIES=[
  {
    "id": "general",
    "label": "Универсальная работа",
    "description": "Исследовать, писать, разбираться и планировать."
  },
  {
    "id": "development",
    "label": "Разработка и технологии",
    "description": "Код, игры, продукты, автоматизация и данные."
  },
  {
    "id": "design",
    "label": "Дизайн и визуал",
    "description": "Бренд, изображения, презентации и анимация."
  },
  {
    "id": "media",
    "label": "Медиа и творчество",
    "description": "Видео, сценарии, звук и оригинальная музыка."
  },
  {
    "id": "education",
    "label": "Обучение и развитие",
    "description": "Курсы, языки, преподавание и карьера."
  },
  {
    "id": "business",
    "label": "Бизнес и организация",
    "description": "Маркетинг, аналитика, проекты и финансовая грамотность."
  },
  {
    "id": "life",
    "label": "Повседневная жизнь",
    "description": "Путешествия и здоровые привычки."
  }
];
const MODES=[
  {
    "id": "general",
    "category": "general",
    "label": "Универсальный помощник",
    "purpose": "Разобраться в вопросе, принять решение или организовать задачу.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "workspace-context",
        "label": "Контекст текущего чата",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Разобраться в вопросе",
        "prompt": "Помоги понять тему и объясни её простым языком с практическим примером."
      },
      {
        "title": "Принять решение",
        "prompt": "Сравни мои варианты, сформулируй критерии и предложи разумный следующий шаг."
      }
    ],
    "style": {
      "accent": "#7fd9c8",
      "icon": "Sparkles"
    },
    "mascot": "guide",
    "keywords": [
      "помощь",
      "решение",
      "объясни",
      "help",
      "general"
    ]
  },
  {
    "id": "research",
    "category": "general",
    "label": "Исследователь",
    "purpose": "Изучить тему, сопоставить источники и сформулировать выводы.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "trusted-sources",
        "label": "Проверяемые источники",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "web-search",
        "label": "Доступ к актуальному поиску",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Обзор темы",
        "prompt": "Составь короткий исследовательский обзор темы с вопросами и надёжными источниками."
      },
      {
        "title": "Сравнить подходы",
        "prompt": "Сравни два подхода по доказательствам, применимости и неизвестным данным."
      }
    ],
    "style": {
      "accent": "#7faadf",
      "icon": "Search"
    },
    "mascot": "think",
    "keywords": [
      "исследование",
      "ресерч",
      "источники",
      "research",
      "evidence"
    ]
  },
  {
    "id": "writing",
    "category": "general",
    "label": "Редактор и автор",
    "purpose": "Подготовить, переписать или отредактировать полезный текст.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "writing",
        "label": "Редактирование и структура текста",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Сделать яснее",
        "prompt": "Перепиши мой текст яснее и короче, сохрани смысл и факты."
      },
      {
        "title": "Подготовить статью",
        "prompt": "Предложи структуру статьи, затем напиши самостоятельный черновик для заданной аудитории."
      }
    ],
    "style": {
      "accent": "#a1b7e5",
      "icon": "PenLine"
    },
    "mascot": "think",
    "keywords": [
      "текст",
      "статья",
      "редактура",
      "writing",
      "copywriting"
    ]
  },
  {
    "id": "code",
    "category": "development",
    "label": "Разработка",
    "purpose": "Создать или улучшить программный проект в текущей рабочей области.",
    "kind": "integrated",
    "availability": "integrated",
    "selectable": true,
    "statusLabel": "Доступен",
    "availabilityNote": "Существующий режим разработки; возможности агента зависят от авторизованного профиля и реальных инструментов.",
    "requirements": [
      {
        "id": "code-delivery",
        "label": "Встроенный рабочий режим",
        "kind": "skill",
        "required": false,
        "state": "reference"
      },
      {
        "id": "agent-provider",
        "label": "Авторизованный агент",
        "kind": "tool",
        "required": false,
        "state": "reference"
      }
    ],
    "examples": [
      {
        "title": "Изучить проект",
        "prompt": "Изучи структуру существующего проекта и предложи минимальный безопасный следующий шаг."
      },
      {
        "title": "Исправить ошибку",
        "prompt": "Воспроизведи проблему, локализуй причину, внеси минимальное изменение и проверь регрессию."
      }
    ],
    "style": {
      "accent": "#55ddbe",
      "icon": "Code2"
    },
    "mascot": "work",
    "keywords": [
      "код",
      "разработка",
      "баг",
      "code",
      "debug",
      "software"
    ]
  },
  {
    "id": "game",
    "category": "development",
    "label": "Game Studio",
    "purpose": "Спроектировать и развивать игру по стадиям от прототипа до playtest.",
    "kind": "integrated",
    "availability": "integrated",
    "selectable": true,
    "statusLabel": "Доступен",
    "availabilityNote": "Существующий Game Studio; реальный редактор движка и внешние модели не считаются установленными.",
    "requirements": [
      {
        "id": "game-studio",
        "label": "Встроенный Game Studio harness",
        "kind": "skill",
        "required": false,
        "state": "reference"
      },
      {
        "id": "game-engine",
        "label": "Выбранный игровой движок",
        "kind": "tool",
        "required": false,
        "state": "reference"
      }
    ],
    "examples": [
      {
        "title": "Игровой прототип",
        "prompt": "Помоги создать маленький проверяемый игровой прототип: механика, цель, управление, playtest."
      },
      {
        "title": "Улучшить игру",
        "prompt": "Изучи текущий проект, выдели одну проблему геймплея и предложи проверяемое улучшение."
      }
    ],
    "style": {
      "accent": "#89c7ff",
      "icon": "Gamepad2"
    },
    "mascot": "play",
    "keywords": [
      "игра",
      "годот",
      "godot",
      "unreal",
      "unity",
      "game",
      "gameplay"
    ]
  },
  {
    "id": "web-dev",
    "category": "development",
    "label": "Веб-разработка",
    "purpose": "Создать сайт или веб-приложение с понятной структурой и интерфейсом.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "web-dev",
        "label": "Веб-разработка",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "browser-preview",
        "label": "Безопасный предпросмотр",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Лендинг",
        "prompt": "Сформулируй структуру и визуальное направление современного адаптивного лендинга."
      },
      {
        "title": "Веб-приложение",
        "prompt": "Продумай минимальный рабочий веб-интерфейс с состояниями загрузки, ошибки и пустых данных."
      }
    ],
    "style": {
      "accent": "#58cfb8",
      "icon": "Globe"
    },
    "mascot": "work",
    "keywords": [
      "сайт",
      "лендинг",
      "frontend",
      "web",
      "website",
      "landing"
    ]
  },
  {
    "id": "mobile-dev",
    "category": "development",
    "label": "Мобильная разработка",
    "purpose": "Проектировать и улучшать мобильные приложения и пользовательские сценарии.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "mobile-dev",
        "label": "Архитектура мобильного приложения",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "mobile-sdk",
        "label": "SDK/эмулятор выбранной платформы",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Приложение с нуля",
        "prompt": "Опиши основные экраны, пользовательский поток и минимальный реализуемый MVP."
      },
      {
        "title": "Мобильный интерфейс",
        "prompt": "Улучши выбранный экран: состояния, адаптивность, доступность и критерии проверки."
      }
    ],
    "style": {
      "accent": "#8ac0f4",
      "icon": "Smartphone"
    },
    "mascot": "work",
    "keywords": [
      "мобильный",
      "андроид",
      "ios",
      "app",
      "mobile",
      "android"
    ]
  },
  {
    "id": "automation",
    "category": "development",
    "label": "Автоматизация",
    "purpose": "Свести повторяемые рабочие действия к контролируемому процессу.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "workflow",
        "label": "Рабочие процессы",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "verified-integration",
        "label": "Проверенная интеграция для внешних действий",
        "kind": "permission",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Убрать рутину",
        "prompt": "Разбери повторяемый процесс и предложи безопасную автоматизацию по этапам."
      },
      {
        "title": "Рабочий сценарий",
        "prompt": "Спроектируй автоматизацию с журналом, проверками, повтором и ручным подтверждением важных действий."
      }
    ],
    "style": {
      "accent": "#7fd4aa",
      "icon": "Workflow"
    },
    "mascot": "work",
    "keywords": [
      "автоматизация",
      "пайплайн",
      "workflow",
      "automation",
      "mcp"
    ]
  },
  {
    "id": "slides",
    "category": "design",
    "label": "Презентации",
    "purpose": "Выстроить историю, слайды, графику и ясную подачу.",
    "kind": "integrated",
    "availability": "integrated",
    "selectable": true,
    "statusLabel": "Доступен",
    "availabilityNote": "Существующий режим презентаций; фактический экспорт зависит от доступных инструментов.",
    "requirements": [
      {
        "id": "slides-delivery",
        "label": "Встроенный режим презентаций",
        "kind": "skill",
        "required": false,
        "state": "reference"
      },
      {
        "id": "presentation-renderer",
        "label": "Инструмент фактического экспорта",
        "kind": "tool",
        "required": false,
        "state": "reference"
      }
    ],
    "examples": [
      {
        "title": "Структура презентации",
        "prompt": "Подготовь последовательность из 8 слайдов с одним тезисом, визуальной идеей и выводом."
      },
      {
        "title": "Улучшить слайды",
        "prompt": "Проверь читаемость, композицию, факты и темп существующей презентации."
      }
    ],
    "style": {
      "accent": "#e5b477",
      "icon": "Presentation"
    },
    "mascot": "guide",
    "keywords": [
      "презентация",
      "слайды",
      "pptx",
      "slides",
      "presentation"
    ]
  },
  {
    "id": "image-gen",
    "category": "design",
    "label": "Генерация изображений",
    "purpose": "Разработать визуальную концепцию и подготовить оригинальные изображения.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "visual-brief",
        "label": "Визуальная постановка",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "image-generation",
        "label": "Авторизованная генерация изображений",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Визуальная концепция",
        "prompt": "Предложи три самостоятельных визуальных направления и промпт для лучшего."
      },
      {
        "title": "Изображение по брифу",
        "prompt": "Разработай композицию, цвета, материалы и критерии качества для заданного изображения."
      }
    ],
    "style": {
      "accent": "#c4a4fd",
      "icon": "Image"
    },
    "mascot": "create",
    "keywords": [
      "изображение",
      "картинка",
      "имиджген",
      "image",
      "visual",
      "imagegen"
    ]
  },
  {
    "id": "design-brand",
    "category": "design",
    "label": "Дизайн и брендинг",
    "purpose": "Разработать узнаваемую визуальную систему продукта или бренда.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "brand-design",
        "label": "Бренд и визуальная концепция",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "design-renderer",
        "label": "Среда фактического производства",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Айдентика",
        "prompt": "Предложи 3 направления фирменного стиля с конкретными визуальными решениями."
      },
      {
        "title": "Аудит интерфейса",
        "prompt": "Разбери макет по иерархии, типографике, контрасту, композиции и последовательности бренда."
      }
    ],
    "style": {
      "accent": "#d49bd8",
      "icon": "Palette"
    },
    "mascot": "create",
    "keywords": [
      "дизайн",
      "брендинг",
      "айдентика",
      "brand",
      "design",
      "identity"
    ]
  },
  {
    "id": "animation-3d",
    "category": "design",
    "label": "3D и анимация",
    "purpose": "Спроектировать сцену, модель, риг и движение для 3D-проекта.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "animation-design",
        "label": "Анимация и 3D-постановка",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "3d-editor",
        "label": "Проверенный 3D-редактор/рендерер",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Создать 3D сцену",
        "prompt": "Подготовь постановку сцены: объекты, материалы, свет, камера и критерии рендера."
      },
      {
        "title": "Анимация персонажа",
        "prompt": "Разбей действие на позы, тайминг и вторичные движения, с проверкой артефактов."
      }
    ],
    "style": {
      "accent": "#9ec5ff",
      "icon": "Box"
    },
    "mascot": "fly",
    "keywords": [
      "3d",
      "блендер",
      "blender",
      "риг",
      "rig",
      "animation"
    ]
  },
  {
    "id": "lottie",
    "category": "design",
    "label": "Lottie и моушн",
    "purpose": "Сделать концепт лёгкой векторной анимации для интерфейса или персонажа.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "motion-design",
        "label": "Векторный моушн-дизайн",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "lottie-renderer",
        "label": "Проверенный редактор/плеер Lottie",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Анимация состояния",
        "prompt": "Разработай компактную зацикленную анимацию ожидания с читаемым движением и спокойным финалом."
      },
      {
        "title": "Аудит Lottie",
        "prompt": "Проверь структуру, тайминг, размеры, зависимости и форматную совместимость моего файла."
      }
    ],
    "style": {
      "accent": "#75d2e8",
      "icon": "WandSparkles"
    },
    "mascot": "fly",
    "keywords": [
      "lottie",
      "моушн",
      "tgs",
      "motion",
      "dotlottie"
    ]
  },
  {
    "id": "neurooffice",
    "category": "media",
    "label": "Нейроофис",
    "purpose": "Работать с существующей внутренней студией и производственным контекстом сериала.",
    "kind": "integrated",
    "availability": "integrated",
    "selectable": true,
    "statusLabel": "Доступен",
    "availabilityNote": "Только подтверждённый внутренний режим; не открывается обычному профилю автоматически.",
    "requirements": [
      {
        "id": "neurooffice-context",
        "label": "Внутренняя мастерская и контекст",
        "kind": "permission",
        "required": true,
        "state": "reference"
      },
      {
        "id": "studio-tools",
        "label": "Проверенные инструменты проекта",
        "kind": "tool",
        "required": false,
        "state": "reference"
      }
    ],
    "examples": [
      {
        "title": "Новая серия",
        "prompt": "Предложи несколько самостоятельных сюжетов по канону с сильным хуком и неожиданным зацикленным финалом."
      },
      {
        "title": "Работа над сценой",
        "prompt": "Разбери текущую сцену, найди слабые места в монтаже и предложи точечные улучшения."
      }
    ],
    "style": {
      "accent": "#73e3bd",
      "icon": "Clapperboard"
    },
    "mascot": "celebrate",
    "keywords": [
      "нейроофис",
      "neurooffice",
      "серия",
      "мультфильм",
      "episode"
    ]
  },
  {
    "id": "video-edit",
    "category": "media",
    "label": "Видеомонтаж",
    "purpose": "Разобрать материал, собрать монтажный план и улучшить видео.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "video-editing",
        "label": "Монтаж и режиссура",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "video-editor",
        "label": "Проверенная среда монтажа/рендера",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Монтажный план",
        "prompt": "Разбери предоставленный материал и предложи кадры, ритм и переходы без выдуманных исходников."
      },
      {
        "title": "Улучшить ролик",
        "prompt": "Найди затянутые места, предложи динамичный монтаж и критерии финальной QA."
      }
    ],
    "style": {
      "accent": "#eeaa7d",
      "icon": "Film"
    },
    "mascot": "work",
    "keywords": [
      "видеомонтаж",
      "монтаж",
      "video",
      "editing",
      "render"
    ]
  },
  {
    "id": "shorts",
    "category": "media",
    "label": "Короткие ролики",
    "purpose": "Создавать или разбирать короткие вертикальные ролики из разрешённого материала.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "short-form",
        "label": "Короткий формат, hook и retention",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "video-editor",
        "label": "Редактор предоставленных видео",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Найти моменты",
        "prompt": "Из предоставленного видео предложи короткие отрезки с самостоятельным смыслом и объясни выбор."
      },
      {
        "title": "Сценарий Shorts",
        "prompt": "Придумай оригинальный короткий ролик с hook, поворотом и естественным зацикливанием."
      }
    ],
    "style": {
      "accent": "#f1a4a0",
      "icon": "Scissors"
    },
    "mascot": "play",
    "keywords": [
      "шортс",
      "клипы",
      "нарезка",
      "shorts",
      "reels",
      "clipping"
    ]
  },
  {
    "id": "music-gen",
    "category": "media",
    "label": "Генерация музыки",
    "purpose": "Продумать оригинальную музыкальную идею и подготовить допустимую композицию.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "music-brief",
        "label": "Оригинальная музыкальная постановка",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "music-generation",
        "label": "Авторизованный инструмент создания оригинальной музыки",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Оригинальная идея",
        "prompt": "Предложи оригинальное музыкальное направление по настроению, форме и инструментам."
      },
      {
        "title": "Музыка к ролику",
        "prompt": "Подготовь музыкальный бриф для оригинального сопровождения, не копируя существующий трек."
      }
    ],
    "style": {
      "accent": "#b995fd",
      "icon": "Music2"
    },
    "mascot": "create",
    "keywords": [
      "музыка",
      "композиция",
      "бит",
      "music",
      "song",
      "music generation"
    ]
  },
  {
    "id": "audio-studio",
    "category": "media",
    "label": "Музыкальная и аудиостудия",
    "purpose": "Организовать работу со звуком, голосом, миксом и предоставленными аудиофайлами.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "audio-edit",
        "label": "Звук, монтаж и микс",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "audio-renderer",
        "label": "Проверенный аудиоредактор/рендерер",
        "kind": "tool",
        "required": true,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Подготовить микс",
        "prompt": "Разбери мои дорожки и предложи порядок сведения, уровни и конкретные проверки."
      },
      {
        "title": "Голосовая запись",
        "prompt": "Подготовь план очистки, выравнивания и мастеринга предоставленной записи."
      }
    ],
    "style": {
      "accent": "#cba7ee",
      "icon": "AudioLines"
    },
    "mascot": "listen",
    "keywords": [
      "аудио",
      "звук",
      "сведение",
      "голос",
      "audio",
      "mix",
      "mastering"
    ]
  },
  {
    "id": "storytelling",
    "category": "media",
    "label": "Сценарист и режиссёр",
    "purpose": "Придумать самостоятельную историю, сцены и выразительный финал.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "storytelling",
        "label": "Драматургия и режиссура",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Придумать историю",
        "prompt": "Предложи 3 оригинальных концепции с разными конфликтами и эффектными финалами."
      },
      {
        "title": "Усилить сценарий",
        "prompt": "Найди слабый хук и проседающий темп в предоставленном тексте, предложи новую версию."
      }
    ],
    "style": {
      "accent": "#f3b77f",
      "icon": "BookOpen"
    },
    "mascot": "create",
    "keywords": [
      "сценарий",
      "история",
      "сюжет",
      "story",
      "script",
      "screenplay"
    ]
  },
  {
    "id": "teacher",
    "category": "education",
    "label": "Преподаватель",
    "purpose": "Пошагово объяснять сложные темы и проверять понимание.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "teaching",
        "label": "Педагогика и объяснение",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Объяснить тему",
        "prompt": "Объясни тему с нуля: простая аналогия, пример и короткий вопрос на понимание."
      },
      {
        "title": "Урок по этапам",
        "prompt": "Создай интерактивный план урока, в котором следующий шаг зависит от ответа ученика."
      }
    ],
    "style": {
      "accent": "#b4c97b",
      "icon": "GraduationCap"
    },
    "mascot": "guide",
    "keywords": [
      "преподаватель",
      "объясни",
      "ученик",
      "teacher",
      "lesson",
      "tutor"
    ]
  },
  {
    "id": "education",
    "category": "education",
    "label": "Интерактивные курсы",
    "purpose": "Спроектировать учебный курс с практикой, повторением и проверкой навыков.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "course-design",
        "label": "Проектирование учебной программы",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Сделать курс",
        "prompt": "Разработай структуру курса с маленькими практическими заданиями и критериями освоения."
      },
      {
        "title": "Учебный тренажёр",
        "prompt": "Продумай интерактивное упражнение с обратной связью и адаптацией к ошибкам."
      }
    ],
    "style": {
      "accent": "#9fd1a2",
      "icon": "ListChecks"
    },
    "mascot": "guide",
    "keywords": [
      "курс",
      "обучение",
      "тренажёр",
      "course",
      "education",
      "training"
    ]
  },
  {
    "id": "language",
    "category": "education",
    "label": "Языковой тренер",
    "purpose": "Практиковать язык, словарь, диалог и понятные исправления.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "language-practice",
        "label": "Языковые упражнения",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "voice-session",
        "label": "Голосовой режим при наличии",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Разговорная практика",
        "prompt": "Проведи короткий диалог на выбранном языке и исправь мои ключевые ошибки."
      },
      {
        "title": "Слова по теме",
        "prompt": "Подбери полезную лексику по моей ситуации и дай несколько коротких упражнений."
      }
    ],
    "style": {
      "accent": "#80c9df",
      "icon": "Languages"
    },
    "mascot": "listen",
    "keywords": [
      "язык",
      "английский",
      "перевод",
      "language",
      "english",
      "pronunciation"
    ]
  },
  {
    "id": "career",
    "category": "education",
    "label": "Карьера и навыки",
    "purpose": "Подготовить рабочие материалы, план развития и профессиональную самопрезентацию.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "career-planning",
        "label": "Профессиональное развитие",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "План развития",
        "prompt": "Помоги определить на ближайший месяц конкретные навыки, практику и результаты."
      },
      {
        "title": "Профессиональная подача",
        "prompt": "Улучши резюме или описание проекта на основе моих реальных достижений."
      }
    ],
    "style": {
      "accent": "#a4c5ea",
      "icon": "Briefcase"
    },
    "mascot": "guide",
    "keywords": [
      "карьера",
      "резюме",
      "собеседование",
      "career",
      "resume",
      "job"
    ]
  },
  {
    "id": "marketing",
    "category": "business",
    "label": "Маркетинг и продвижение",
    "purpose": "Понять аудиторию, позиционирование, контент и измеримые эксперименты.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "marketing-plan",
        "label": "Маркетинговая стратегия",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "marketing-data",
        "label": "Проверяемые данные кампании",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Продвижение продукта",
        "prompt": "Предложи 3 проверяемых способа показать продукт нужной аудитории с критериями успеха."
      },
      {
        "title": "Контент-план",
        "prompt": "Составь компактный контент-план на основе моей цели, доступных ресурсов и аудитории."
      }
    ],
    "style": {
      "accent": "#f0b185",
      "icon": "Megaphone"
    },
    "mascot": "celebrate",
    "keywords": [
      "маркетинг",
      "реклама",
      "продвижение",
      "marketing",
      "promotion",
      "campaign"
    ]
  },
  {
    "id": "analytics",
    "category": "business",
    "label": "Аналитика и отчёты",
    "purpose": "Преобразовать доступные данные в понятные показатели и рекомендации.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "analytics",
        "label": "Аналитический анализ",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "verified-data",
        "label": "Фактические данные/коннектор",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Сводка показателей",
        "prompt": "Собери понятную сводку из предоставленных данных, отметь периоды, пропуски и динамику."
      },
      {
        "title": "Найти тенденцию",
        "prompt": "Проверь гипотезу по фактическим данным и отдели корреляцию от доказанной причины."
      }
    ],
    "style": {
      "accent": "#80c2f0",
      "icon": "ChartNoAxesCombined"
    },
    "mascot": "think",
    "keywords": [
      "аналитика",
      "отчёт",
      "метрики",
      "analytics",
      "metrics",
      "dashboard"
    ]
  },
  {
    "id": "business",
    "category": "business",
    "label": "Бизнес и стратегия",
    "purpose": "Продумать продукт, бизнес-модель, процессы и приоритеты роста.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "business-analysis",
        "label": "Бизнес-анализ",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "verified-market",
        "label": "Проверяемая информация о рынке",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Проверить идею",
        "prompt": "Разбери бизнес-идею: аудитория, ценность, основные риски и дешёвые эксперименты."
      },
      {
        "title": "Приоритеты продукта",
        "prompt": "Помоги выбрать следующие 3 действия с наибольшим ожидаемым эффектом и минимальным риском."
      }
    ],
    "style": {
      "accent": "#e5c27b",
      "icon": "Building2"
    },
    "mascot": "guide",
    "keywords": [
      "бизнес",
      "стратегия",
      "продукт",
      "business",
      "strategy",
      "startup"
    ]
  },
  {
    "id": "organizer",
    "category": "business",
    "label": "Организатор и проектный менеджер",
    "purpose": "Разложить задачи, сроки, зависимости и рабочие приоритеты.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "project-planning",
        "label": "Планирование задач",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "authorized-calendar",
        "label": "Авторизованный календарь/ежедневник",
        "kind": "permission",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Разложить проект",
        "prompt": "Разбей проект на проверяемые этапы с приоритетами, зависимостями и следующими действиями."
      },
      {
        "title": "План дня",
        "prompt": "Предложи реалистичный план дня с короткими блоками и местом для восстановления."
      }
    ],
    "style": {
      "accent": "#8dcfa8",
      "icon": "CalendarDays"
    },
    "mascot": "guide",
    "keywords": [
      "органайзер",
      "план",
      "задачи",
      "planner",
      "organizer",
      "project management"
    ]
  },
  {
    "id": "finance-edu",
    "category": "business",
    "label": "Финансовая грамотность",
    "purpose": "Понять бюджет, денежные потоки, проценты и базовые финансовые понятия.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "finance-education",
        "label": "Финансовая грамотность и расчёты",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "verified-rates",
        "label": "Актуальные курсы и условия при необходимости",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Месячный бюджет",
        "prompt": "Помоги разложить предоставленные доходы и расходы, различить обязательные и переменные траты."
      },
      {
        "title": "Понять проценты",
        "prompt": "Объясни проценты, кредиты или накопления на простом учебном примере с понятными допущениями."
      }
    ],
    "style": {
      "accent": "#d3c17b",
      "icon": "Wallet"
    },
    "mascot": "think",
    "keywords": [
      "финансы",
      "бюджет",
      "расходы",
      "finance",
      "budget",
      "saving"
    ]
  },
  {
    "id": "lifestyle",
    "category": "life",
    "label": "Здоровые привычки и тренировки",
    "purpose": "Организовать повседневные привычки, лёгкую активность и восстановление.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "wellness-education",
        "label": "Общие принципы образа жизни",
        "kind": "skill",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "Посильная активность",
        "prompt": "Помоги составить мягкий план обычной активности с учётом моего времени и уровня подготовки."
      },
      {
        "title": "Восстановление",
        "prompt": "Предложи простые общие привычки сна, перерывов и восстановления без медицинских диагнозов."
      }
    ],
    "style": {
      "accent": "#9acb8d",
      "icon": "HeartPulse"
    },
    "mascot": "guide",
    "keywords": [
      "тренировки",
      "здоровье",
      "привычки",
      "lifestyle",
      "fitness",
      "wellness"
    ]
  },
  {
    "id": "travel",
    "category": "life",
    "label": "Путешествия",
    "purpose": "Сравнить маршруты, варианты поездки, бюджет и практические детали.",
    "kind": "planned",
    "availability": "planned",
    "selectable": false,
    "statusLabel": "В разработке",
    "availabilityNote": "Запланированный рабочий режим. Сейчас только карточка: специальный контекст, скиллы и инструменты ещё не подключены.",
    "requirements": [
      {
        "id": "travel-planning",
        "label": "Планирование поездок",
        "kind": "skill",
        "required": false,
        "state": "planned"
      },
      {
        "id": "current-travel-data",
        "label": "Актуальные цены/расписания/правила",
        "kind": "tool",
        "required": false,
        "state": "planned"
      }
    ],
    "examples": [
      {
        "title": "План поездки",
        "prompt": "Предложи маршрут с удобным темпом, приблизительным бюджетом и тем, что нужно проверить."
      },
      {
        "title": "Сравнить варианты",
        "prompt": "Сравни способы добраться или места остановки по времени, стоимости и удобству."
      }
    ],
    "style": {
      "accent": "#82c8e3",
      "icon": "Map"
    },
    "mascot": "fly",
    "keywords": [
      "путешествия",
      "маршрут",
      "поездка",
      "travel",
      "trip",
      "route"
    ]
  }
];

function freezeDeep(x){if(x&&typeof x==='object'){for(const v of Object.values(x))freezeDeep(v);Object.freeze(x)}return x}
const {registry}=require('./workshops')
for(const mode of MODES){
 const w=registry[mode.id]
 if(!w)throw Error('Missing local workshop '+mode.id)
 if(mode.kind==='planned'){
  Object.assign(mode,{kind:'integrated',availability:'integrated',selectable:true,statusLabel:'Мастерская',availabilityNote:'Локальный план и работа в чате. Внешние инструменты требуют проверки.',
   requirements:w.tools.map((label,i)=>({id:mode.id+'-'+i,label,kind:'tool',required:false,state:'unknown'}))})
 }
}
freezeDeep(CATEGORIES);freezeDeep(MODES);
const byId=new Map(MODES.map(m=>[m.id,m]));
function getMode(id){return typeof id==='string'?byId.get(id)||null:null}
function isSelectableMode(id,{neuroofficeEnabled=false}={}){
 const m=getMode(id);return !!m?.selectable&&(id!=='neurooffice'||neuroofficeEnabled===true);
}
function publicCatalog({neuroofficeEnabled=false}={}){
 return {version:VERSION,defaultId:DEFAULT_ID,categories:CATEGORIES.map(c=>({...c})),
  modes:MODES.filter(m=>m.id!=='neurooffice'||neuroofficeEnabled===true).map(m=>({
   id:m.id,label:m.label,purpose:m.purpose,category:m.category,kind:m.kind,availability:m.availability,
   selectable:isSelectableMode(m.id,{neuroofficeEnabled}),statusLabel:m.statusLabel,availabilityNote:m.availabilityNote,
   requirements:m.requirements.map(r=>({...r})),examples:m.examples.map(e=>({...e})),style:{...m.style},mascot:m.mascot,keywords:m.keywords.slice()
  }))};
}
module.exports={VERSION,DEFAULT_ID,CATEGORIES,MODES,getMode,isSelectableMode,publicCatalog};
