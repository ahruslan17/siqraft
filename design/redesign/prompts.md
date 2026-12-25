# RD00 — промпты для макетов главного экрана

Модель: `gpt-image-2.5-flare` (backend вернул PNG 1672×941, 16:9).
Ниже — полные промпты, которые отправлялись в генерацию: общий блок + стилевой блок варианта.

## A — «тёмная студия» → `mockup-a-dark.png`

```text
A single high-fidelity UI screenshot of an original modern desktop application called "Siqraft", 16:9, crisp,
pixel-perfect, like a real product shot on a Dribbble showcase, no device frame, no perspective, flat front view.
Siqraft is an editor of quiz-show question packs with a built-in AI agent. Interface language is Russian; all
text must be short, readable and spelled exactly as given in quotes. Three columns under a slim top bar:

TOP BAR: small app logo mark, file name "Прага и окрестности.siq" with a small dot "не сохранено", stats
"3 раунда · 9 тем · 34 вопроса"; on the right icon buttons undo, redo, history, then buttons "Медиа",
"Предпросмотр", primary button "Проверить", and icons theme, settings.

LEFT COLUMN (package tree, ~20% width): search field "Поиск"; tree: "Раунд 1" with themes "Прага",
"Чешская кухня", "Города Чехии"; under "Прага" questions as rows with a price and a short title:
"100 Какой чешский город…", "200 На какой реке стоит Прага?", "300 Как называется главная площадь…" (selected),
"400 Сколько пролётов у Карлова моста?", "500 Какой пражский замок…"; small image/sound icons on some rows;
"Раунд 2" collapsed. At the bottom small add buttons "Раунд", "Тема", "Вопрос".

CENTER (question editor, ~50% width): breadcrumb "Раунд 1 › Прага › 300"; price "300" and dropdowns
"Обычный" (question type) and "Текст" (answer type); a large question text "Как называется главная площадь Праги
с астрономическими часами?" with an attached image thumbnail of an old town square; section "Правильный ответ"
with one answer chip "Староместская площадь"; section "Неправильные ответы" empty with "+ Добавить"; fields
"Комментарий" and "Комментарий для ведущего".

RIGHT COLUMN (AI agent chat, ~30% width): header "Агент" with a model name "deepseek-v4"; user bubble
"Сделай вопрос про Прагу"; agent message "Сейчас посмотрю пакет и добавлю вопрос."; a compact plan card with
three steps (two done, one in progress); a small tool-call card "question.add · Раунд 1 / Прага"; agent message
"Добавил вопрос и проверил пакет."; quick action chips "Сгенерировать тему", "Проверить факты", "Найти дубли";
an input field "Задание агенту… @ — упомянуть узел" with a send button.

Design rules: generous spacing, clear hierarchy, few borders (separate areas by surface tone and spacing, not by
boxes inside boxes), no native-looking selects, consistent 8px grid, rounded corners 10–12px, one modern
geometric sans-serif font, prices in a tabular/monospace style. Original design: do not imitate any existing
product, logo or brand.

Style: dark theme by default. Deep near-black blue-grey background (#0e1116 range), slightly lighter layered
panels, subtle 1px hairlines only where needed, soft glow of an indigo-to-teal accent on the primary button and
on the selected tree row, agent elements tinted soft violet, correct answer tinted soft green. Calm, focused,
premium developer-tool feel.
```

## B — «светлая и воздушная» → `mockup-b-light.png`

```text
A single high-fidelity UI screenshot of an original modern desktop application called "Siqraft", 16:9, crisp,
pixel-perfect, like a real product shot on a Dribbble showcase, no device frame, no perspective, flat front view.
Siqraft is an editor of quiz-show question packs with a built-in AI agent. Interface language is Russian; all
text must be short, readable and spelled exactly as given in quotes. Three columns under a slim top bar:

TOP BAR: small app logo mark, file name "Прага и окрестности.siq" with a small dot "не сохранено", stats
"3 раунда · 9 тем · 34 вопроса"; on the right icon buttons undo, redo, history, then buttons "Медиа",
"Предпросмотр", primary button "Проверить", and icons theme, settings.

LEFT COLUMN (package tree, ~20% width): search field "Поиск"; tree: "Раунд 1" with themes "Прага",
"Чешская кухня", "Города Чехии"; under "Прага" questions as rows with a price and a short title:
"100 Какой чешский город…", "200 На какой реке стоит Прага?", "300 Как называется главная площадь…" (selected),
"400 Сколько пролётов у Карлова моста?", "500 Какой пражский замок…"; small image/sound icons on some rows;
"Раунд 2" collapsed. At the bottom small add buttons "Раунд", "Тема", "Вопрос".

CENTER (question editor, ~50% width): breadcrumb "Раунд 1 › Прага › 300"; price "300" and dropdowns
"Обычный" (question type) and "Текст" (answer type); a large question text "Как называется главная площадь Праги
с астрономическими часами?" with an attached image thumbnail of an old town square; section "Правильный ответ"
with one answer chip "Староместская площадь"; section "Неправильные ответы" empty with "+ Добавить"; fields
"Комментарий" and "Комментарий для ведущего".

RIGHT COLUMN (AI agent chat, ~30% width): header "Агент" with a model name "deepseek-v4"; user bubble
"Сделай вопрос про Прагу"; agent message "Сейчас посмотрю пакет и добавлю вопрос."; a compact plan card with
three steps (two done, one in progress); a small tool-call card "question.add · Раунд 1 / Прага"; agent message
"Добавил вопрос и проверил пакет."; quick action chips "Сгенерировать тему", "Проверить факты", "Найти дубли";
an input field "Задание агенту… @ — упомянуть узел" with a send button.

Design rules: generous spacing, clear hierarchy, few borders (separate areas by surface tone and spacing, not by
boxes inside boxes), no native-looking selects, consistent 8px grid, rounded corners 10–12px, one modern
geometric sans-serif font, prices in a tabular/monospace style. Original design: do not imitate any existing
product, logo or brand.

Style: light theme. Warm off-white background (#faf8f5 range), white content surface with very soft shadow,
almost no borders, typography-led layout with large question text, a single saturated accent colour (deep
blue-violet) used sparingly, agent column on a faintly tinted surface. Calm, airy, editorial feel.
```

## C — «игровая и яркая» → `mockup-c-bold.png`

```text
A single high-fidelity UI screenshot of an original modern desktop application called "Siqraft", 16:9, crisp,
pixel-perfect, like a real product shot on a Dribbble showcase, no device frame, no perspective, flat front view.
Siqraft is an editor of quiz-show question packs with a built-in AI agent. Interface language is Russian; all
text must be short, readable and spelled exactly as given in quotes. Three columns under a slim top bar:

TOP BAR: small app logo mark, file name "Прага и окрестности.siq" with a small dot "не сохранено", stats
"3 раунда · 9 тем · 34 вопроса"; on the right icon buttons undo, redo, history, then buttons "Медиа",
"Предпросмотр", primary button "Проверить", and icons theme, settings.

LEFT COLUMN (package tree, ~20% width): search field "Поиск"; tree: "Раунд 1" with themes "Прага",
"Чешская кухня", "Города Чехии"; under "Прага" questions as rows with a price and a short title:
"100 Какой чешский город…", "200 На какой реке стоит Прага?", "300 Как называется главная площадь…" (selected),
"400 Сколько пролётов у Карлова моста?", "500 Какой пражский замок…"; small image/sound icons on some rows;
"Раунд 2" collapsed. At the bottom small add buttons "Раунд", "Тема", "Вопрос".

CENTER (question editor, ~50% width): breadcrumb "Раунд 1 › Прага › 300"; price "300" and dropdowns
"Обычный" (question type) and "Текст" (answer type); a large question text "Как называется главная площадь Праги
с астрономическими часами?" with an attached image thumbnail of an old town square; section "Правильный ответ"
with one answer chip "Староместская площадь"; section "Неправильные ответы" empty with "+ Добавить"; fields
"Комментарий" and "Комментарий для ведущего".

RIGHT COLUMN (AI agent chat, ~30% width): header "Агент" with a model name "deepseek-v4"; user bubble
"Сделай вопрос про Прагу"; agent message "Сейчас посмотрю пакет и добавлю вопрос."; a compact plan card with
three steps (two done, one in progress); a small tool-call card "question.add · Раунд 1 / Прага"; agent message
"Добавил вопрос и проверил пакет."; quick action chips "Сгенерировать тему", "Проверить факты", "Найти дубли";
an input field "Задание агенту… @ — упомянуть узел" with a send button.

Design rules: generous spacing, clear hierarchy, few borders (separate areas by surface tone and spacing, not by
boxes inside boxes), no native-looking selects, consistent 8px grid, rounded corners 10–12px, one modern
geometric sans-serif font, prices in a tabular/monospace style. Original design: do not imitate any existing
product, logo or brand.

Style: energetic quiz-show mood but still a clean, usable work tool. Deep navy background, prices rendered as
glossy rounded tiles like on a game board (100–500), each theme in the tree has its own small colour marker,
gold and electric-cyan accents, bold headings, primary button "Проверить" in gold. Lively but tidy, not
cluttered.
```
