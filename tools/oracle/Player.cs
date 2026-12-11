using SIEngine;
using SIEngine.Core;
using SIEngine.Models;
using SIEngine.Rules;
using SIPackages;
using SIPackages.Core;

namespace Oracle;

/// <summary>
/// Plays a package with SIEngine and collects compatibility facts.
/// </summary>
internal static class Player
{
    public static PlayResult Play(string path, string rulesName, GameRules rules)
    {
        using var stream = File.OpenRead(path);
        var document = SIDocument.Load(stream);

        var questionsTotal = CountQuestions(document);
        var handler = new AutoPlayHandler(document);
        handler.AddUnsupported(PrepareUnsupportedQuestions(document, rules));
        var engine = EngineFactory.CreateEngine(
            rules,
            document,
            () => new EngineOptions { ShowRight = false, PlaySpecials = true },
            handler,
            handler);

        handler.Engine = engine;

        using (engine)
        {
            var stepLimit = 50L * questionsTotal + 1000;
            var stepLimitHit = false;

            try
            {
                long steps = 0;

                while (engine.CanNext())
                {
                    if (steps >= stepLimit)
                    {
                        stepLimitHit = true;
                        break;
                    }

                    engine.MoveNext();
                    handler.InvokePending();
                    steps++;
                }
            }
            catch (Exception exception)
            {
                handler.Errors.Add($"{exception.GetType().Name}: {exception.Message}");
            }

            return new PlayResult(
                rulesName,
                handler.Rounds,
                handler.QuestionsPlayed,
                questionsTotal,
                handler.Unsupported.ToArray(),
                handler.FinalPlayed,
                handler.MissingMedia.ToArray(),
                handler.Errors.ToArray(),
                stepLimitHit);
        }
    }

    /// <summary>
    /// Detects questions whose type has no script and reports their paths.
    /// Such questions are played with the round default script so that the rest of the
    /// package is still exercised; they make the run fail anyway.
    /// </summary>
    internal static List<string> PrepareUnsupportedQuestions(SIDocument document, GameRules rules)
    {
        var unsupported = new List<string>();
        var package = document.Package;

        for (var roundIndex = 0; roundIndex < package.Rounds.Count; roundIndex++)
        {
            var round = package.Rounds[roundIndex];
            var defaultQuestionType = rules.GetRulesForRoundType(round.Type).DefaultQuestionType;

            for (var themeIndex = 0; themeIndex < round.Themes.Count; themeIndex++)
            {
                var theme = round.Themes[themeIndex];

                for (var questionIndex = 0; questionIndex < theme.Questions.Count; questionIndex++)
                {
                    var question = theme.Questions[questionIndex];

                    if (question.Script != null)
                    {
                        continue;
                    }

                    var questionType = question.TypeName == QuestionTypes.Default
                        ? defaultQuestionType
                        : question.TypeName;

                    if (ScriptsLibrary.Scripts.ContainsKey(questionType))
                    {
                        continue;
                    }

                    unsupported.Add($"rounds[{roundIndex}].themes[{themeIndex}].questions[{questionIndex}]");

                    if (ScriptsLibrary.Scripts.TryGetValue(defaultQuestionType, out var fallback))
                    {
                        question.Script = fallback;
                    }
                }
            }
        }

        return unsupported;
    }

    internal static int CountQuestions(SIDocument document)
    {
        var total = 0;

        foreach (var round in document.Package.Rounds)
        {
            foreach (var theme in round.Themes)
            {
                foreach (var question in theme.Questions)
                {
                    if (question.Price != Question.InvalidPrice)
                    {
                        total++;
                    }
                }
            }
        }

        return total;
    }

    /// <summary>
    /// Drives the game and question engines: always picks the first available option,
    /// removes the first final theme and continues content without waiting.
    /// </summary>
    private sealed class AutoPlayHandler : ISIEnginePlayHandler, IQuestionEnginePlayHandler
    {
        private readonly SIDocument _document;

        private Action<int, int>? _pickQuestion;
        private (int Theme, int Question) _firstQuestion;
        private Action<int>? _pickTheme;
        private int _firstTheme;
        private Action<int>? _deleteTheme;
        private int _nextThemeToDelete;

        public GameEngine? Engine { get; set; }

        public int Rounds { get; private set; }

        public int QuestionsPlayed { get; private set; }

        public bool FinalPlayed { get; private set; }

        public List<string> Unsupported { get; } = new();

        public List<string> MissingMedia { get; } = new();

        public List<string> Errors { get; } = new();

        private readonly HashSet<string> _unsupportedSeen = new();

        private readonly HashSet<string> _missingMediaSeen = new();

        public AutoPlayHandler(SIDocument document) => _document = document;

        public void AddUnsupported(IEnumerable<string> paths)
        {
            foreach (var path in paths)
            {
                if (_unsupportedSeen.Add(path))
                {
                    Unsupported.Add(path);
                }
            }
        }

        public void InvokePending()
        {
            if (_pickQuestion is { } pickQuestion)
            {
                _pickQuestion = null;
                pickQuestion(_firstQuestion.Theme, _firstQuestion.Question);
                return;
            }

            if (_pickTheme is { } pickTheme)
            {
                _pickTheme = null;
                pickTheme(_firstTheme);
                return;
            }

            if (_deleteTheme is { } deleteTheme)
            {
                _deleteTheme = null;
                deleteTheme(_nextThemeToDelete++);
            }
        }

        public void OnPackage(Package package)
        {
        }

        public void OnPackageEnd()
        {
        }

        public void OnGameThemes(IEnumerable<string> themes)
        {
        }

        public void OnRound(Round round, QuestionSelectionStrategyType strategyType)
        {
            Rounds++;
            InFinalRound = round.Type == RoundTypes.Final || round.Type == RoundTypes.ThemeList;
        }

        public void OnRoundEnd(RoundEndReason reason)
        {
        }

        public void OnRoundSkip(QuestionSelectionStrategyType strategyType)
        {
        }

        public bool ShouldPlayRoundWithRemovableThemes() => true;

        public void OnRoundThemes(IReadOnlyList<Theme> themes, IRoundTableController tableController)
        {
        }

        public void OnThemeList(IReadOnlyList<Theme> themes, bool willPlayAllThemes, bool isFirstPlay) =>
            _nextThemeToDelete = 0;

        public void AskForQuestionSelection(
            IReadOnlyCollection<(int, int)> options,
            Action<int, int> selectCallback)
        {
            if (options.Count == 0)
            {
                return;
            }

            _firstQuestion = options.First();
            _pickQuestion = selectCallback;
        }

        public void AskForThemeSelection(IReadOnlyCollection<int> options, Action<int> selectCallback)
        {
            if (options.Count == 0)
            {
                return;
            }

            _firstTheme = options.First();
            _pickTheme = selectCallback;
        }

        public void OnQuestionSelected(int themeIndex, int questionIndex)
        {
        }

        public void AskForThemeDelete(Action<int> deleteCallback) => _deleteTheme = deleteCallback;

        public void OnThemeSelected(int themeIndex, int questionIndex)
        {
        }

        public void OnThemeDeleted(int themeIndex)
        {
        }

        public void OnTheme(Theme theme)
        {
        }

        public void OnQuestion(Question question)
        {
        }

        public void OnQuestionType(string typeName, bool isDefault)
        {
        }

        public void OnQuestionRestored(int themeIndex, int questionIndex, int price)
        {
        }

        public bool OnQuestionEnd(string comments) => false;

        public void OnQuestionAborted()
        {
        }

        public void OnUnsupportedQuestion()
        {
            var path = $"rounds[{Engine!.RoundIndex}].themes[{Engine.ThemeIndex}].questions[{Engine.QuestionIndex}]";

            if (_unsupportedSeen.Add(path))
            {
                Unsupported.Add(path);
            }
        }

        private bool InFinalRound { get; set; }

        public void OnQuestionStart(
            bool buttonsRequired,
            ICollection<string> rightAnswers,
            Action skipQuestionCallback)
        {
            QuestionsPlayed++;

            if (InFinalRound)
            {
                FinalPlayed = true;
            }
        }

        public bool OnAnswerOptions(
            AnswerOption[] answerOptions,
            IReadOnlyList<ContentItem[]> screenContentSequence)
        {
            foreach (var option in answerOptions)
            {
                CheckItem(option.Content);
            }

            foreach (var content in screenContentSequence)
            {
                CheckItems(content);
            }

            return false;
        }

        public bool OnNumericAnswerType(int deviation) => false;

        public bool OnPointAnswerType(double deviation) => false;

        public bool OnClientAnswerType() => false;

        public void OnQuestionContent(IReadOnlyCollection<ContentItem> content, bool isLast) =>
            CheckItems(content);

        public void OnAskAnswer(string mode, int duration)
        {
        }

        public bool OnButtonPressStart() => false;

        public bool OnSetAnswerer(string mode, string? select, string? stakeVisibility) => false;

        public bool OnAnnouncePrice(NumberSet availableRange) => false;

        public bool OnSetPrice(string mode, NumberSet? availableRange) => false;

        public bool OnSetTheme(string themeName) => false;

        public bool OnAccept() => false;

        public bool OnRightAnswer() => false;

        public void OnContentStart(IReadOnlyList<ContentItem> contentItems, Action<int> moveToContentCallback) =>
            CheckItems(contentItems);

        public void OnSimpleRightAnswerStart()
        {
        }

        public bool OnRightAnswerOption(string rightOptionLabel) => false;

        public bool OnRightAnswerPoint(string rightAnswer) => false;

        public void OnAnswerStart()
        {
        }

        private void CheckItems(IEnumerable<ContentItem> items)
        {
            foreach (var item in items)
            {
                CheckItem(item);
            }
        }

        private void CheckItem(ContentItem? item)
        {
            if (item == null
                || !item.IsRef
                || CollectionNames.TryGetCollectionName(item.Type) == null
                || _document.TryGetMedia(item) != null)
            {
                return;
            }

            if (_missingMediaSeen.Add(item.Value))
            {
                MissingMedia.Add(item.Value);
            }
        }
    }
}

internal sealed record PlayResult(
    string Rules,
    int Rounds,
    int QuestionsPlayed,
    int QuestionsTotal,
    string[] Unsupported,
    bool FinalPlayed,
    string[] MissingMedia,
    string[] Errors,
    bool StepLimitHit);
