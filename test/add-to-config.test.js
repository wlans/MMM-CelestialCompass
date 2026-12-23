const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { addEntry, entryFor } = require("../scripts/add-to-config.js");

const TAIL = '\nif (typeof module !== "undefined") { module.exports = config; }\n';
const run = (source) => {
    const module = { exports: null };
    new Function("module", source)(module);
    return module.exports;
};

test("adds one entry whatever the list ends with", () => {
    const lists = {
        "no comma": '[\n\t\t{ module: "clock" }\n\t]',
        "trailing comma": '[\n    { module: "clock" },\n  ]',
        "comment last": '[\n    { module: "clock" } // the ] clock\n    /* { module: "old" }, */\n  ]',
        "brackets in strings": '[{ module: "clock", config: { url: "http://x/]", list: [1, [2]], note: \'it\\\'s ]\' } }]',
        empty: "[]"
    };
    for (const [name, list] of Object.entries(lists)) {
        const source = `/* modules: [ */\nlet config = {\n  port: 8080, // modules: []\n  modules: ${list}\n};${TAIL}`;
        const before = run(source);
        const after = run(addEntry(source, entryFor(39.74, -104.99, 135)));
        assert.equal(after.modules.at(-1).module, "MMM-CelestialCompass", name);
        assert.equal(after.modules.at(-1).config.facingAzimuth, 135, name);
        assert.deepEqual(after.modules.slice(0, -1), before.modules, name);
    }
});

test("edits a config once, keeps a backup, and leaves a broken one alone", () => {
    const mirror = fs.mkdtempSync(path.join(os.tmpdir(), "mirror-"));
    try {
        fs.mkdirSync(path.join(mirror, "config"));
        const file = path.join(mirror, "config/config.js");
        const script = path.join(__dirname, "../scripts/add-to-config.js");
        const add = () => spawnSync(process.execPath, [script, "39.74", "-104.99", "135", mirror], { encoding: "utf8" });
        const original = `let config = { modules: [{ module: "clock" }] };${TAIL}`;

        fs.writeFileSync(file, original);
        assert.equal(add().status, 0);
        const edited = fs.readFileSync(file, "utf8");
        assert.equal(run(edited).modules.length, 2);
        const files = fs.readdirSync(path.join(mirror, "config"));
        assert.equal(files.length, 2);
        assert.equal(fs.readFileSync(path.join(mirror, "config", files.find((name) => name !== "config.js")), "utf8"), original);

        assert.equal(add().status, 0);
        assert.equal(fs.readFileSync(file, "utf8"), edited);

        fs.writeFileSync(file, "let config = {");
        assert.equal(add().status, 1);
        assert.equal(fs.readFileSync(file, "utf8"), "let config = {");
    } finally {
        fs.rmSync(mirror, { recursive: true });
    }
});
