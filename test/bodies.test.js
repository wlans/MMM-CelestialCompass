const test = require("node:test");
const assert = require("node:assert/strict");
const Astronomy = require("../vendor/astronomy.browser.min.js");
const bodies = require("../lib/bodies.js");

const home = { latitude: 39.74, longitude: -104.99 };
const [sun, moon] = bodies.enabled({ showSun: true, showMoon: true });
const near = (actual, expected, tolerance) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not close to ${expected}`);
const event = (name, direction, from) =>
    Astronomy.SearchRiseSet(name, new Astronomy.Observer(home.latitude, home.longitude, 0), direction, new Date(from), 2).date;

test("only bodies turned on in the config are used", () => {
    assert.deepEqual(bodies.enabled({ showSun: false, showMoon: true }).map((body) => body.id), ["moon"]);
});

test("sun at the solstices", () => {
    // 90 - latitude -/+ 23.44, due south at solar noon
    const observer = new Astronomy.Observer(home.latitude, home.longitude, 0);
    for (const [day, altitude] of [["2026-12-21T12:00:00Z", 26.9], ["2026-06-21T12:00:00Z", 73.7]]) {
        const noon = Astronomy.SearchHourAngle("Sun", observer, 0, new Date(day)).time.date;
        const seen = sun.observe(noon, home);
        near(seen.azimuth, 180, 0.1);
        near(seen.altitude, altitude, 0.15);
    }
});

test("sunrise and sunset: upper edge on the horizon, on the correct side", () => {
    const rise = sun.observe(event("Sun", 1, "2026-12-22T05:00:00Z"), home);
    const set = sun.observe(event("Sun", -1, "2026-12-22T05:00:00Z"), home);
    near(rise.altitude + sun.angularRadius, 0, 0.1);
    near(set.altitude + sun.angularRadius, 0, 0.1);
    near(rise.azimuth, 121, 1.5); // southeast in winter
    near(set.azimuth, 239, 1.5); // southwest in winter
});

test("moonrise and moonset", () => {
    for (const direction of [1, -1]) {
        const seen = moon.observe(event("Moon", direction, "2026-12-22T05:00:00Z"), home);
        near(seen.altitude + moon.angularRadius, 0, 0.1);
        assert.equal(seen.azimuth < 180, direction === 1);
    }
});

test("moon phase and illumination at each quarter", () => {
    let quarter = Astronomy.SearchMoonQuarter(new Date("2026-12-01T00:00:00Z"));
    for (let i = 0; i < 4; i++) {
        const seen = moon.observe(quarter.time.date, home);
        near(((seen.phase - quarter.quarter * 90 + 540) % 360) - 180, 0, 0.01);
        near(seen.illumination, [0, 0.5, 1, 0.5][quarter.quarter], 0.01);
        quarter = Astronomy.NextMoonQuarter(quarter);
    }
});

test("the bright side of the moon faces the sun", () => {
    // Waxing in the evening: the sun has set to the right, and lower
    const evening = bodies.brightLimbAngle({ azimuth: 180, altitude: 45 }, { azimuth: 250, altitude: -5 });
    assert.ok(evening > 0 && evening < 90, `${evening}`);
    // Waning in the morning: the sun is about to rise to the left
    const morning = bodies.brightLimbAngle({ azimuth: 180, altitude: 45 }, { azimuth: 110, altitude: -5 });
    assert.ok(morning > 90 && morning < 180, `${morning}`);
    // Across north
    near(bodies.brightLimbAngle({ azimuth: 355, altitude: 0 }, { azimuth: 5, altitude: 0 }), 0, 1e-6);
    // Sun straight below
    near(bodies.brightLimbAngle({ azimuth: 90, altitude: 20 }, { azimuth: 90, altitude: -20 }), 90, 1e-6);
});

test("the lit shape has the right area for every phase", () => {
    // Area of a half disc plus or minus half an ellipse, read back from the path
    for (const lit of [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]) {
        const [, terminator, sweep] = bodies.litPath(lit, 10).match(/A([\d.]+) 10 0 0 ([01]) 0 -10Z$/);
        const area = (Math.PI * 100) / 2 + (sweep === "1" ? 1 : -1) * ((Math.PI * 10 * Number(terminator)) / 2);
        near(area / (Math.PI * 100), lit, 1e-3);
    }
});

test("another body can be added", () => {
    bodies.register({ id: "venus", option: "showVenus", icon: "<circle r='4'/>", observe: bodies.observeByName("Venus") });
    const [venus] = bodies.enabled({ showVenus: true });
    const seen = venus.observe(new Date("2026-12-22T12:00:00Z"), home);
    assert.ok(seen.azimuth >= 0 && seen.azimuth < 360 && Math.abs(seen.altitude) <= 90);
    assert.throws(() => bodies.register({ id: "broken" }));
});
