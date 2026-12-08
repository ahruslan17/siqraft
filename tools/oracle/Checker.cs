using SIPackages;
using SIPackages.Core;

namespace Oracle;

/// <summary>
/// Walks the whole package tree and reports media references that cannot be resolved.
/// </summary>
internal static class Checker
{
    public static List<CheckError> Collect(SIDocument document)
    {
        var errors = new List<CheckError>();
        var package = document.Package;

        if (package.LogoItem is { } logo)
        {
            CheckItem(document, logo, "package.logo", errors);
        }

        for (var roundIndex = 0; roundIndex < package.Rounds.Count; roundIndex++)
        {
            var round = package.Rounds[roundIndex];
            var roundPath = $"rounds[{roundIndex}]";

            for (var themeIndex = 0; themeIndex < round.Themes.Count; themeIndex++)
            {
                var theme = round.Themes[themeIndex];
                var themePath = $"{roundPath}.themes[{themeIndex}]";

                for (var questionIndex = 0; questionIndex < theme.Questions.Count; questionIndex++)
                {
                    var question = theme.Questions[questionIndex];
                    var questionPath = $"{themePath}.questions[{questionIndex}]";

                    CheckParameters(document, question.Parameters, $"{questionPath}.params", errors);

                    if (question.Script == null)
                    {
                        continue;
                    }

                    for (var stepIndex = 0; stepIndex < question.Script.Steps.Count; stepIndex++)
                    {
                        var step = question.Script.Steps[stepIndex];
                        CheckParameters(
                            document,
                            step.Parameters,
                            $"{questionPath}.script.steps[{stepIndex}].params",
                            errors);
                    }
                }
            }
        }

        return errors;
    }

    private static void CheckParameters(
        SIDocument document,
        StepParameters parameters,
        string path,
        List<CheckError> errors)
    {
        foreach (var (name, parameter) in parameters)
        {
            switch (parameter.Type)
            {
                case StepParameterTypes.Content:
                    var items = parameter.ContentValue ?? new List<ContentItem>();

                    for (var itemIndex = 0; itemIndex < items.Count; itemIndex++)
                    {
                        CheckItem(document, items[itemIndex], $"{path}.{name}.items[{itemIndex}]", errors);
                    }

                    break;

                case StepParameterTypes.Group:
                    if (parameter.GroupValue != null)
                    {
                        CheckParameters(document, parameter.GroupValue, $"{path}.{name}.params", errors);
                    }

                    break;
            }
        }
    }

    private static void CheckItem(SIDocument document, ContentItem item, string path, List<CheckError> errors)
    {
        if (!item.IsRef || CollectionNames.TryGetCollectionName(item.Type) == null)
        {
            return;
        }

        if (document.TryGetMedia(item) == null)
        {
            errors.Add(new CheckError("media.missing", path, item.Value));
        }
    }
}

internal sealed record CheckError(string Code, string Path, string Value);
