using SIEngine;
using SIEngine.Core;
using SIEngine.Models;
using SIEngine.Rules;
using SIPackages;
using SIPackages.Core;

namespace Oracle;

/// <summary>
/// Plays a package with SIEngine and records every engine callback in play order.
/// </summary>
/// <remarks>
/// The trace uses the same engine loop as <see cref="Player" /> but enables
/// right answers so that the answer text and the answer content are visible.
/// Questions are selected in the preview order (theme by theme, question by
/// question) instead of the first option of an unordered set.
/// </remarks>
internal static class TraceRunner
{
    public static TraceResult Run(string path, string rulesName, GameRules rules)
    {
        using var stream = File.OpenRead(path);
        var document = SIDocument.Load(stream);

        var questionsTotal = Player.CountQuestions(document);
        var handler = new TraceHandler(document);
        Player.PrepareUnsupportedQuestions(document, rules);
        var engine = EngineFactory.CreateEngine(
            rules,
            document,
            () => new EngineOptions { ShowRight = true, PlaySpecials = true },
            handler,
            handler);

        handler.Engine = engine;

        using (engine)
        {
            var stepLimit = 50L * questionsTotal + 1000;
            var steps = 0L;

            try
            {
                while (engine.CanNext())
                {
                    if (steps >= stepLimit)
                    {
                        handler.AddStepLimitHit();
                        break;
                    }

                    engine.MoveNext();
                    handler.InvokePending();
                    steps++;
                }
            }
            catch (Exception exception)
            {
                handler.AddError($"{exception.GetType().Name}: {exception.Message}");
            }

            return new TraceResult(rulesName, handler.Ok, handler.Steps.ToArray());
        }
    }

    /// <summary>
    /// Collects engine callbacks as JSON-ready trace steps.
    /// </summary>
    private sealed class TraceHandler : ISIEnginePlayHandler, IQuestionEnginePlayHandler
    {
        private readonly SIDocument _document;

        private IReadOnlyCollection<(int Theme, int Question)>? _questionOptions;
        private Action<int, int>? _selectQuestion;
        private IReadOnlyCollection<int>? _themeOptions;
        private Action<int>? _selectTheme;
        private Action<int>? _deleteTheme;
        private List<Theme> _finalThemes = new();
        private readonly HashSet<int> _leftFinalThemes = new();

        private string[] _rightAnswers = Array.Empty<string>();
        private string _contentPhase = "question";

        public TraceHandler(SIDocument document) => _document = document;

        public GameEngine? Engine { get; set; }

        public List<object> Steps { get; } = new();

        public bool Ok { get; private set; } = true;

        public void InvokePending()
        {
            if (_selectQuestion is { } selectQuestion && _questionOptions is { } options && options.Count > 0)
            {
                var (themeIndex, questionIndex) = options
                    .OrderBy(option => option.Theme)
                    .ThenBy(option => option.Question)
                    .First();

                _selectQuestion = null;
                _questionOptions = null;
                selectQuestion(themeIndex, questionIndex);
                return;
            }

            if (_selectTheme is { } selectTheme && _themeOptions is { } themes && themes.Count > 0)
            {
                var themeIndex = themes.Min();

                _selectTheme = null;
                _themeOptions = null;
                selectTheme(themeIndex);
                return;
            }

            if (_deleteTheme is { } deleteTheme && _leftFinalThemes.Count > 1)
            {
                var themeIndex = _leftFinalThemes.Max();

                _deleteTheme = null;
                deleteTheme(themeIndex);
            }
        }

        public void AddStepLimitHit()
        {
            Ok = false;
            Steps.Add(new StepLimitStep("stepLimitHit"));
        }

        public void AddError(string message)
        {
            Ok = false;
            Steps.Add(new ErrorStep("error", message));
        }

        public void OnPackage(Package package) =>
            Steps.Add(new PackageStep("package", package.Name, package.Rounds.Count));

        public void OnPackageEnd() => Steps.Add(new GameEndStep("gameEnd"));

        public void OnGameThemes(IEnumerable<string> themes) =>
            Steps.Add(new GameThemesStep("gameThemes", themes.ToArray()));

        public void OnRound(Round round, QuestionSelectionStrategyType strategyType) =>
            Steps.Add(
                new RoundStartStep(
                    "roundStart",
                    RoundIndex,
                    round.Name,
                    round.Type,
                    strategyType.ToString()));

        public void OnRoundEnd(RoundEndReason reason) =>
            Steps.Add(new RoundEndStep("roundEnd", RoundIndex, reason.ToString()));

        public void OnRoundSkip(QuestionSelectionStrategyType strategyType) =>
            Steps.Add(new RoundSkipStep("roundSkip", RoundIndex, strategyType.ToString()));

        public bool ShouldPlayRoundWithRemovableThemes() => true;

        public void OnRoundThemes(IReadOnlyList<Theme> themes, IRoundTableController tableController) =>
            Steps.Add(
                new RoundThemesStep(
                    "roundThemes",
                    RoundIndex,
                    themes.Select((theme, index) => new TraceTheme(index, theme.Name)).ToArray()));

        public void OnThemeList(IReadOnlyList<Theme> themes, bool willPlayAllThemes, bool isFirstPlay)
        {
            _finalThemes = themes.ToList();
            _leftFinalThemes.Clear();

            for (var index = 0; index < _finalThemes.Count; index++)
            {
                _leftFinalThemes.Add(index);
            }

            var round = _document.Package.Rounds[RoundIndex];

            Steps.Add(
                new ThemeListStep(
                    "themeList",
                    RoundIndex,
                    _finalThemes
                        .Select(theme => new TraceTheme(IndexOfTheme(round.Themes, theme), theme.Name))
                        .ToArray(),
                    willPlayAllThemes,
                    isFirstPlay));
        }

        public void AskForQuestionSelection(
            IReadOnlyCollection<(int, int)> options,
            Action<int, int> selectCallback)
        {
            if (options.Count == 0)
            {
                return;
            }

            Steps.Add(
                new TableStep(
                    "table",
                    RoundIndex,
                    options
                        .OrderBy(option => option.Item1)
                        .ThenBy(option => option.Item2)
                        .Select(option => new TraceCell(option.Item1, option.Item2))
                        .ToArray()));

            _questionOptions = options;
            _selectQuestion = selectCallback;
        }

        public void AskForThemeSelection(IReadOnlyCollection<int> options, Action<int> selectCallback)
        {
            if (options.Count == 0)
            {
                return;
            }

            _themeOptions = options;
            _selectTheme = selectCallback;
        }

        public void OnQuestionSelected(int themeIndex, int questionIndex) =>
            Steps.Add(new QuestionSelectedStep("questionSelected", RoundIndex, themeIndex, questionIndex));

        public void AskForThemeDelete(Action<int> deleteCallback) => _deleteTheme = deleteCallback;

        public void OnThemeSelected(int themeIndex, int questionIndex) =>
            Steps.Add(new QuestionSelectedStep("questionSelected", RoundIndex, themeIndex, questionIndex));

        public void OnThemeDeleted(int themeIndex)
        {
            if (themeIndex < 0 || themeIndex >= _finalThemes.Count)
            {
                return;
            }

            _leftFinalThemes.Remove(themeIndex);

            var round = _document.Package.Rounds[RoundIndex];
            var publicThemeIndex = IndexOfTheme(round.Themes, _finalThemes[themeIndex]);

            Steps.Add(new ThemeDeletedStep("themeDeleted", RoundIndex, publicThemeIndex));
        }

        public void OnTheme(Theme theme)
        {
        }

        public void OnQuestion(Question question)
        {
            // Sequential strategy reports the question itself and keeps the
            // selection callback private, so find its indices in the round.
            var round = _document.Package.Rounds[RoundIndex];
            var themeIndex = 0;
            var questionIndex = 0;
            var found = false;

            for (var index = 0; index < round.Themes.Count && !found; index++)
            {
                var questions = round.Themes[index].Questions;

                for (var questionPosition = 0; questionPosition < questions.Count; questionPosition++)
                {
                    if (!ReferenceEquals(questions[questionPosition], question))
                    {
                        continue;
                    }

                    themeIndex = index;
                    questionIndex = questionPosition;
                    found = true;
                    break;
                }
            }

            if (!found)
            {
                throw new InvalidOperationException("Question was not found in the active round.");
            }

            Steps.Add(new QuestionSelectedStep("questionSelected", RoundIndex, themeIndex, questionIndex));
        }

        private static int IndexOfTheme(IReadOnlyList<Theme> themes, Theme theme)
        {
            for (var index = 0; index < themes.Count; index++)
            {
                if (ReferenceEquals(themes[index], theme))
                {
                    return index;
                }
            }

            return -1;
        }

        public void OnQuestionType(string typeName, bool isDefault) =>
            Steps.Add(new QuestionTypeStep("questionType", typeName, isDefault));

        public void OnQuestionRestored(int themeIndex, int questionIndex, int price)
        {
        }

        public bool OnQuestionEnd(string comments) => false;

        public void OnQuestionAborted()
        {
        }

        public void OnUnsupportedQuestion() =>
            Steps.Add(
                new UnsupportedQuestionStep(
                    "unsupportedQuestion",
                    RoundIndex,
                    Engine?.ThemeIndex ?? 0,
                    Engine?.QuestionIndex ?? 0));

        public void OnQuestionStart(
            bool buttonsRequired,
            ICollection<string> rightAnswers,
            Action skipQuestionCallback)
        {
            _rightAnswers = rightAnswers.ToArray();
            _contentPhase = "question";
        }

        public bool OnAnswerOptions(
            AnswerOption[] answerOptions,
            IReadOnlyList<ContentItem[]> screenContentSequence) => false;

        public bool OnNumericAnswerType(int deviation) => false;

        public bool OnPointAnswerType(double deviation) => false;

        public bool OnClientAnswerType() => false;

        public void OnQuestionContent(IReadOnlyCollection<ContentItem> content, bool isLast) =>
            Steps.Add(
                new ContentStep(
                    "content",
                    _contentPhase,
                    content
                        .Select(item => new TraceContentItem(item.Type, item.Placement, item.Value))
                        .ToArray(),
                    isLast));

        public void OnAskAnswer(string mode, int duration) =>
            Steps.Add(new AskStep("ask", mode, duration));

        public bool OnButtonPressStart() => false;

        public bool OnSetAnswerer(string mode, string? select, string? stakeVisibility) => false;

        public bool OnAnnouncePrice(NumberSet availableRange) => false;

        public bool OnSetPrice(string mode, NumberSet? availableRange) => false;

        public bool OnSetTheme(string themeName) => false;

        public bool OnAccept() => false;

        public bool OnRightAnswer()
        {
            AddRightAnswerShown(FirstRightAnswer());
            return false;
        }

        public void OnContentStart(IReadOnlyList<ContentItem> contentItems, Action<int> moveToContentCallback)
        {
        }

        public void OnSimpleRightAnswerStart() => AddRightAnswerShown(FirstRightAnswer());

        public bool OnRightAnswerOption(string rightOptionLabel)
        {
            AddRightAnswerShown(rightOptionLabel);
            return false;
        }

        public bool OnRightAnswerPoint(string rightAnswer)
        {
            AddRightAnswerShown(rightAnswer);
            return false;
        }

        public void OnAnswerStart()
        {
        }

        private string FirstRightAnswer() => _rightAnswers.FirstOrDefault() ?? "";

        private void AddRightAnswerShown(string text)
        {
            _contentPhase = "answer";
            Steps.Add(new RightAnswerStep("rightAnswerShown", text));
        }

        private int RoundIndex => Engine?.RoundIndex ?? 0;
    }
}

internal sealed record TraceResult(string Rules, bool Ok, object[] Steps);

internal sealed record PackageStep(string Kind, string Name, int Rounds);

internal sealed record GameThemesStep(string Kind, string[] Themes);

internal sealed record RoundStartStep(string Kind, int RoundIndex, string Name, string Type, string Strategy);

internal sealed record RoundThemesStep(string Kind, int RoundIndex, TraceTheme[] Themes);

internal sealed record ThemeListStep(
    string Kind,
    int RoundIndex,
    TraceTheme[] Themes,
    bool WillPlayAllThemes,
    bool IsFirstPlay);

internal sealed record ThemeDeletedStep(string Kind, int RoundIndex, int ThemeIndex);

internal sealed record TableStep(string Kind, int RoundIndex, TraceCell[] Available);

internal sealed record QuestionSelectedStep(string Kind, int RoundIndex, int ThemeIndex, int QuestionIndex);

internal sealed record QuestionTypeStep(string Kind, string QuestionType, bool IsDefault);

internal sealed record ContentStep(string Kind, string Phase, TraceContentItem[] Items, bool Last);

internal sealed record AskStep(string Kind, string Mode, int Duration);

internal sealed record RightAnswerStep(string Kind, string Text);

internal sealed record RoundEndStep(string Kind, int RoundIndex, string Reason);

internal sealed record RoundSkipStep(string Kind, int RoundIndex, string Strategy);

internal sealed record UnsupportedQuestionStep(
    string Kind,
    int RoundIndex,
    int ThemeIndex,
    int QuestionIndex);

internal sealed record GameEndStep(string Kind);

internal sealed record ErrorStep(string Kind, string Message);

internal sealed record StepLimitStep(string Kind);

internal sealed record TraceTheme(int ThemeIndex, string Name);

internal sealed record TraceCell(int ThemeIndex, int QuestionIndex);

internal sealed record TraceContentItem(string Type, string Placement, string Value);
