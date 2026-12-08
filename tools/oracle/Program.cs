using System.IO.Compression;
using System.Text.Json;
using System.Text.Json.Serialization;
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
}
