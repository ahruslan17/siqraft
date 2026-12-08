# Канонический дамп пакета

Дамп — JSON, описывающий пакет так, как его видит SIPackages **после загрузки**
(v4 уже поднят до v5, пустой верный ответ уже синтезирован). Его строят двое:
`oracle dump` (C#, по объектам SIPackages) и `core` (`dumpPackage()`, по нашей модели).
Совместимость = равенство дампов (INV-F1, INV-F3, INV-G…).

Дамп сравнивается как строка, поэтому форма строгая.

## Общие правила
- UTF-8, без BOM, `JSON.stringify(x, null, 2)` + `\n` в конце; ключи объектов —
  в порядке, указанном в схеме ниже (не сортировать по алфавиту).
- Строки — как в модели; переводы строк нормализованы к `\n` (`\r\n` и одиночный `\r` → `\n`).
- Отсутствующая строка — `""`, не `null`. Пустой список — `[]`.
- Числа — целые JSON-числа.
- Длительность — целые миллисекунды (`TimeSpan.TotalMilliseconds`, округление вниз).
- `placement` — **эффективное** значение (умолчание из content-xml.md §5 уже применено).
- Булевы — JSON `true`/`false`.

## Схема

```jsonc
{
  "format": "siqraft-dump/1",
  "package": {
    "name": "", "version": 5, "id": "", "restriction": "", "date": "",
    "publisher": "", "contactUri": "", "difficulty": 5, "logo": "", "language": "",
    "tags": ["..."],
    "global": {
      "authors": [{ "id": "", "name": "", "secondName": "", "surname": "", "country": "", "city": "" }],
      "sources": [{ "id": "", "author": "", "title": "", "year": 0, "publish": "", "city": "" }]
    },
    "info": { "authors": [""], "sources": [""], "comments": "", "showmanComments": "" },
    "rounds": [{
      "name": "", "type": "standart",            // "standart" | "final" | иное как есть
      "info": { /* как выше */ },
      "themes": [{
        "name": "", "info": { /* ... */ },
        "questions": [{
          "price": 0, "type": "",                // "" = Default
          "info": { /* ... */ },
          "script": null,                         // или [{ "type": "", "params": [Param] }]
          "params": [Param],                      // в порядке документа
          "right": [""], "wrong": [""]
        }]
      }]
    }]
  },
  "quality": false,                               // есть quality.marker
  "media": {                                      // по фактическим записям архива
    "Images": [{ "name": "", "sha256": "UPPERHEX", "size": 0 }],   // сортировка по name, ordinal
    "Audio": [], "Video": [], "Html": []
  }
}
```

`Param`:

```jsonc
{ "name": "", "kind": "simple",   "isRef": false, "value": "" }
{ "name": "", "kind": "content",  "isRef": false, "items": [Item] }
{ "name": "", "kind": "group",    "isRef": false, "params": [Param] }
{ "name": "", "kind": "numberSet","isRef": false, "minimum": 0, "maximum": 0, "step": 0 }
```

`Item`:

```jsonc
{ "type": "text", "value": "", "isRef": false, "placement": "screen", "durationMs": 0, "waitForFinish": true }
```

## Что не входит
- Секция `<files>` (хеши) — её корректность проверяет INV-F12 отдельно.
- Неизвестные записи ZIP и `Texts/*.xml` как файлы (их содержимое уже в `global`).
- Порядок и метод сжатия записей ZIP.

## Где брать значения в SIPackages (для oracle)
`Package`, `Round`, `Theme`, `Question` (`Price`, `TypeName`, `Info`, `Script`, `Parameters`,
`Right`, `Wrong`), `StepParameter` (`Type`, `IsRef`, `SimpleValue`, `ContentValue`,
`GroupValue`, `NumberSetValue`), `ContentItem` (`Type`, `Value`, `IsRef`, `Placement`,
`Duration`, `WaitForFinish`), `Package.Global`, `SIDocument.Images/Audio/Video/Html`
(байты → SHA-256), наличие `quality.marker`. Точные имена свойств — по исходникам на SHA
из container.md §10 п. 11.
