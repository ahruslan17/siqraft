using System.Text.Json;
using SIEngine.Rules;
using SIPackages;
using SIPackages.Core;
using Xunit;

namespace Oracle.Tests;

public sealed class TraceTests
{
    [Fact]
    public void ClassicTrace_WalksQuestionsInPreviewOrder()
    {
        var trace = TraceRunner.Run(Fixtures.Example, "classic", WellKnownGameRules.Classic);

        Assert.True(trace.Ok);

        var selected = trace
            .Steps.OfType<QuestionSelectedStep>()
            .Select(step => (step.RoundIndex, step.ThemeIndex, step.QuestionIndex))
            .ToArray();

        Assert.Equal(
            new[]
            {
                (0, 0, 0),
                (0, 0, 1),
                (0, 1, 0),
                (1, 0, 0),
                (1, 0, 1),
                (2, 0, 0),
            },
            selected);
    }

    [Fact]
    public void ClassicTrace_HasTheDocumentedStepOrder()
    {
        var trace = TraceRunner.Run(Fixtures.Example, "classic", WellKnownGameRules.Classic);

        Assert.True(trace.Ok);

        var steps = trace.Steps;
        Assert.IsType<PackageStep>(steps[0]);
        Assert.IsType<GameEndStep>(steps[^1]);

        var roundStart = steps.OfType<RoundStartStep>().First();
        Assert.Equal(0, roundStart.RoundIndex);
        Assert.Equal("standart", roundStart.Type);

        var roundThemes = steps.OfType<RoundThemesStep>().First();
        Assert.Equal(new[] { "Столицы", "Музыка" }, roundThemes.Themes.Select(theme => theme.Name));

        var firstTable = steps.OfType<TableStep>().First();
        Assert.Equal(
            new[] { (0, 0), (0, 1), (1, 0) },
            firstTable.Available.Select(cell => (cell.ThemeIndex, cell.QuestionIndex)));

        var askIndex = IndexOfAsk(steps);
        Assert.True(askIndex > 0);

        var questionContent = Assert.IsType<ContentStep>(steps[askIndex - 1]);
        Assert.Equal("question", questionContent.Phase);

        var rightAnswer = Assert.IsType<RightAnswerStep>(steps[askIndex + 1]);
        Assert.Equal("Париж", rightAnswer.Text);

        var answerContent = Assert.IsType<ContentStep>(steps[askIndex + 2]);
        Assert.Equal("answer", answerContent.Phase);
        Assert.Equal("Париж", answerContent.Items.Single().Value);
    }

    [Fact]
    public void FinalTrace_ShowsThemeListAndEngineChoice()
    {
        var trace = TraceRunner.Run(Fixtures.Example, "classic", WellKnownGameRules.Classic);

        var finalStart = trace.Steps.OfType<RoundStartStep>().Single(step => step.Type == "final");
        Assert.Equal(2, finalStart.RoundIndex);
        Assert.Equal("RemoveOtherThemes", finalStart.Strategy);

        var themeList = trace.Steps.OfType<ThemeListStep>().Single();
        Assert.Equal(2, themeList.RoundIndex);
        Assert.Equal(new[] { "Решающий вопрос" }, themeList.Themes.Select(theme => theme.Name));

        // The engine removes themes until one is left; it plays the first
        // playable theme, not the first question of every final theme.
        Assert.Empty(trace.Steps.OfType<ThemeDeletedStep>());

        var finalQuestion = trace
            .Steps.OfType<QuestionSelectedStep>()
            .Single(step => step.RoundIndex == 2);
        Assert.Equal((2, 0, 0), (finalQuestion.RoundIndex, finalQuestion.ThemeIndex, finalQuestion.QuestionIndex));
    }

    [Fact]
    public void AnswerParam_IsShownAsBatchesAfterRightAnswer()
    {
        var path = Path.Combine(Path.GetTempPath(), $"oracle-trace-{Guid.NewGuid():N}.siq");

        try
        {
            using (var input = File.OpenRead(Fixtures.Example))
            using (var document = SIDocument.Load(input))
            {
                var question = document.Package.Rounds[0].Themes[0].Questions[0];
                question.Parameters[QuestionParameterNames.Answer] = new StepParameter
                {
                    Type = StepParameterTypes.Content,
                    ContentValue = new List<ContentItem>
                    {
                        new() { Type = ContentTypes.Text, Value = "Париж", WaitForFinish = false },
                        new()
                        {
                            Type = ContentTypes.Image,
                            Value = "paris.png",
                            IsRef = true,
                            WaitForFinish = true,
                        },
                    },
                };

                using var output = File.Create(path);
                using var saved = document.SaveAs(output, false);
            }

            var trace = TraceRunner.Run(path, "classic", WellKnownGameRules.Classic);

            Assert.True(trace.Ok);

            var rightAnswerIndex = trace.Steps.ToList().FindIndex(step => step is RightAnswerStep);
            Assert.True(rightAnswerIndex > 0);
            Assert.Equal("Париж", Assert.IsType<RightAnswerStep>(trace.Steps[rightAnswerIndex]).Text);

            var answerContent = Assert.IsType<ContentStep>(trace.Steps[rightAnswerIndex + 1]);
            Assert.Equal("answer", answerContent.Phase);
            Assert.True(answerContent.Last);
            Assert.Equal(
                new[] { ("text", "screen", "Париж"), ("image", "screen", "paris.png") },
                answerContent.Items.Select(item => (item.Type, item.Placement, item.Value)));
        }
        finally
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
    }

    [Fact]
    public void FinalTrace_DeletesAllButFirstTheme()
    {
        var path = Path.Combine(Path.GetTempPath(), $"oracle-trace-{Guid.NewGuid():N}.siq");

        try
        {
            using (var input = File.OpenRead(Fixtures.Example))
            using (var document = SIDocument.Load(input))
            {
                var finalRound = document.Package.Rounds.Single(round => round.Type == RoundTypes.Final);
                var theme = new Theme { Name = "Дополнительный финал" };
                var question = new Question { Price = 100 };
                question.Right.Add("Ответ");
                theme.Questions.Add(question);
                finalRound.Themes.Add(theme);

                using var output = File.Create(path);
                using var saved = document.SaveAs(output, false);
            }

            var trace = TraceRunner.Run(path, "classic", WellKnownGameRules.Classic);

            Assert.True(trace.Ok);

            var themeList = trace.Steps.OfType<ThemeListStep>().Single();
            Assert.Equal(
                new[] { "Решающий вопрос", "Дополнительный финал" },
                themeList.Themes.Select(theme => theme.Name));

            var deleted = Assert.Single(trace.Steps.OfType<ThemeDeletedStep>());
            Assert.Equal(1, deleted.ThemeIndex);

            var finalQuestion = trace
                .Steps.OfType<QuestionSelectedStep>()
                .Single(step => step.RoundIndex == 2);
            Assert.Equal(0, finalQuestion.ThemeIndex);
        }
        finally
        {
            if (File.Exists(path))
            {
                File.Delete(path);
            }
        }
    }

    [Fact]
    public void SimpleTrace_HasNoRegularRoundTableOrThemeList()
    {
        var simple = TraceRunner.Run(Fixtures.Example, "simple", WellKnownGameRules.Simple);

        Assert.True(simple.Ok);
        Assert.Empty(simple.Steps.OfType<TableStep>());
        Assert.Empty(simple.Steps.OfType<RoundThemesStep>());
        Assert.Empty(simple.Steps.OfType<GameThemesStep>());

        var selected = simple
            .Steps.OfType<QuestionSelectedStep>()
            .Select(step => (step.RoundIndex, step.ThemeIndex, step.QuestionIndex))
            .ToArray();

        Assert.Equal(
            new[]
            {
                (0, 0, 0),
                (0, 0, 1),
                (0, 1, 0),
                (1, 0, 0),
                (1, 0, 1),
                (2, 0, 0),
            },
            selected);
    }

    [Fact]
    public void Trace_IsDeterministic()
    {
        foreach (var (rules, gameRules) in new[]
        {
            ("simple", WellKnownGameRules.Simple),
            ("classic", WellKnownGameRules.Classic),
        })
        {
            var first = Serialize(TraceRunner.Run(Fixtures.Example, rules, gameRules));
            var second = Serialize(TraceRunner.Run(Fixtures.Example, rules, gameRules));

            Assert.Equal(first, second);
        }
    }

    [Fact]
    public void ContentBatches_CarryTypePlacementAndValue()
    {
        var trace = TraceRunner.Run(Fixtures.TestPackage, "classic", WellKnownGameRules.Classic);

        Assert.True(trace.Ok);

        var contentSteps = trace.Steps.OfType<ContentStep>().ToArray();
        Assert.NotEmpty(contentSteps);

        foreach (var item in contentSteps.SelectMany(step => step.Items))
        {
            Assert.False(string.IsNullOrEmpty(item.Type));
            Assert.False(string.IsNullOrEmpty(item.Placement));
            Assert.False(string.IsNullOrEmpty(item.Value));
        }

        var questionContent = contentSteps.Where(step => step.Phase == "question").ToArray();
        Assert.Contains(questionContent.SelectMany(step => step.Items), item => item.Type == "video");
        Assert.Contains(questionContent.SelectMany(step => step.Items), item => item.Type == "image");

        var rightAnswer = trace.Steps.OfType<RightAnswerStep>().First();
        var answerContent = trace.Steps.OfType<ContentStep>().First(step => step.Phase == "answer");
        Assert.Equal(rightAnswer.Text, answerContent.Items.Single().Value);
    }

    [Fact]
    public void PlayReport_StillCountsTheWholePackage()
    {
        var result = Player.Play(Fixtures.Example, "classic", WellKnownGameRules.Classic);

        Assert.Equal(3, result.Rounds);
        Assert.Equal(6, result.QuestionsPlayed);
        Assert.Equal(6, result.QuestionsTotal);
        Assert.True(result.FinalPlayed);
        Assert.Empty(result.Unsupported);
        Assert.Empty(result.MissingMedia);
        Assert.Empty(result.Errors);
        Assert.False(result.StepLimitHit);
    }

    private static int IndexOfAsk(IReadOnlyList<object> steps)
    {
        for (var index = 0; index < steps.Count; index++)
        {
            if (steps[index] is AskStep)
            {
                return index;
            }
        }

        return -1;
    }

    private static string Serialize(TraceResult trace) =>
        JsonSerializer.Serialize(trace, Fixtures.JsonOptions);
}
