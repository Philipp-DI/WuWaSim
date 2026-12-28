"""Read any table out of the game's ConfigDB, using the client's own schema.

The game ships its config as ~500 SQLite files under
`Content/Aki/ConfigDB/db_*.db`, each holding one table of `(Id, BinData)` rows
where BinData is a FlatBuffers blob. It also ships the matching accessors as C#
in `Content/Aki/ScriptAssemblies/`, which spell out, per field, the vtable
offset, the read type and the default.

So the schema never has to be guessed or reverse-engineered: `tools/client-schema`
reads it from the assemblies into `client-schema.json` at the export root
(`tools/export-game.mjs` runs it), and every field comes back typed and named.

Why this exists: the project's pre-existing `data/bindata/*.json` are
third-party extractions of four of these tables (damage, baseproperty,
roleinfo, skill). They are trustworthy as data, but they are four tables out of
~500 and their field naming is someone else's convention. Anything the sim
still derives by regex over kit text — stack caps, gain triggers, status
tables — should be checked against the game's own table first.

Usage:
    from configdb import ConfigDB
    db = ConfigDB(r"<exportRoot>")   # export folder holding Content/
    for row in db.read('db_buff', 'Buff'):
        print(row['Id'], row['StackLimitCount'])

`python configdb.py <export-root> <Accessor>` prints a field/offset summary,
which is the quickest way to see what a table holds before writing anything.
"""
import json
import os
import sqlite3
import struct
import sys

# The FlatBuffers ByteBuffer method an accessor calls -> (struct code, size).
_SCALAR = {
    'Get': ('<B', 1), 'GetSbyte': ('<b', 1),
    'GetShort': ('<h', 2), 'GetUshort': ('<H', 2),
    'GetInt': ('<i', 4), 'GetUint': ('<I', 4),
    'GetLong': ('<q', 8), 'GetUlong': ('<Q', 8),
    'GetFloat': ('<f', 4), 'GetDouble': ('<d', 8),
}


def client_schema(export_root):
    """What the client's scripts say about its data (tools/client-schema)."""
    path = os.path.join(export_root, 'client-schema.json')
    if not os.path.exists(path):
        raise SystemExit(f'No client-schema.json in {export_root!r} — run node tools/export-game.mjs.')
    with open(path, encoding='utf-8') as handle:
        return json.load(handle)


class Table:
    """One FlatBuffers table inside a blob."""

    def __init__(self, buf, pos):
        self.buf = buf
        self.pos = pos
        self.vtable = pos - struct.unpack_from('<i', buf, pos)[0]
        self.vtable_len = struct.unpack_from('<H', buf, self.vtable)[0]

    def _offset(self, vtable_offset):
        if vtable_offset >= self.vtable_len:
            return 0
        return struct.unpack_from('<H', self.buf, self.vtable + vtable_offset)[0]

    def _indirect(self, pos):
        return pos + struct.unpack_from('<I', self.buf, pos)[0]

    def scalar(self, vtable_offset, code, default=0):
        off = self._offset(vtable_offset)
        if not off:
            return default
        return struct.unpack_from(code, self.buf, self.pos + off)[0]

    def string(self, vtable_offset):
        off = self._offset(vtable_offset)
        if not off:
            return None
        pos = self._indirect(self.pos + off)
        length = struct.unpack_from('<I', self.buf, pos)[0]
        return self.buf[pos + 4:pos + 4 + length].decode('utf-8', 'replace')

    def _vector(self, vtable_offset):
        off = self._offset(vtable_offset)
        if not off:
            return None, 0
        pos = self._indirect(self.pos + off)
        return pos + 4, struct.unpack_from('<I', self.buf, pos)[0]

    def vec_scalar(self, vtable_offset, code, size):
        start, count = self._vector(vtable_offset)
        if start is None:
            return []
        return [struct.unpack_from(code, self.buf, start + i * size)[0] for i in range(count)]

    def vec_string(self, vtable_offset):
        start, count = self._vector(vtable_offset)
        if start is None:
            return []
        out = []
        for i in range(count):
            pos = self._indirect(start + i * 4)
            length = struct.unpack_from('<I', self.buf, pos)[0]
            out.append(self.buf[pos + 4:pos + 4 + length].decode('utf-8', 'replace'))
        return out


class ConfigDB:
    def __init__(self, export_root):
        self.root = export_root
        self.db_dir = os.path.join(export_root, 'Content', 'Aki', 'ConfigDB')
        if not os.path.isdir(self.db_dir):
            raise SystemExit(f'ConfigDB not found under {export_root!r} — pass the '
                             f'export root (the folder holding Content/).')
        self.tables = client_schema(export_root)['tables']

    def schema(self, accessor):
        """Field spec of one table: name -> (offset, kind, code, size, default).

        kind is 'scalar' | 'string' | 'vec_scalar' | 'vec_string'. Fields that are
        nested tables (TagLogic and friends) are not listed. An absent scalar reads
        as its DEFAULT, not 0: StackLimitCount defaults to 1.
        """
        if accessor not in self.tables:
            raise SystemExit(f'No table {accessor} in client-schema.json')
        return {name: (offset, kind, *_SCALAR.get(reader, (None, 0)), default)
                for name, (offset, kind, reader, default) in self.tables[accessor].items()}

    def read(self, db_name, accessor, fields=None, table=None):
        """Every row of a table as a dict. `fields` limits which are decoded.

        `table` names the SQLite table when the file holds more than one —
        db_property.db carries baseproperty, propertyindex and
        monsterpropertygrowth together, and the first-table default picks the
        wrong one there.
        """
        wanted = {name: spec for name, spec in self.schema(accessor).items()
                  if fields is None or name in fields}

        path = os.path.join(self.db_dir, db_name + '.db')
        connection = sqlite3.connect(path)
        if table is None:
            table = connection.execute(
                "select name from sqlite_master where type='table'").fetchone()[0]
        columns = [row[1] for row in connection.execute(f'PRAGMA table_info("{table}")')]
        key = columns[0]

        out = []
        for _, blob in connection.execute(f'select "{key}", BinData from "{table}"'):
            root = Table(blob, struct.unpack_from('<I', blob, 0)[0])
            row = {}
            for nice, (off, kind, code, size, default) in wanted.items():
                if kind == 'scalar':
                    row[nice] = root.scalar(off, code, default)
                elif kind == 'string':
                    row[nice] = root.string(off)
                elif kind == 'vec_scalar':
                    row[nice] = root.vec_scalar(off, code, size)
                else:
                    row[nice] = root.vec_string(off)
            out.append(row)
        connection.close()
        return out


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    database = ConfigDB(sys.argv[1])
    print(json.dumps(database.schema(sys.argv[2]), indent=1))
