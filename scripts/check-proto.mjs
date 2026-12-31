#!/usr/bin/env node
import { checkWAProtoDir } from '../lib/Utils/proto-checker.js';
const dir = new URL('../WAProto', import.meta.url).pathname;
const r = checkWAProtoDir(dir);
console.log(JSON.stringify({ counts: r.counts, fingerprint: r.fingerprint, ok: r.ok, problemCount: r.problems.length }, null, 2));
for (const p of r.problems.slice(0, 50)) console.log(`[${p.severity}] ${p.kind}: ${p.message}`);
if (r.problems.length > 50) console.log(`... and ${r.problems.length - 50} more`);
process.exit(r.ok ? 0 : 1);
