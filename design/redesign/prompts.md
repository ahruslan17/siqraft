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

# RD01 — Раунд 2: минималистичные макеты

Модель: `gpt-image-2.5-flare`, `quality: high`, `size: auto` (backend вернул PNG 1672×941, 16:9).
Каждый вариант сгенерирован с первой попытки. Ниже — полные промпты: общий блок + стилевой блок варианта.

## Общий блок (для всех трёх вариантов)

```text
A single high-fidelity UI screenshot of an original, extremely minimal, modern desktop application called
"Siqraft", 16:9, crisp, flat front view, no device frame. Siqraft edits quiz-show question packs and has a
built-in AI agent. Interface language is Russian; all text short and spelled exactly as given in quotes.
Realistic desktop density (13–14px UI text, like a real app at 100% zoom), NOT oversized.

MINIMALISM RULES (most important): monochrome palette, exactly one accent colour used only for the selected
item, the primary button and focus; no gradients, no glow, no shadows except one very soft one if any; no
boxes around sections, no cards inside cards — structure comes from whitespace, alignment and typography
only, with at most a few 1px hairline dividers; no folder icons, very few icons, thin 1.5px line icons only;
form fields look like plain text until hovered (no visible input boxes); one neutral modern sans-serif
(Inter-like) with a clear type scale, prices in tabular figures. Lots of air, calm, quiet, precise.

LAYOUT, three columns under a very slim top bar:

TOP BAR: small monochrome logo mark and file name "Прага и окрестности.siq" with a tiny dot meaning unsaved;
on the right only: text button "Предпросмотр", primary button "Проверить", and a "…" overflow icon.

LEFT (tree, narrow): "Раунд 1" > "Прага" with questions as plain rows: "100  Какой чешский город…",
"200  На какой реке стоит Прага?", "300  Как называется главная площадь…" (selected, subtle tint),
"400  Сколько пролётов у Карлова моста?", "500  Какой пражский замок…"; collapsed "Чешская кухня",
"Города Чехии", "Раунд 2". A small "+" next to the tree title, no button row.

CENTER (question as a document): tiny breadcrumb "Раунд 1 / Прага"; a muted meta line "300 · Обычный ·
Текст"; the question text large as a heading "Как называется главная площадь Праги с астрономическими
часами?"; below it one image of an old town square with rounded corners; label "Ответ" and the answer as plain
text "Староместская площадь"; muted placeholders "Неправильные ответы", "Комментарий", "Комментарий для
ведущего" as quiet text lines, no boxes.

RIGHT (agent): small heading "Агент" and a muted model name "deepseek-v4"; user message right-aligned on a
light neutral pill "Сделай вопрос про Прагу"; agent replies as plain text without bubbles: "Сейчас посмотрю
пакет и добавлю вопрос."; a thin checklist "Изучить пакет", "Сформулировать вопрос", "Добавить в пакет"
(two checked, one in progress); one muted monospace line "question.add · Раунд 1 / Прага ✓"; "Добавил вопрос
и проверил пакет."; at the bottom a single input "Спросите агента…  @ — узел" with a small send arrow.

Original design: do not imitate any existing product, logo or brand.
```

## A — светлый → `r2-a-light.png`

```text
Theme: light. Pure white background, near-black text, greys for secondary text, accent a single deep
blue-violet. Feels like a clean modern writing app.
```

## B — тёмный → `r2-b-dark.png`

```text
Theme: dark. Neutral graphite background (#111214 range, not blue), off-white text, greys for secondary text,
accent a single soft violet. Same minimal structure as a light app, just inverted. No neon.
```

## C — фокус на вопросе → `r2-c-focus.png`

```text
Theme: light, warm off-white (#fafaf9). The question document is the hero: centered column with comfortable
reading width and big margins; the tree on the left is a narrow, very quiet list; the agent column on the right
is narrower and visually lighter than the center. Accent a single near-black with one small orange highlight
for the selected price.
```
