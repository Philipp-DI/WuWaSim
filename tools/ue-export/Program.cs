// Headless game-file export, driven by tools/export-game.mjs:
//   UeExport --paks <dir> [--paks <dir> ...] --keys <json> --regex <pattern> --out <root>
// Writes the raw bytes of every file whose path matches --regex under --out, minus
// the leading "Client/" (the layout the extractors read). A path in both a base pak and
// its `_P` pak is written once: CUE4Parse resolves it to the `_P` copy.

using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using CUE4Parse.Compression;
using CUE4Parse.Encryption.Aes;
using CUE4Parse.FileProvider;
using CUE4Parse.UE4.Objects.Core.Misc;
using CUE4Parse.UE4.Versions;
using CUE4Parse.UE4.VirtualFileSystem;
using Serilog;

Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.BelowNormal;
Log.Logger = new LoggerConfiguration().MinimumLevel.Warning().WriteTo.Console().CreateLogger();

var options = ParseArgs(args);
if (options is null)
{
    Console.Error.WriteLine("Usage: UeExport --paks <dir> [--paks <dir> ...] --keys <json> --regex <pattern> --out <root>");
    return 2;
}

var clock = Stopwatch.StartNew();
var oodlePath = Path.Combine(AppContext.BaseDirectory, OodleHelper.OODLE_NAME_CURRENT);
await OodleHelper.InitializeAsync(oodlePath);
if (OodleHelper.Instance is null)
{
    Console.Error.WriteLine($"Oodle is unavailable (expected at {oodlePath}); Wuthering Waves paks cannot be decompressed without it.");
    return 1;
}

var keys = ReadKeys(options.KeysPath);
var directories = options.PakDirs.Select(dir => new DirectoryInfo(dir)).ToArray();
using var provider = new DefaultFileProvider(directories[0], directories[1..], SearchOption.TopDirectoryOnly,
    new VersionContainer(EGame.GAME_WutheringWaves), StringComparer.OrdinalIgnoreCase);
provider.Initialize();
var registered = provider.UnloadedVfs.Count + provider.MountedVfs.Count;
await provider.SubmitKeysAsync(keys);
await provider.MountAsync();
Console.WriteLine($"mounted  {provider.MountedVfs.Count} of {registered} paks ({keys.Count} keys) in {clock.Elapsed.TotalSeconds:F0} s");
foreach (var reader in provider.UnloadedVfs.OrderBy(reader => reader.Name))
    Console.WriteLine($"  NOT MOUNTED {reader.Name} (key {reader.EncryptionKeyGuid}: {(keys.ContainsKey(reader.EncryptionKeyGuid) ? "key rejected" : "no key")})");

var selection = new Regex(options.Pattern, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
var paths = provider.Files.Keys.Where(path => selection.IsMatch(path)).ToHashSet(StringComparer.OrdinalIgnoreCase);
if (paths.Count == 0)
{
    Console.Error.WriteLine("No file matched the selection pattern.");
    return 1;
}

var fromPak = new Dictionary<string, int>();
long bytes = 0;
var failed = 0;
foreach (var path in paths.Order(StringComparer.OrdinalIgnoreCase))
{
    var file = provider.Files[path];
    var relative = file.Path.StartsWith("Client/", StringComparison.OrdinalIgnoreCase) ? file.Path["Client/".Length..] : file.Path;
    var target = Path.Combine(options.OutRoot, relative);
    try
    {
        var data = file.Read();
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        File.WriteAllBytes(target, data);
        bytes += data.Length;
        var pak = file is VfsEntry entry ? entry.Vfs.Name : "(loose file)";
        fromPak[pak] = fromPak.GetValueOrDefault(pak) + 1;
    }
    catch (Exception error)
    {
        Console.Error.WriteLine($"  FAILED {file.Path}: {error.Message}");
        failed++;
    }
}

Console.WriteLine($"exported {paths.Count - failed} files, {bytes / 1048576.0:F1} MB, to {options.OutRoot}");
foreach (var (pak, count) in fromPak.OrderByDescending(pair => pair.Value))
    Console.WriteLine($"  {count,6}  from {pak}");
using var self = Process.GetCurrentProcess();
Console.WriteLine($"done in {clock.Elapsed.TotalSeconds:F0} s, peak memory {self.PeakWorkingSet64 / 1048576} MB");
return failed == 0 ? 0 : 1;

static Options? ParseArgs(string[] args)
{
    var pakDirs = new List<string>();
    string? keys = null, pattern = null, outRoot = null;
    for (var i = 0; i + 1 < args.Length; i += 2)
    {
        switch (args[i])
        {
            case "--paks": pakDirs.Add(args[i + 1]); break;
            case "--keys": keys = args[i + 1]; break;
            case "--regex": pattern = args[i + 1]; break;
            case "--out": outRoot = args[i + 1]; break;
            default: return null;
        }
    }
    return pakDirs.Count > 0 && keys is not null && pattern is not null && outRoot is not null
        ? new Options(pakDirs, keys, pattern, outRoot)
        : null;
}

// Every key the file holds, by GUID; the main key is the zero GUID. Two sources
// disagreeing on one GUID is an error, not a choice to make silently.
static Dictionary<FGuid, FAesKey> ReadKeys(string path)
{
    using var document = JsonDocument.Parse(File.ReadAllText(path));
    var keySets = document.RootElement.TryGetProperty("PerDirectory", out var profiles)
        ? profiles.EnumerateObject()
            .Where(profile => profile.Value.TryGetProperty("GameName", out var name) && name.GetString() == "Wuthering Waves")
            .Select(profile => profile.Value.GetProperty("AesKeys"))
            .ToList()
        : [document.RootElement];

    var hexByGuid = new Dictionary<FGuid, string>();
    void Add(FGuid guid, string? hex)
    {
        if (string.IsNullOrWhiteSpace(hex)) return;
        if (hexByGuid.TryGetValue(guid, out var known) && !string.Equals(known, hex, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException($"{path}: two different keys for GUID {guid}.");
        hexByGuid[guid] = hex;
    }
    foreach (var set in keySets)
    {
        if (set.TryGetProperty("mainKey", out var main)) Add(new FGuid(), main.GetString());
        if (!set.TryGetProperty("dynamicKeys", out var dynamic)) continue;
        foreach (var entry in dynamic.EnumerateArray())
            Add(new FGuid(entry.GetProperty("guid").GetString()!), entry.GetProperty("key").GetString());
    }
    if (hexByGuid.Count == 0) throw new InvalidDataException($"{path}: no Wuthering Waves AES keys found.");
    return hexByGuid.ToDictionary(pair => pair.Key, pair => new FAesKey(pair.Value));
}

record Options(List<string> PakDirs, string KeysPath, string Pattern, string OutRoot);
