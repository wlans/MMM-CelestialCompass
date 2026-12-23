const test = require("node:test");
const assert = require("node:assert/strict");
const p = require("../lib/projection.js");

const FACING = 135;
const track = p.createTrack(1080, 1920, 30, 0.7);
const at = (azimuth, altitude, facing = FACING) => p.project(azimuth, altitude, facing, track);
const near = (actual, expected, tolerance = 1e-6) => assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not close to ${expected}`);

test("relative azimuth wraps across north", () => {
    assert.equal(p.relativeAzimuth(10, 350), 20);
    assert.equal(p.relativeAzimuth(350, 10), -20);
    assert.equal(p.relativeAzimuth(0, 360), 0);
    assert.equal(p.relativeAzimuth(315, FACING), 180);
    assert.equal(p.relativeAzimuth(314, FACING), 179);
    assert.equal(p.relativeAzimuth(316, FACING), -179);
    assert.equal(p.normalize360(-1e-15), 0);
});

test("compass points", () => {
    const names = [0, 45, 90, 135, 180, 225, 270, 315, 360].map(p.compassPoint);
    assert.deepEqual(names, ["N", "NE", "E", "SE", "S", "SW", "W", "NW", "N"]);
    assert.equal(p.compassPoint(337.4), "NW");
    assert.equal(p.compassPoint(337.6), "N");
});

test("cardinal directions land on the right side when facing southeast", () => {
    assert.equal(at(90, 0).edge, "left"); // east
    assert.equal(at(180, 0).edge, "right"); // south
    assert.equal(at(270, 0).edge, "right"); // west
    assert.equal(at(0, 0).edge, "left"); // north
    assert.deepEqual([90, 180, 270, 0].map((azimuth) => at(azimuth, 0).behind), [false, false, true, true]);
});

test("the viewer's frame has the right axes for any facing", () => {
    for (const facing of [0, 90, 135, 270, 359]) {
        const ahead = p.toViewerFrame(facing, 0, facing);
        near(ahead.forward, 1);
        near(ahead.right, 0);
        near(p.toViewerFrame(facing + 90, 0, facing).right, 1);
        near(p.toViewerFrame(facing - 90, 0, facing).right, -1);
        near(p.toViewerFrame(facing + 180, 0, facing).forward, -1);
        const any = p.toViewerFrame(facing + 33, 47, facing);
        near(Math.hypot(any.right, any.up, any.forward), 1);
    }
});

test("the horizon to the side is at the pivot height", () => {
    near(at(FACING + 90, 0).y, 1920 * 0.7);
    near(at(FACING + 90, 0).x, 1050);
    near(at(FACING - 90, 0).x, 30);
    near(at(FACING + 90, 0).bearing, 90);
});

test("zenith is top center and nadir is bottom center, whatever the azimuth", () => {
    for (const azimuth of [0, 90, 135, 300]) {
        const zenith = at(azimuth, 90);
        assert.equal(zenith.edge, "top");
        near(zenith.x, 540);
        const nadir = at(azimuth, -90);
        assert.equal(nadir.edge, "bottom");
        near(nadir.x, 540);
    }
});

test("higher in the sky is never lower on the screen", () => {
    for (let azimuth = 0; azimuth < 360; azimuth += 7) {
        let previous = Infinity;
        for (let altitude = -90; altitude <= 90; altitude += 1) {
            const { y } = at(azimuth, altitude);
            assert.ok(y <= previous + 1e-6, `azimuth ${azimuth}, altitude ${altitude}`);
            previous = y;
        }
    }
});

test("below the horizon is always below the horizon line", () => {
    for (let azimuth = 0; azimuth < 360; azimuth += 5) {
        assert.ok(at(azimuth, -5).y > track.pivotY);
        assert.ok(at(azimuth, 5).y < track.pivotY);
    }
});

test("objects behind the viewer keep their side and are flagged", () => {
    const right = at(FACING + 150, 20);
    const left = at(FACING - 150, 20);
    assert.ok(right.behind && left.behind);
    assert.equal(right.edge, "right");
    assert.equal(left.edge, "left");
    // Same spot as the mirror image in front, told apart only by the flag
    const front = at(FACING + 30, 20);
    near(right.x, front.x);
    near(right.y, front.y);
    assert.equal(front.behind, false);
});

test("nothing jumps while crossing north, straight ahead, or front to back", () => {
    for (const facing of [135, 0, 355]) {
        let previous = at(0, 30, facing);
        for (let azimuth = 0.1; azimuth <= 360.05; azimuth += 0.1) {
            const next = at(azimuth, 30, facing);
            assert.ok(Math.hypot(next.x - previous.x, next.y - previous.y) < 10, `azimuth ${azimuth}`);
            previous = next;
        }
    }
});

test("dead ahead on the horizon has a defined position", () => {
    for (const azimuth of [FACING, FACING + 180]) {
        const point = at(azimuth, 0);
        assert.equal(point.edge, "top");
        near(point.x, 540);
    }
});

test("every direction lands on the track", () => {
    for (let azimuth = 0; azimuth < 360; azimuth += 9) {
        for (let altitude = -90; altitude <= 90; altitude += 9) {
            const point = at(azimuth, altitude);
            const edgeValue = { left: point.x - 30, right: point.x - 1050, top: point.y - 30, bottom: point.y - 1890 }[point.edge];
            near(edgeValue, 0);
            const back = p.fromDistance(p.toDistance(point, track), track);
            near(back.x, point.x);
            near(back.y, point.y);
        }
    }
});

test("rotation takes the short way round", () => {
    assert.equal(p.unwrap(359, 1), 361);
    assert.equal(p.unwrap(1, 359), -1);
    assert.equal(p.unwrap(725, 10), 730);
});

test("indicators never overlap and keep their order", () => {
    const size = { width: 56, height: 56 };
    const overlap = (a, b) => Math.abs(a.x - b.x) < size.width - 0.1 && Math.abs(a.y - b.y) < size.height - 0.1;
    const length = p.trackLength(track);
    // All the way round, so every corner and the start of the loop are covered
    for (let distance = 0; distance < length; distance += 11) {
        for (const offset of [0, 3, 40]) {
            const points = [p.fromDistance(distance, track), p.fromDistance(distance + offset, track)];
            const [a, b] = p.separate(points, track, size);
            assert.ok(!overlap(a, b), `distance ${distance}, offset ${offset}`);
        }
    }
    const many = [0, 5, 10, 15, 20, 25].map((d) => p.fromDistance(d, track));
    const spread = p.separate(many, track, size);
    for (let i = 0; i < spread.length; i++) for (let j = 0; j < i; j++) assert.ok(!overlap(spread[i], spread[j]), `${i} and ${j}`);
});

test("indicators with enough room are left alone", () => {
    const points = [at(90, 10), at(200, 10)];
    assert.deepEqual(p.separate(points, track, { width: 56, height: 56 }), points);
});
