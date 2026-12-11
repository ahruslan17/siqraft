using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Serialization;
using SIEngine.Rules;
using SIPackages;

namespace Oracle;

internal static class Program
{
    private static int Main(string[] args)
    {
        if (args.Length == 0)
        {
            PrintUsage();
            return 2;
        }

        try
        {
            return args[0] switch
            {
                "dump" => RunDump(args),
                "check" => RunCheck(args),
                "play" => RunPlay(args),
                "reemit" => RunReemit(args),
                "content-xml" => RunContentXml(args),
                _ => UnknownCommand(args[0]),
            };
        }
        catch (Exception exception)
        {
            Console.Error.WriteLine($"oracle: {exception.Message}");
            return 2;
        }
    }

    private static int RunDump(string[] args)
    {
        if (args.Length != 2)
        {
            return UsageError("dump expects one argument: <file.siq>");
        }

        using var stream = File.OpenRead(args[1]);
        using var document = SIDocument.Load(stream);

        var json = DumpWriter.Write(document);
        using var output = Console.OpenStandardOutput();
        output.Write(json);
        return 0;
    }

    private static int RunCheck(string[] args)
    {
        if (args.Length != 2)
        {
            return UsageError("check expects one argument: <file.siq>");
        }

        using var stream = File.OpenRead(args[1]);
        using var document = SIDocument.Load(stream);

        var errors = Checker.Collect(document);

        var result = new CheckResult(
            errors.Count == 0,
            errors.Select(error => new CheckErrorDto(error.Code, error.Path, error.Value)).ToArray());

        var json = JsonSerializer.Serialize(result, JsonOptions);
        using var output = Console.OpenStandardOutput();
        using var writer = new StreamWriter(output);
        writer.WriteLine(json);
        writer.Flush();

        return errors.Count == 0 ? 0 : 1;
    }

    private static int RunPlay(string[] args)
    {
        string? file = null;
        var rules = "all";
        var trace = false;

        for (var index = 1; index < args.Length; index++)
        {
            if (args[index] == "--rules")
            {
                if (index + 1 >= args.Length)
                {
                    return UsageError("play: --rules expects a value");
                }

                rules = args[++index];
                continue;
            }

            if (args[index] == "--trace")
            {
                trace = true;
                continue;
            }

            if (args[index].StartsWith("--", StringComparison.Ordinal))
            {
                return UsageError($"play: unknown option '{args[index]}'");
            }

            if (file != null)
            {
                return UsageError("play expects one argument: <file.siq>");
            }

            file = args[index];
        }

        if (file == null)
        {
            return UsageError("play expects one argument: <file.siq>");
        }

        var ruleSets = GetRuleSets(rules);

        if (ruleSets == null)
        {
            return UsageError($"play: unknown rules '{rules}', expected simple, classic or all");
        }

        if (trace)
        {
            var traces = ruleSets
                .Select(ruleSet => TraceRunner.Run(file, ruleSet.Name, ruleSet.Rules))
                .ToArray();

            var tracesOk = traces.All(item => item.Ok);

            var traceJson = JsonSerializer.Serialize(new TraceReport(tracesOk, traces), JsonOptions);
            using var traceOutput = Console.OpenStandardOutput();
            using var traceWriter = new StreamWriter(traceOutput);
            traceWriter.WriteLine(traceJson);
            traceWriter.Flush();

            return tracesOk ? 0 : 1;
        }

        var results = ruleSets
            .Select(ruleSet => Player.Play(file, ruleSet.Name, ruleSet.Rules))
            .ToArray();

        var ok = results.All(result =>
            result.Unsupported.Length == 0
            && result.MissingMedia.Length == 0
            && result.Errors.Length == 0
            && !result.StepLimitHit);

        var json = JsonSerializer.Serialize(new PlayReport(ok, results), JsonOptions);
        using var output = Console.OpenStandardOutput();
        using var writer = new StreamWriter(output);
        writer.WriteLine(json);
        writer.Flush();

        return ok ? 0 : 1;
    }

    private static (string Name, GameRules Rules)[]? GetRuleSets(string rules) => rules switch
    {
        "simple" => new[] { ("simple", WellKnownGameRules.Simple) },
        "classic" => new[] { ("classic", WellKnownGameRules.Classic) },
        "all" => new[] { ("simple", WellKnownGameRules.Simple), ("classic", WellKnownGameRules.Classic) },
        _ => null,
    };

    private static int RunReemit(string[] args)
    {
        if (args.Length != 3)
        {
            return UsageError("reemit expects two arguments: <in.siq> <out.siq>");
        }

        using var input = File.OpenRead(args[1]);
        using var document = SIDocument.Load(input);

        using var output = File.Create(args[2]);
        var saved = document.SaveAs(output, false);
        saved.Dispose();

        return 0;
    }

    private static int RunContentXml(string[] args)
    {
        if (args.Length != 2)
        {
            return UsageError("content-xml expects one argument: <file.siq>");
        }

        using var stream = File.OpenRead(args[1]);
        using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
        var entry = archive.GetEntry("content.xml")
            ?? throw new InvalidOperationException("content.xml is missing");

        using var entryStream = entry.Open();
        using var output = Console.OpenStandardOutput();
        entryStream.CopyTo(output);
        return 0;
    }

    private static int UnknownCommand(string command)
    {
        Console.Error.WriteLine($"oracle: unknown command '{command}'");
        PrintUsage();
        return 2;
    }

    private static int UsageError(string message)
    {
        Console.Error.WriteLine($"oracle: {message}");
        PrintUsage();
        return 2;
    }

    private static void PrintUsage() => Console.Error.WriteLine(
        """
        usage:
          oracle dump <file.siq>
          oracle check <file.siq>
          oracle play <file.siq> [--rules simple|classic|all] [--trace]
          oracle reemit <in.siq> <out.siq>
          oracle content-xml <file.siq>
        """);

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.Never,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private sealed record CheckResult(bool Ok, CheckErrorDto[] Errors);

    private sealed record CheckErrorDto(string Code, string Path, string Value);

    private sealed record PlayReport(bool Ok, PlayResult[] Results);

    private sealed record TraceReport(bool Ok, TraceResult[] Traces);
}
