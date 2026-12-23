#!/usr/bin/env node
/*
 * Adds this module to a MagicMirror config.js, leaving everything else as it is.
 *
 *   node scripts/add-to-config.js <latitude> <longitude> <facingAzimuth> [path to MagicMirror]
 *
 * The new config is loaded and compared with the old one before it is put in place,
 * and the old file is kept next to it as config.js.before-celestialcompass-<time>.
 */
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { isDeepStrictEqual } = require("node:util");

const NAME = "MMM-CelestialCompass";

const entryFor = (latitude, longitude, facingAzimuth) => `{
    module: "${NAME}",
    position: "fullscreen_above",
    config: {
        latitude: ${latitude},
        longitude: ${longitude},
        facingAzimuth: ${facingAzimuth},
        showSun: true,
        showMoon: true,
        showMoonPhase: true,
        showBelowHorizon: true,
        showBehindViewer: true,
        showDirection: true,
        showAltitude: true,
        iconSize: 24,
        edgePadding: 8,
        belowHorizonOpacity: 0.35,
        updateInterval: 60000,
        animationDuration: 2000,
        debug: false
    }
}`;

/** Position of everything in the source that is code, not a comment or inside a string. */
function* code(source) {
    const token = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[A-Za-z_$][\w$]*|\S/g;
    for (const match of source.matchAll(token)) {
        if (!/^\/[/*]/.test(match[0])) yield { text: match[0], start: match.index, end: match.index + match[0].length };
    }
}

/** The source with the entry added at the end of the modules list. */
function addEntry(source, entry) {
    const tokens = [...code(source)];
    const open = tokens.findIndex(
        ({ text }, i) => text === "[" && tokens[i - 1]?.text === ":" && /^["']?modules["']?$/.test(tokens[i - 2]?.text ?? "")
    );
    if (open < 0) throw new Error("could not find the modules list");
    let depth = 0;
    const close = tokens.findIndex(({ text }, i) => {
        if (i < open) return false;
        if (/^[[{(]$/.test(text)) depth++;
        if (/^[\]})]$/.test(text)) depth--;
        return depth === 0;
    });
    if (close < 0) throw new Error("could not find the end of the modules list");

    const last = tokens[close - 1];
    const lineOf = (position) => source.slice(source.lastIndexOf("\n", position - 1) + 1, position);
    const before = lineOf(last.start).match(/^\s*/)[0];
    const indent = close - 1 === open ? `${before}    ` : before;
    const tab = indent.includes("\t");
    const text = entry
        .split("\n")
        .map((line) => indent + (tab ? line.replace(/ {4}/g, "\t") : line))
        .join("\n");

    const comma = last.text === "," || last.text === "[" ? "" : ",";
    const end = tokens[close].start;
    const kept = source.slice(last.end, end).trimEnd(); // comments after the last module
    const closeIndent = lineOf(end).match(/^\s*/)[0];
    return `${source.slice(0, last.end)}${comma}${kept}\n${text}\n${closeIndent}${source.slice(end)}`;
}

/** Loads a config the way MagicMirror does, in a separate process. */
function load(file) {
    const script = "process.stdout.write('\\u0000' + JSON.stringify(require(process.argv[1])))";
    const output = execFileSync(process.execPath, ["-e", script, file], { encoding: "utf8", stdio: "pipe", cwd: path.dirname(path.dirname(file)) });
    return JSON.parse(output.slice(output.indexOf("\u0000") + 1));
}

function main() {
    const place = process.argv.slice(2, 5).map(Number);
    if (place.length < 3 || !place.every(Number.isFinite)) {
        throw new Error("usage: node scripts/add-to-config.js <latitude> <longitude> <facingAzimuth> [path to MagicMirror]");
    }
    const mirror = path.resolve(process.argv[5] || path.join(__dirname, "../../.."));
    const file = path.join(mirror, "config/config.js");
    if (!fs.existsSync(file)) throw new Error(`there is no ${file}`);
    if (fs.existsSync(path.join(mirror, "config/config.js.template"))) {
        throw new Error("this mirror builds config.js from config.js.template. Add the entry from the README to the template by hand");
    }

    const before = load(file);
    if (before.modules.some(({ module }) => module === NAME)) {
        console.log(`${NAME} is already in config.js. Nothing changed.`);
        return;
    }

    const source = fs.readFileSync(file, "utf8");
    const { mode } = fs.statSync(file);
    const trial = path.join(mirror, `config/.celestialcompass-trial-${process.pid}.js`);
    let after;
    try {
        fs.writeFileSync(trial, addEntry(source, entryFor(...place)), { mode });
        after = load(trial);
        const others = after.modules.filter(({ module }) => module !== NAME);
        if (after.modules.length !== before.modules.length + 1 || !isDeepStrictEqual({ ...after, modules: others }, before)) {
            throw new Error("the edited config did not match the original. Add the entry from the README by hand");
        }

        const backup = `${file}.before-celestialcompass-${new Date().toISOString().replace(/\D/g, "").slice(0, 14)}`;
        fs.copyFileSync(file, backup, fs.constants.COPYFILE_EXCL);
        // Written in place, so a config.js that is a link stays one
        fs.writeFileSync(file, fs.readFileSync(trial));
        console.log(`Added ${NAME} to ${file}\nThe old config is in ${backup}`);
    } finally {
        fs.rmSync(trial, { force: true });
    }
}

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(`config.js was not changed: ${error.message}`);
        process.exitCode = 1;
    }
}

module.exports = { addEntry, entryFor };
