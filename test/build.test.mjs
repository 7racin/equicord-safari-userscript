// SPDX-License-Identifier: GPL-3.0-or-later

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const outputPath = resolve(root, "dist/Equicord-Safari.user.js");

test("generated userscript contains the Safari loader", async () => {
    const output = await readFile(outputPath, "utf8");

    assert.ok(output.length > 2_000_000);
    assert.match(output, /@inject-into\s+content/);
    assert.match(output, /function embeddedEquicordSource\(\)/);
    assert.match(output, /function safariRuntimeFix\(\)/);
    assert.match(output, /webpackChunkdiscord_app/);
    assert.match(output, /Settings layout attached/);
    assert.match(output, /Style root attached/);
    assert.match(output, /vencordRootNode/);
    assert.match(output, /return\{\.\.\.[$\w]+,dummyColor:[$\w]+\}/);
    assert.match(output, /function [$\w]+\(\)\{return false\}function [$\w]+\(/);
    assert.match(output, /translate\.googleapis\.com\/translate_a\/single/);
    assert.doesNotMatch(output, /translate-pa\.googleapis\.com/);
    assert.doesNotMatch(output, /\bAIza[0-9A-Za-z_-]{35}\b/);
    assert.doesNotMatch(output, /\bunsafeWindow\b/);
});

test("generated userscript has valid JavaScript syntax", () => {
    const result = spawnSync(process.execPath, ["--check", outputPath], {
        encoding: "utf8"
    });

    assert.equal(result.status, 0, result.stderr || result.stdout);
});

test("build metadata records reproducible hashes", async () => {
    const info = JSON.parse(await readFile(resolve(root, "dist/build-info.json"), "utf8"));

    assert.match(info.generatedVersion, /^\d+(?:\.\d+)+$/);
    assert.match(info.upstreamSha256, /^[a-f0-9]{64}$/);
    assert.match(info.outputSha256, /^[a-f0-9]{64}$/);
});
