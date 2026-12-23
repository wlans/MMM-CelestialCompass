const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("a plain clone has every script and style, and they work in a page", () => {
    let definition;
    const page = { Module: { register: (_, module) => (definition = module) } };
    page.window = page;
    vm.createContext(page);
    vm.runInContext(read("MMM-CelestialCompass.js"), page);

    const self = { file: (name) => name };
    for (const file of definition.getStyles.call(self)) assert.ok(read(file));
    for (const file of definition.getScripts.call(self)) {
        assert.ok(!file.startsWith("node_modules/"), file);
        vm.runInContext(read(file), page);
    }
    const seen = vm.runInContext(
        `CelestialCompass.bodies.enabled({ showSun: true, showMoon: true })
            .map((body) => body.observe(new Date("2026-12-22T19:00:00Z"), { latitude: 39.74, longitude: -104.99 }).altitude)`,
        page
    );
    assert.equal(seen.length, 2);
    assert.ok(seen.every(Number.isFinite));
});
