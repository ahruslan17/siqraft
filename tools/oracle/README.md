# oracle — эталон SIPackages

Консольное приложение на библиотеке SIPackages. Служит автоматическим эталоном
совместимости для `core` (INV-F1, INV-F3, C04, C07).

## Команды

```
oracle dump <file.siq>              # канонический дамп в stdout, docs/format/dump.md
oracle check <file.siq>             # JSON {ok, errors[]}; exit 0 — ok, 1 — ошибки
oracle reemit <in.siq> <out.siq>    # загрузить SIDocument и сохранить в новый файл
oracle content-xml <file.siq>       # сырые байты content.xml из архива
```

`check` обходит всё дерево пакета и проверяет только внутренние ссылки на медиа
(`isRef="True"`). Отсутствующая запись даёт ошибку:

```json
{"ok":false,"errors":[{"code":"media.missing","path":"rounds[0].themes[0].questions[0].params.question.items[0]","value":"missing.png"}]}
```

Путь узла — индексы от корня пакета; `package.logo` — логотип пакета.

## .NET SDK

Нужен .NET SDK 10 (`net10.0`). Если на хосте его нет, поставьте в домашний каталог
без sudo:

```bash
curl -sSL https://dot.net/v1/dotnet-install.sh -o /tmp/dotnet-install.sh
bash /tmp/dotnet-install.sh --channel 10.0 --install-dir "$HOME/.dotnet"
export PATH="$HOME/.dotnet:$PATH"
```

`Makefile` сам предпочитает `~/.dotnet/dotnet`, если он есть, иначе берёт `dotnet`
из `PATH`.

## SIPackages

Пин из `docs/format/container.md` §10 п. 11 — SIPackages 7.13.12 на SHA
`5bf9de66301c08d9a8bb35726d741bf15f2b4cbc`. Версии 7.13.12 в NuGet нет
(есть 7.13.7 и 7.14.0), поэтому проект ссылается на исходники клона SI:

```xml
<ProjectReference Include="$(SiRepoPath)/src/Common/SIPackages/SIPackages.csproj" />
```

`SiRepoPath` по умолчанию — `$HOME/.cache/siqraft/SI-r2`. Другой клон задаётся
свойством MSBuild:

```bash
dotnet build -c Release tools/oracle -p:SiRepoPath=/path/to/SI
make oracle SI_REPO=/path/to/SI
```

Клон должен быть на SHA `5bf9de66301c08d9a8bb35726d741bf15f2b4cbc`.

## Сборка и смоук

```bash
make oracle        # dotnet build -c Release tools/oracle
make oracle-smoke  # dump + check + reemit + сравнение дампов
```

Смоук берёт `.siq` из клона SI:
`test/Common/SIPackages.Tests/SIGameTestNew.siq`. Другой файл задаётся переменной
`ORACLE_SMOKE_FILE`, другой клон — `SI_REPO`.
