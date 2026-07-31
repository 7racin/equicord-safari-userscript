#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceUrl = process.env.EQUICORD_USERSCRIPT_URL ||
    "https://raw.githubusercontent.com/Equicord/Equibuilds/main/userscript/Equicord.user.js";
const wrapperVersion = "2";
const sourcePatches = [
    [
        "Object.defineProperty(unsafeWindow,\"DiscordSentry\",{configurable:!0,set(){new ie(\"NoTrack\",\"#8caaee\").error(\"Failed to disable Sentry. Falling back to deleting window.DiscordSentry\"),Reflect.deleteProperty(Function.prototype,\"d\"),Reflect.deleteProperty(unsafeWindow,\"DiscordSentry\")}})",
        "0"
    ],
    ["Object.defineProperty(unsafeWindow,'Vencord',{get:()=>Vencord});", ""],
    ["({localStorage:Br}=unsafeWindow)", "Br=window.__equicordSafariStorage"],
    [
        "async function Rut(){await Mp,qb(\"WebpackReady\"),But()}",
        "async function Rut(){await Promise.race([Mp,new Promise(e=>setTimeout(e,2000))]),qb(\"WebpackReady\"),But()}"
    ],
    [
        /return\{\.\.\.structuredClone\(([$\w]+)\),dummyColor:([$\w]+)\}/,
        "return{...$1,dummyColor:$2}"
    ],
    [
        /function ([$\w]+)\(([$\w]+),([$\w]+),([$\w]+)\)\{return \2!=="never"&&\(\2==="always"\|\|\3>0\|\|\4\)\}/,
        "function $1(){return false}"
    ],
    [
        /"https:\/\/translate-pa\.googleapis\.com\/v1\/translate\?"\+new URLSearchParams\(\{"params\.client":"gtx",dataTypes:"TRANSLATION",key:"AIza[0-9A-Za-z_-]{35}","query\.sourceLanguage":([$\w]+),"query\.targetLanguage":([$\w]+),"query\.text":([$\w]+)\}\)/,
        (_, sourceLanguage, targetLanguage, text) =>
            `"https://translate.googleapis.com/translate_a/single?"+new URLSearchParams({client:"gtx",sl:${sourceLanguage},tl:${targetLanguage},dt:"t",q:${text}})`
    ],
    [
        /let\{sourceLanguage:([$\w]+),translation:([$\w]+)\}=await ([$\w]+)\.json\(\);return\{sourceLanguage:([$\w]+)\[\1\]\?\?\1,text:\2\}/,
        (_, sourceLanguage, translation, response, languages) =>
            `let ${translation}=await ${response}.json(),${sourceLanguage}=${translation}[2];return{sourceLanguage:${languages}[${sourceLanguage}]??${sourceLanguage},text:${translation}[0].map(e=>e[0]).join("")}`
    ]
];

function sha256(value) {
    return createHash("sha256").update(value).digest("hex");
}

function extractUpstream(upstream) {
    const metadataEnd = upstream.indexOf("// ==/UserScript==");
    const bodyStart = upstream.indexOf("\n", metadataEnd);
    const version = upstream.match(/^\/\/\s+@version\s+(.+?)\r?$/m)?.[1];
    if (metadataEnd === -1 || bodyStart === -1 || !version) {
        throw new Error("Upstream userscript metadata is incomplete");
    }
    return { body: upstream.slice(bodyStart + 1).trimStart(), version };
}

function validateUpstream(body) {
    if (body.length < 1_000_000) {
        throw new Error(`Upstream bundle is unexpectedly small: ${body.length} bytes`);
    }
}

function adaptUpstream(body) {
    let source = body;

    for (const [find, replacement] of sourcePatches) {
        const next = source.replace(find, replacement);
        if (next === source) {
            throw new Error(`Upstream bundle changed; missing patch: ${String(find)}`);
        }
        source = next;
    }

    source = source.replace(/\bunsafeWindow\b/g, "window");
    if (/\bAIza[0-9A-Za-z_-]{35}\b/.test(source)) {
        throw new Error("Adapted bundle contains a Google API key");
    }
    return source;
}

function metadata(version) {
    return `// ==UserScript==
// @name            Equicord for Safari
// @description     Experimental Safari Userscripts loader for Equicord
// @version         ${version}.${wrapperVersion}
// @author          Equicord contributors and 7racin
// @namespace       https://github.com/7racin/equicord-safari-userscript
// @homepageURL     https://github.com/7racin/equicord-safari-userscript
// @supportURL      https://github.com/7racin/equicord-safari-userscript/issues
// @downloadURL     https://raw.githubusercontent.com/7racin/equicord-safari-userscript/main/dist/Equicord-Safari.user.js
// @updateURL       https://raw.githubusercontent.com/7racin/equicord-safari-userscript/main/dist/Equicord-Safari.user.js
// @icon            https://raw.githubusercontent.com/Equicord/Equicord/refs/heads/main/browser/icon.png
// @license         GPL-3.0-or-later
// @match           *://discord.com/*
// @match           *://*.discord.com/*
// @run-at          document-start
// @weight          999
// @inject-into     content
// @grant           GM_xmlhttpRequest
// @grant           GM.xmlHttpRequest
// @connect         *
// @compatible      safari Safari + Userscripts for macOS
// ==/UserScript==`;
}

const response = await fetch(sourceUrl, {
    headers: { "user-agent": "equicord-safari-userscript-builder" }
});
if (!response.ok) {
    throw new Error(`Failed to download Equicord: HTTP ${response.status}`);
}

const upstream = await response.text();
const { body, version } = extractUpstream(upstream);
validateUpstream(body);
const adaptedBody = adaptUpstream(body);

const runtime = await readFile(resolve(root, "src/runtime.js"), "utf8");
const output = `${metadata(version)}

/*
 * Contains a modified Equicord web bundle from https://github.com/Equicord/Equicord
 * Upstream build: ${sourceUrl}
 */

function embeddedEquicordSource() {
${adaptedBody}
}

${runtime.trim()}
`;
const outputPath = resolve(root, "dist/Equicord-Safari.user.js");
const infoPath = resolve(root, "dist/build-info.json");

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, output);
await writeFile(infoPath, `${JSON.stringify({
    generatedVersion: `${version}.${wrapperVersion}`,
    upstreamVersion: version,
    upstreamUrl: sourceUrl,
    upstreamSha256: sha256(upstream),
    outputSha256: sha256(output)
}, null, 2)}\n`);

console.log(`Built ${outputPath}`);
console.log(`Upstream version: ${version}`);
console.log(`Output bytes: ${output.length}`);
