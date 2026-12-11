using System.Text.Json;

namespace Oracle.Tests;

internal static class Fixtures
{
    public static string Root { get; } = FindRoot();

    public static string Example => Path.Combine(Root, "fixtures", "examples", "example.siq");

    public static string TestPackage => Path.Combine(Root, "fixtures", "si", "test.siq");

    public static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
    };

    private static string FindRoot()
    {
        var directory = new DirectoryInfo(AppContext.BaseDirectory);

        while (directory != null)
        {
            if (File.Exists(Path.Combine(directory.FullName, "fixtures", "si", "test.siq")))
            {
                return directory.FullName;
            }

            directory = directory.Parent;
        }

        throw new InvalidOperationException("Repository root with fixtures was not found.");
    }
}
