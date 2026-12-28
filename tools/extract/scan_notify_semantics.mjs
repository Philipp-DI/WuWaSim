#!/usr/bin/env node
/**
 * Authoritative notify inventory, read from the game's own C# scripts.
 *
 *   node tools/extract/scan_notify_semantics.mjs <exportRoot> [--json out.json]
 *
 * Every `Ts*` notify class implements `GetNotifyName()` returning the
 * designer-facing Chinese label, which states what the notify actually DOES. That
 * label — not the class name — is the authority. `tools/client-schema` reads the
 * classes into `client-schema.json` at the export root.
 *
 * Misreadings that came from inferring semantics off a class name:
 *   - `TsAnimNotifyStateAbsoluteTimeStop` sounded like the sim's freeze; its
 *     label is "动画和子弹冻结" (animation + bullet only) and it stops no clock.
 *   - `TsAnimNotifyStateSoftLock` sounded like an action/commitment lock; it is
 *     "开启镜头软锁" — CAMERA lock-on, gameplay-irrelevant. The real commitment
 *     data is DT_SkillInfo.InterruptLevel + TsAnimNotifyChangeSkillPriority
 *     ("修改技能优先级", body calls SetSkillPriority).
 *   - `TsAnimNotifyStateChangeSlot` is "切换组件到指定插槽" (attach a sub-mesh to a
 *     socket), so the MECHANISM is cosmetic — but reading only that far was also
 *     a mistake: which prop it attaches is a faithful SIGNAL of a weapon/stance
 *     change (Rebecca's two Intros target WeaponProp01 pistol vs WeaponProp02
 *     shotgun). A cosmetic mechanism can still be the best available marker.
 *
 * So this reports, per class: the label, the declared properties (the fields a
 * designer can set), and which of them the notify body actually READS. That
 * last column is what caught AbsoluteTimeStop's three dead properties.
 */
import { readFileSync, writeFileSync } from 'fs';
import { resolve, join } from 'path';

const root = process.argv[2];
if (!root) {
    console.error('usage: node scan_notify_semantics.mjs <exportRoot> [--json out.json]');
    process.exit(2);
}
const jsonIndex = process.argv.indexOf('--json');
const jsonOut = jsonIndex > 0 ? process.argv[jsonIndex + 1] : null;

const rows = JSON.parse(readFileSync(join(resolve(root), 'client-schema.json'), 'utf8')).notifies;

if (jsonOut) {
    writeFileSync(jsonOut, JSON.stringify({
        _meta: {
            source: 'Aki.Game.dll, the client\'s C# scripts (tools/client-schema)',
            generatedAt: new Date().toISOString(),
            note: 'GetNotifyName() is the designer-facing label and the authority on what a notify does. `dead` lists declared-but-never-read properties — do not classify on those.',
            count: rows.length,
        },
        notifies: rows,
    }, null, 1));
    console.error(`wrote ${jsonOut} (${rows.length} notify classes)`);
}

const filter = process.argv.find(arg => arg.startsWith('--grep='));
const pattern = filter ? new RegExp(filter.slice(7), 'i') : null;
for (const row of rows) {
    if (pattern && !pattern.test(row.notify) && !pattern.test(row.label ?? '')) continue;
    console.log(`${row.notify}  [${row.kind}]`);
    console.log(`    label   ${row.label ?? '(none — abstract/base?)'}`);
    if (row.declared.length) console.log(`    props   ${row.used.join(', ') || '(none read)'}${row.dead.length ? `   DEAD: ${row.dead.join(', ')}` : ''}`);
    if (row.calls.length) console.log(`    calls   ${row.calls.join(', ')}`);
}
console.error(`\n${rows.length} notify classes scanned`);
