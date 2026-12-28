// Read what the extractors need out of the client's C# scripts:
//   ClientSchema <ScriptAssemblies dir> <output json>
// Up to 3.8 the same facts were parsed from the client's JavaScript; 4.0 ships none.
//   tables       every ConfigDB table's FlatBuffers fields: name -> [offset, kind, reader, default]
//   attributes   EAttributeType: id -> name (the network enum; Aki.Game.dll has an older copy with other names)
//   extraEffects effect / execution: ExtraEffectID -> class; requirement: type -> the field it checks
//   notifies     every Ts* animation notify: label, properties, the calls it makes
// A shape this reader does not know is an error, never a smaller output.

using System.Text.Encodings.Web;
using System.Text.Json;

if (args.Length != 2)
{
    Console.Error.WriteLine("Usage: ClientSchema <ScriptAssemblies dir> <output json>");
    return 2;
}

using var generated = new ScriptAssembly(Path.Combine(args[0], "Aki.Generated.dll"));
using var game = new ScriptAssembly(Path.Combine(args[0], "Aki.Game.dll"));
using var protocol = new ScriptAssembly(Path.Combine(args[0], "Aki.Protocol.dll"));

var tables = Tables(generated);
var attributes = protocol.Constants(protocol.Single("EAttributeType", "Aki.Protocol"))
    .ToDictionary(member => Convert.ToInt32(member.Value).ToString(), member => member.Name);
var define = game.Methods(game.Single("ExtraEffectDefine")).ToList();
var effect = ClassById(define.Single(method => method.Name == "GetBuffEffectClass").Body);
var execution = ClassById(define.Single(method => method.Name == "GetBuffExecutionClass").Body);
var requirement = RequirementFields(game.Methods(game.Single("BuffEffectBase")).Single(method => method.Name == "CheckOneRequire").Body);
var notifies = Notifies(game);

foreach (var (what, count) in new[] { ("tables", tables.Count), ("attributes", attributes.Count), ("effects", effect.Count),
    ("executions", execution.Count), ("requirements", requirement.Count), ("notifies", notifies.Count) })
{
    if (count == 0) throw new InvalidDataException($"no {what} found: the client's scripts changed shape.");
    Console.WriteLine($"{what,-13}{count}");
}

File.WriteAllText(args[1], JsonSerializer.Serialize(
    new { tables, attributes, extraEffects = new { effect, execution, requirement }, notifies },
    new JsonSerializerOptions { WriteIndented = true, IndentSize = 1, NewLine = "\n", Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));
return 0;

static SortedDictionary<string, Dictionary<string, object?[]>> Tables(ScriptAssembly assembly)
{
    var tables = new SortedDictionary<string, Dictionary<string, object?[]>>(StringComparer.Ordinal);
    foreach (var type in assembly.Types.Where(type => assembly.Namespace(type) == "Aki.Config"))
    {
        var fields = new Dictionary<string, object?[]>();
        foreach (var method in assembly.Methods(type))
            if (Field(method.Body) is { } field)
                fields[method.Name.StartsWith("get_") ? method.Name[4..] : method.Name] = field;
        if (fields.Count > 0) tables[assembly.Name(type)] = fields;
    }
    return tables;
}

// A generated FlatBuffers accessor: `o = __offset(N); return o != 0 ? read : default`.
// Null for everything else, including fields that are nested tables.
static object?[]? Field(List<Instruction> body)
{
    var offsetCall = body.FindIndex(step => step.Member == "__offset");
    if (offsetCall < 1) return null;
    bool Calls(string name) => body.Any(step => step.Member == name);
    if (Calls("__assign") || Calls("__vector_len") || Calls("__vector_as_span") || Calls("__vector_as_array")) return null;

    var offset = (int)body[offsetCall - 1].Constant!;
    var vector = Calls("__vector");
    if (Calls("__string")) return [offset, vector ? "vec_string" : "string", null, null];
    var reader = body.LastOrDefault(step => step.Owner == "ByteBuffer" && step.Member!.StartsWith("Get"))?.Member;
    if (reader is null) return null;
    if (vector) return [offset, "vec_scalar", reader, null];
    var fallback = body.Skip(offsetCall + 1).TakeWhile(step => step.Op != "ret").FirstOrDefault(step => step.Constant is not null)?.Constant
        ?? throw new InvalidDataException($"scalar field at offset {offset} has no default.");
    return [offset, "scalar", reader, fallback];
}

// Where a method that switches on an integer goes for one value: the first
// instruction that is not part of the dispatch. `loadsKey` marks the key's load.
static int CaseStart(List<Instruction> body, int key, Func<Instruction, bool> loadsKey)
{
    var indexByOffset = body.Select((step, index) => (step.Offset, index)).ToDictionary(pair => pair.Offset, pair => pair.index);
    var stack = new Stack<int>();
    var keyIsStored = false;
    for (var at = 0; ;)
    {
        var step = body[at];
        if (loadsKey(step)) { stack.Clear(); stack.Push(key); at++; continue; }
        if (step.Constant is int constant) { stack.Push(constant); at++; continue; }
        if (step.Op.StartsWith("ldarg") && stack.Count == 0 && loadsKey(body[at + 1])) { at++; continue; }
        if (step.Op.StartsWith("stloc") && stack.Count == 1 && !keyIsStored) { stack.Pop(); keyIsStored = true; at++; continue; }
        if (step.Op.StartsWith("ldloc") && keyIsStored && stack.Count == 0) { stack.Push(key); at++; continue; }
        if (step.Op == "sub") { var right = stack.Pop(); stack.Push(stack.Pop() - right); at++; continue; }
        if (step.Op == "switch")
        {
            var index = stack.Pop();
            at = index >= 0 && index < step.Targets!.Length ? indexByOffset[step.Targets[index]] : at + 1;
            continue;
        }
        var op = step.Op.Replace(".s", "");
        if (op == "br") { at = indexByOffset[step.Targets![0]]; continue; }
        if (op is "beq" or "bgt" or "blt" or "bge" or "ble" or "bne.un" && stack.Count == 2)
        {
            int right = stack.Pop(), left = stack.Pop();
            var taken = op switch { "beq" => left == right, "bne.un" => left != right, "bgt" => left > right, "blt" => left < right, "bge" => left >= right, _ => left <= right };
            at = taken ? indexByOffset[step.Targets![0]] : at + 1;
            continue;
        }
        return at;
    }
}

static IEnumerable<(int Id, int Start)> Cases(List<Instruction> body, Func<Instruction, bool> loadsKey)
{
    var fallthrough = CaseStart(body, int.MinValue / 2, loadsKey);
    return Enumerable.Range(0, 10000).Select(id => (id, CaseStart(body, id, loadsKey))).Where(pair => pair.Item2 != fallthrough);
}

static SortedDictionary<int, string> ClassById(List<Instruction> body)
{
    var classes = new SortedDictionary<int, string>();
    foreach (var (id, start) in Cases(body, step => step.Op == "ldarg.0"))
        classes[id] = body[start].Op == "ldtoken" ? body[start].Member!
            : throw new InvalidDataException($"ExtraEffect {id} does not name a class.");
    return classes;
}

// Each case casts the requirement to its own class and reads that class's field.
// RequireTargetType only says WHOSE state is read, so it is never the answer.
static SortedDictionary<int, string> RequirementFields(List<Instruction> body)
{
    var fields = new SortedDictionary<int, string>();
    foreach (var (id, start) in Cases(body, step => step.Member == "get_Type"))
    {
        var cast = body.Skip(start).First(step => step.Op == "isinst").Member!;
        fields[id] = body.Skip(start).First(step => step.Op == "ldfld" && step.Owner == cast && !step.Member!.StartsWith("RequireTargetType")).Member!;
    }
    return fields;
}

static List<object> Notifies(ScriptAssembly assembly)
{
    var notifies = new List<(string Name, object Row)>();
    foreach (var type in assembly.Types)
    {
        var path = assembly.Constants(type).FirstOrDefault(constant => constant.Name == "__ObjectPath").Value as string ?? "";
        var kind = path.StartsWith("/Game/Aki/TypeScript/Game/AnimNotifyState/") ? "state"
            : path.StartsWith("/Game/Aki/TypeScript/Game/AnimNotify/") ? "instant" : null;
        if (kind is null) continue;
        var name = assembly.Name(type);
        // The designer's own code sits in *_Implementation and plain helpers; the
        // property accessors and __CPPCALL_ wrappers are generated glue.
        var methods = assembly.Methods(type).ToList();
        var declared = methods.Where(method => method.Name.StartsWith("get_") && methods.Any(other => other.Name == "set_" + method.Name[4..]))
            .Select(method => method.Name[4..]).ToList();
        var written = methods.Where(method => !method.Name.StartsWith("get_") && !method.Name.StartsWith("set_") && !method.Name.StartsWith("__")
            && method.Name is not (".ctor" or ".cctor" or "StaticClass") && !methods.Any(other => other.Name == method.Name + "_Implementation")).ToList();
        var calls = written.SelectMany(method => method.Body).Where(step => step.Op is "call" or "callvirt").ToList();
        var used = declared.Where(property => calls.Any(call => call.Owner == name && call.Member == "get_" + property)).ToList();
        var label = written.FirstOrDefault(method => method.Name.StartsWith("GetNotifyName"))?.Body
            .FirstOrDefault(step => step.Op == "ldstr")?.Constant as string;
        notifies.Add((name, new
        {
            notify = name, kind, label, declared, used, dead = declared.Except(used).ToList(),
            calls = calls.Select(call => call.Member!).Where(call => !call.StartsWith("get_") && !call.StartsWith("set_") && !call.StartsWith("op_") && call != ".ctor").Distinct().ToList(),
        }));
    }
    return notifies.OrderBy(notify => notify.Name, StringComparer.Ordinal).Select(notify => notify.Row).ToList();
}
