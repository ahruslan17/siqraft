using System.Security.Cryptography;
using System.Text.Encodings.Web;
using System.Text.Json;
using SIPackages;
using SIPackages.Core;

namespace Oracle;

/// <summary>
/// Writes the canonical package dump defined in docs/format/dump.md.
/// </summary>
internal static class DumpWriter
{
    private static readonly JsonWriterOptions Options = new()
    {
        Indented = true,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        NewLine = "\n",
    };

    public static byte[] Write(SIDocument document)
    {
        using var buffer = new MemoryStream();

        using (var writer = new Utf8JsonWriter(buffer, Options))
        {
            WriteRoot(writer, document);
        }

        buffer.WriteByte((byte)'\n');
        return buffer.ToArray();
    }

    private static void WriteRoot(Utf8JsonWriter writer, SIDocument document)
    {
        writer.WriteStartObject();
        writer.WriteString("format", "siqraft-dump/1");
        writer.WritePropertyName("package");
        WritePackage(writer, document.Package);
        writer.WriteBoolean("quality", document.Package.HasQualityControl);
        writer.WritePropertyName("media");
        WriteMedia(writer, document);
        writer.WriteEndObject();
    }

    private static void WritePackage(Utf8JsonWriter writer, Package package)
    {
        writer.WriteStartObject();
        writer.WriteString("name", Normalize(package.Name));
        writer.WriteNumber("version", (int)package.Version);
        writer.WriteString("id", Normalize(package.ID));
        writer.WriteString("restriction", Normalize(package.Restriction));
        writer.WriteString("date", Normalize(package.Date));
        writer.WriteString("publisher", Normalize(package.Publisher));
        writer.WriteString("contactUri", Normalize(package.ContactUri));
        writer.WriteNumber("difficulty", package.Difficulty);
        writer.WriteString("logo", Normalize(package.Logo));
        writer.WriteString("language", Normalize(package.Language));

        writer.WritePropertyName("tags");
        writer.WriteStartArray();

        foreach (var tag in package.Tags)
        {
            writer.WriteStringValue(Normalize(tag));
        }

        writer.WriteEndArray();

        writer.WritePropertyName("global");
        writer.WriteStartObject();

        writer.WritePropertyName("authors");
        writer.WriteStartArray();

        foreach (var author in package.Global.Authors)
        {
            writer.WriteStartObject();
            writer.WriteString("id", Normalize(author.Id));
            writer.WriteString("name", Normalize(author.Name));
            writer.WriteString("secondName", Normalize(author.SecondName));
            writer.WriteString("surname", Normalize(author.Surname));
            writer.WriteString("country", Normalize(author.Country));
            writer.WriteString("city", Normalize(author.City));
            writer.WriteEndObject();
        }

        writer.WriteEndArray();

        writer.WritePropertyName("sources");
        writer.WriteStartArray();

        foreach (var source in package.Global.Sources)
        {
            writer.WriteStartObject();
            writer.WriteString("id", Normalize(source.Id));
            writer.WriteString("author", Normalize(source.Author));
            writer.WriteString("title", Normalize(source.Title));
            writer.WriteNumber("year", source.Year);
            writer.WriteString("publish", Normalize(source.Publish));
            writer.WriteString("city", Normalize(source.City));
            writer.WriteEndObject();
        }

        writer.WriteEndArray();
        writer.WriteEndObject();

        writer.WritePropertyName("info");
        WriteInfo(writer, package.Info);

        writer.WritePropertyName("rounds");
        writer.WriteStartArray();

        foreach (var round in package.Rounds)
        {
            WriteRound(writer, round);
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private static void WriteRound(Utf8JsonWriter writer, Round round)
    {
        writer.WriteStartObject();
        writer.WriteString("name", Normalize(round.Name));
        writer.WriteString("type", Normalize(round.Type));
        writer.WritePropertyName("info");
        WriteInfo(writer, round.Info);

        writer.WritePropertyName("themes");
        writer.WriteStartArray();

        foreach (var theme in round.Themes)
        {
            WriteTheme(writer, theme);
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private static void WriteTheme(Utf8JsonWriter writer, Theme theme)
    {
        writer.WriteStartObject();
        writer.WriteString("name", Normalize(theme.Name));
        writer.WritePropertyName("info");
        WriteInfo(writer, theme.Info);

        writer.WritePropertyName("questions");
        writer.WriteStartArray();

        foreach (var question in theme.Questions)
        {
            WriteQuestion(writer, question);
        }

        writer.WriteEndArray();
        writer.WriteEndObject();
    }

    private static void WriteQuestion(Utf8JsonWriter writer, Question question)
    {
        writer.WriteStartObject();
        writer.WriteNumber("price", question.Price);
        writer.WriteString("type", Normalize(question.TypeName));
        writer.WritePropertyName("info");
        WriteInfo(writer, question.Info);

        writer.WritePropertyName("script");

        if (question.Script == null)
        {
            writer.WriteNullValue();
        }
        else
        {
            writer.WriteStartArray();

            foreach (var step in question.Script.Steps)
            {
                writer.WriteStartObject();
                writer.WriteString("type", Normalize(step.Type));
                writer.WritePropertyName("params");
                WriteParameters(writer, step.Parameters);
                writer.WriteEndObject();
            }

            writer.WriteEndArray();
        }

        writer.WritePropertyName("params");
        WriteParameters(writer, question.Parameters);

        writer.WritePropertyName("right");
        WriteStrings(writer, question.Right);

        writer.WritePropertyName("wrong");
        WriteStrings(writer, question.Wrong);

        writer.WriteEndObject();
    }

    private static void WriteInfo(Utf8JsonWriter writer, Info info)
    {
        writer.WriteStartObject();
        writer.WritePropertyName("authors");
        WriteStrings(writer, info.Authors);
        writer.WritePropertyName("sources");
        WriteStrings(writer, info.Sources);
        writer.WriteString("comments", Normalize(info.Comments.Text));
        writer.WriteString("showmanComments", Normalize(info.ShowmanComments?.Text));
        writer.WriteEndObject();
    }

    private static void WriteStrings(Utf8JsonWriter writer, IEnumerable<string> values)
    {
        writer.WriteStartArray();

        foreach (var value in values)
        {
            writer.WriteStringValue(Normalize(value));
        }

        writer.WriteEndArray();
    }

    private static void WriteParameters(Utf8JsonWriter writer, StepParameters parameters)
    {
        writer.WriteStartArray();

        foreach (var (name, parameter) in parameters)
        {
            WriteParameter(writer, name, parameter);
        }

        writer.WriteEndArray();
    }

    private static void WriteParameter(Utf8JsonWriter writer, string name, StepParameter parameter)
    {
        writer.WriteStartObject();
        writer.WriteString("name", Normalize(name));

        switch (parameter.Type)
        {
            case StepParameterTypes.Content:
                writer.WriteString("kind", "content");
                writer.WriteBoolean("isRef", parameter.IsRef);
                writer.WritePropertyName("items");
                writer.WriteStartArray();

                foreach (var item in parameter.ContentValue ?? new List<ContentItem>())
                {
                    WriteContentItem(writer, item);
                }

                writer.WriteEndArray();
                break;

            case StepParameterTypes.Group:
                writer.WriteString("kind", "group");
                writer.WriteBoolean("isRef", parameter.IsRef);
                writer.WritePropertyName("params");
                WriteParameters(writer, parameter.GroupValue ?? new StepParameters());
                break;

            case StepParameterTypes.NumberSet:
                writer.WriteString("kind", "numberSet");
                writer.WriteBoolean("isRef", parameter.IsRef);
                writer.WriteNumber("minimum", parameter.NumberSetValue?.Minimum ?? 0);
                writer.WriteNumber("maximum", parameter.NumberSetValue?.Maximum ?? 0);
                writer.WriteNumber("step", parameter.NumberSetValue?.Step ?? 0);
                break;

            default:
                writer.WriteString("kind", "simple");
                writer.WriteBoolean("isRef", parameter.IsRef);
                writer.WriteString("value", Normalize(parameter.SimpleValue));
                break;
        }

        writer.WriteEndObject();
    }

    private static void WriteContentItem(Utf8JsonWriter writer, ContentItem item)
    {
        writer.WriteStartObject();
        writer.WriteString("type", Normalize(item.Type));
        writer.WriteString("value", Normalize(item.Value));
        writer.WriteBoolean("isRef", item.IsRef);
        writer.WriteString("placement", Normalize(item.Placement));
        writer.WriteNumber("durationMs", (long)Math.Floor(item.Duration.TotalMilliseconds));
        writer.WriteBoolean("waitForFinish", item.WaitForFinish);
        writer.WriteEndObject();
    }

    private static void WriteMedia(Utf8JsonWriter writer, SIDocument document)
    {
        writer.WriteStartObject();
        WriteMediaCollection(writer, "Images", document.Images);
        WriteMediaCollection(writer, "Audio", document.Audio);
        WriteMediaCollection(writer, "Video", document.Video);
        WriteMediaCollection(writer, "Html", document.Html);
        writer.WriteEndObject();
    }

    private static void WriteMediaCollection(Utf8JsonWriter writer, string name, DataCollection collection)
    {
        var entries = new List<MediaEntry>();

        foreach (var fileName in collection)
        {
            var file = collection.GetFile(fileName)
                ?? throw new InvalidOperationException($"media entry is missing: {name}/{fileName}");
            using var stream = file.Stream;
            var (sha256, size) = HashStream(stream);
            entries.Add(new MediaEntry(fileName, sha256, size));
        }

        entries.Sort((left, right) => string.CompareOrdinal(left.Name, right.Name));

        writer.WritePropertyName(name);
        writer.WriteStartArray();

        foreach (var entry in entries)
        {
            writer.WriteStartObject();
            writer.WriteString("name", Normalize(entry.Name));
            writer.WriteString("sha256", entry.Sha256);
            writer.WriteNumber("size", entry.Size);
            writer.WriteEndObject();
        }

        writer.WriteEndArray();
    }

    private static (string Sha256, long Size) HashStream(Stream stream)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        var buffer = new byte[81920];
        long size = 0;
        int read;

        while ((read = stream.Read(buffer, 0, buffer.Length)) > 0)
        {
            hash.AppendData(buffer, 0, read);
            size += read;
        }

        return (Convert.ToHexString(hash.GetHashAndReset()), size);
    }

    private static string Normalize(string? value) =>
        (value ?? "").Replace("\r\n", "\n").Replace('\r', '\n');

    private sealed record MediaEntry(string Name, string Sha256, long Size);
}
