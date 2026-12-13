import type { ValidationCode } from './rules.js';

/**
 * Russian message templates. Placeholders use `{param}` and are filled from
 * `Issue.params`; the same keys are used by the English table.
 */
export const messagesRu: Record<ValidationCode, string> = {
  'question.unsupportedType':
    'Неизвестный тип вопроса «{type}» без скрипта: игра пропустит этот вопрос.',
  'media.missing': 'Файл «{name}» из категории {category} не найден в пакете.',
  'media.externalWithQuality': 'Внешняя ссылка «{value}» запрещена в пакете с контролем качества.',
  'media.badExtension': 'Недопустимое расширение «{extension}» у файла «{name}» ({category}).',
  'media.tooLarge': 'Файл «{name}» занимает {size} байт при рекомендуемом максимуме {limit}.',
  'package.tooLargeOnline':
    'Размер пакета {size} байт превышает лимит SIGame Online в {limit} байт.',
  'round.unknownType': 'Неизвестный тип раунда «{type}»: правила будут взяты по умолчанию.',
  'final.themeUnplayable': 'Тема финала «{name}» не играется: пустое имя или нет вопросов.',
  'final.extraQuestions': 'В теме финала {count} вопросов; играется только первый.',
  'package.noPlayableQuestions': 'В пакете нет ни одного вопроса с ценой, отличной от −1.',
  'question.emptySlot': 'Пустая клетка: цена −1, вопрос не играется.',
  'question.nonPositivePrice': 'Цена вопроса {price}: движок может неверно посчитать ставки.',
  'question.noRightAnswer': 'Все верные ответы пустые.',
  'answer.selectTooFewOptions': 'Для ответа с выбором нужно минимум два варианта, найдено {count}.',
  'answer.emptyContent': 'Параметр ответа пуст: в игре правильный ответ не будет показан.',
  'theme.empty': 'Тема без вопросов.',
  'theme.duplicatePrice': 'Цена {price} встречается в теме несколько раз ({count}).',
  'limits.exceeded': 'Превышен лимит «{kind}»: {actual} при максимуме {limit}.',
  'xml.badValue':
    'Некорректное значение в XML по пути {path}; прочитано как значение по умолчанию.',
  'package.unpackedTooLarge':
    'Распакованный размер {unpacked} превышает лимит распаковки SIContentService ({limit}).',
  'media.duplicateEntry': 'Дубликат записи «{entry}»: в архиве побеждает последняя.',
  'entry.unsafeName': 'Небезопасное имя записи «{entry}».',
  'entry.nested': 'Вложенная запись «{entry}» будет считаться неизвестной.',
  'media.unused': 'Файл «{name}» из категории {category} не используется.',
  'media.badName': 'Недопустимое имя файла «{name}»: содержит %, /, \\ или управляющие символы.',
  'question.scriptStepTyped':
    'Скрипт вопроса содержит шаг «{type}»: SIGame 7.13 прочитает пакет с потерями после этого вопроса.',
};
