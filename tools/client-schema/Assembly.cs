using System.Reflection.Emit;
using System.Reflection.Metadata;
using System.Reflection.Metadata.Ecma335;
using System.Reflection.PortableExecutable;

/// <summary>One IL instruction. Member and Owner name the method, field or type it refers to.</summary>
record Instruction(int Offset, string Op, object? Constant = null, string? Member = null, string? Owner = null, int[]? Targets = null);

record Method(string Name, List<Instruction> Body);

/// <summary>A .NET assembly opened for reading only: nothing in it is loaded or run.</summary>
sealed class ScriptAssembly : IDisposable
{
    static readonly Dictionary<ushort, OpCode> OpCodesByValue = typeof(OpCodes).GetFields()
        .Select(field => (OpCode)field.GetValue(null)!).ToDictionary(code => (ushort)code.Value);

    readonly PEReader pe;
    readonly MetadataReader metadata;

    public ScriptAssembly(string path)
    {
        var bytes = File.ReadAllBytes(path);
        // 4.0 ships these files with a few zero bytes in front of the PE header.
        var start = Array.FindIndex(bytes, value => value != 0);
        if (start < 0 || bytes[start] != 'M' || bytes[start + 1] != 'Z')
            throw new InvalidDataException($"{path} is not a .NET assembly.");
        pe = new PEReader(new MemoryStream(bytes, start, bytes.Length - start));
        metadata = pe.GetMetadataReader();
    }

    public IEnumerable<TypeDefinition> Types => metadata.TypeDefinitions.Select(metadata.GetTypeDefinition);
    public string Name(TypeDefinition type) => metadata.GetString(type.Name);
    public string Namespace(TypeDefinition type) => metadata.GetString(type.Namespace);

    /// <summary>The one type with this name (and namespace, when given); anything else is an error.</summary>
    public TypeDefinition Single(string name, string? inNamespace = null)
    {
        var found = Types.Where(type => Name(type) == name && (inNamespace is null || Namespace(type) == inNamespace)).ToList();
        return found.Count == 1 ? found[0] : throw new InvalidDataException($"expected one type {name}, found {found.Count}.");
    }

    public IEnumerable<(string Name, object? Value)> Constants(TypeDefinition type)
    {
        foreach (var handle in type.GetFields())
        {
            var field = metadata.GetFieldDefinition(handle);
            if (field.GetDefaultValue().IsNil) continue;
            var constant = metadata.GetConstant(field.GetDefaultValue());
            yield return (metadata.GetString(field.Name), metadata.GetBlobReader(constant.Value).ReadConstant(constant.TypeCode));
        }
    }

    public IEnumerable<Method> Methods(TypeDefinition type)
    {
        foreach (var handle in type.GetMethods())
        {
            var method = metadata.GetMethodDefinition(handle);
            if (method.RelativeVirtualAddress == 0) continue;
            yield return new Method(metadata.GetString(method.Name),
                Decode(pe.GetMethodBody(method.RelativeVirtualAddress).GetILBytes()!));
        }
    }

    List<Instruction> Decode(byte[] il)
    {
        var body = new List<Instruction>();
        for (var at = 0; at < il.Length;)
        {
            var offset = at;
            ushort value = il[at++];
            if (value == 0xFE) value = (ushort)(0xFE00 | il[at++]);
            var code = OpCodesByValue[value];
            var name = code.Name!;
            switch (code.OperandType)
            {
                case OperandType.InlineNone:
                    body.Add(new(offset, name, ImplicitConstant(name)));
                    break;
                case OperandType.ShortInlineI:
                    body.Add(new(offset, name, (int)(sbyte)il[at])); at += 1; break;
                case OperandType.InlineI:
                    body.Add(new(offset, name, BitConverter.ToInt32(il, at))); at += 4; break;
                case OperandType.InlineI8:
                    body.Add(new(offset, name, BitConverter.ToInt64(il, at))); at += 8; break;
                case OperandType.ShortInlineR:
                    body.Add(new(offset, name, BitConverter.ToSingle(il, at))); at += 4; break;
                case OperandType.InlineR:
                    body.Add(new(offset, name, BitConverter.ToDouble(il, at))); at += 8; break;
                case OperandType.ShortInlineVar:
                    body.Add(new(offset, name)); at += 1; break;
                case OperandType.InlineVar:
                    body.Add(new(offset, name)); at += 2; break;
                case OperandType.ShortInlineBrTarget:
                    body.Add(new(offset, name, Targets: [at + 1 + (sbyte)il[at]])); at += 1; break;
                case OperandType.InlineBrTarget:
                    body.Add(new(offset, name, Targets: [at + 4 + BitConverter.ToInt32(il, at)])); at += 4; break;
                case OperandType.InlineSwitch:
                    var count = BitConverter.ToInt32(il, at);
                    var end = at + 4 + 4 * count;
                    var targets = new int[count];
                    for (var i = 0; i < count; i++) targets[i] = end + BitConverter.ToInt32(il, at + 4 + 4 * i);
                    body.Add(new(offset, name, Targets: targets)); at = end; break;
                case OperandType.InlineString:
                    body.Add(new(offset, name, metadata.GetUserString((UserStringHandle)MetadataTokens.Handle(BitConverter.ToInt32(il, at)))));
                    at += 4; break;
                default:
                    var (owner, member) = Resolve(MetadataTokens.EntityHandle(BitConverter.ToInt32(il, at)));
                    body.Add(new(offset, name, Member: member, Owner: owner)); at += 4; break;
            }
        }
        return body;
    }

    static object? ImplicitConstant(string op) =>
        op == "ldc.i4.m1" ? -1 : op.StartsWith("ldc.i4.") && int.TryParse(op["ldc.i4.".Length..], out var value) ? value : null;

    (string? Owner, string Member) Resolve(EntityHandle handle)
    {
        if (handle.Kind == HandleKind.MethodSpecification)
            handle = metadata.GetMethodSpecification((MethodSpecificationHandle)handle).Method;
        switch (handle.Kind)
        {
            case HandleKind.MethodDefinition:
                var method = metadata.GetMethodDefinition((MethodDefinitionHandle)handle);
                return (TypeName(method.GetDeclaringType()), metadata.GetString(method.Name));
            case HandleKind.FieldDefinition:
                var field = metadata.GetFieldDefinition((FieldDefinitionHandle)handle);
                return (TypeName(field.GetDeclaringType()), metadata.GetString(field.Name));
            case HandleKind.MemberReference:
                var reference = metadata.GetMemberReference((MemberReferenceHandle)handle);
                return (TypeName(reference.Parent), metadata.GetString(reference.Name));
            default:
                return (null, TypeName(handle));
        }
    }

    string TypeName(EntityHandle handle) => handle.Kind switch
    {
        HandleKind.TypeDefinition => metadata.GetString(metadata.GetTypeDefinition((TypeDefinitionHandle)handle).Name),
        HandleKind.TypeReference => metadata.GetString(metadata.GetTypeReference((TypeReferenceHandle)handle).Name),
        _ => handle.Kind.ToString(),
    };

    public void Dispose() => pe.Dispose();
}
