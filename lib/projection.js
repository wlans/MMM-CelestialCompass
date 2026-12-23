/*
 * Turns a direction in the sky into a point on the edge of the screen.
 * Pure functions, shared by the browser and the tests.
 *
 * 1. (azimuth, altitude) becomes a unit vector in the viewer's own frame:
 *      right    toward the viewer's right hand
 *      up       toward the zenith
 *      forward  the way the viewer faces, into the mirror
 *
 * 2. The vector is flattened onto the plane of the mirror by dropping `forward`.
 *    (right, up) is then the direction to look or turn, as seen on the glass.
 *
 * 3. A ray leaves the pivot (middle of the screen, at horizon height) in that
 *    direction. The indicator sits where the ray meets the edge.
 *
 * Objects behind the viewer have forward < 0. They keep the same (right, up), so
 * they stay on the side the viewer would turn to, and are flagged `behind`. An
 * object crossing from front to back therefore never jumps.
 *
 * No map that keeps left, right, up and down in their places can be continuous over
 * the whole sky. This one has two exceptions: the horizon point dead ahead and the one directly behind, where
 * right = up = 0. Those exact points go to the top center.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    root.CelestialCompass = Object.assign(root.CelestialCompass || {}, { projection: api });
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const RAD = Math.PI / 180;
    const EPSILON = 1e-9;
    const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

    /** Any angle to [0, 360). */
    function normalize360(degrees) {
        const wrapped = ((degrees % 360) + 360) % 360;
        return wrapped === 360 ? 0 : wrapped; // tiny negatives round up to 360
    }

    /** Any angle to (-180, 180]. */
    function normalize180(degrees) {
        const wrapped = normalize360(degrees);
        return wrapped > 180 ? wrapped - 360 : wrapped;
    }

    /** Degrees to turn from the viewing direction: negative is left, positive is right. */
    function relativeAzimuth(azimuth, facing) {
        return normalize180(azimuth - facing);
    }

    /** Nearest of the eight compass points. */
    function compassPoint(azimuth) {
        return POINTS[Math.round(normalize360(azimuth) / 45) % 8];
    }

    /** The angle equal to `next` that is closest to `previous`, so a rotation takes the short way round. */
    function unwrap(previous, next) {
        return previous + normalize180(next - previous);
    }

    /** Unit vector in the viewer's frame. */
    function toViewerFrame(azimuth, altitude, facing) {
        const relative = relativeAzimuth(azimuth, facing) * RAD;
        const alt = altitude * RAD;
        return {
            right: Math.cos(alt) * Math.sin(relative),
            up: Math.sin(alt),
            forward: Math.cos(alt) * Math.cos(relative)
        };
    }

    /**
     * The loop that indicator centers travel on: the screen, inset on all sides.
     * horizonPosition is the height of the horizon, from 0 (top) to 1 (bottom).
     */
    function createTrack(width, height, inset, horizonPosition) {
        const safeInset = Math.max(0, Math.min(inset, width / 2 - 1, height / 2 - 1));
        const top = safeInset;
        const bottom = height - safeInset;
        return {
            left: safeInset,
            right: width - safeInset,
            top,
            bottom,
            pivotX: width / 2,
            pivotY: Math.min(bottom - 1, Math.max(top + 1, height * horizonPosition))
        };
    }

    function project(azimuth, altitude, facing, track) {
        const { right, up, forward } = toViewerFrame(azimuth, altitude, facing);
        let dx = right;
        let dy = -up; // screen y grows downward
        if (Math.hypot(dx, dy) < EPSILON) {
            dx = 0;
            dy = -1;
        }

        // How far the ray can go before each edge, then take the nearest
        const toSide = Math.abs(dx) < EPSILON ? Infinity : (dx > 0 ? track.right - track.pivotX : track.left - track.pivotX) / dx;
        const toEnd = Math.abs(dy) < EPSILON ? Infinity : (dy > 0 ? track.bottom - track.pivotY : track.top - track.pivotY) / dy;
        let edge;
        if (toSide <= toEnd) edge = dx > 0 ? "right" : "left";
        else edge = dy > 0 ? "bottom" : "top";
        const reach = Math.min(toSide, toEnd);

        return {
            relativeAzimuth: relativeAzimuth(azimuth, facing),
            behind: forward < -EPSILON,
            bearing: normalize360(Math.atan2(dx, -dy) / RAD), // clockwise from straight up on the screen
            edge,
            x: track.pivotX + dx * reach,
            y: track.pivotY + dy * reach
        };
    }

    function trackLength(track) {
        return 2 * (track.right - track.left + track.bottom - track.top);
    }

    /** Distance along the track, clockwise from the top left corner. */
    function toDistance({ edge, x, y }, track) {
        const width = track.right - track.left;
        const height = track.bottom - track.top;
        switch (edge) {
            case "top":
                return x - track.left;
            case "right":
                return width + (y - track.top);
            case "bottom":
                return width + height + (track.right - x);
            default:
                return 2 * width + height + (track.bottom - y);
        }
    }

    function fromDistance(distance, track) {
        const width = track.right - track.left;
        const height = track.bottom - track.top;
        const length = 2 * (width + height);
        let rest = ((distance % length) + length) % length;
        if (rest < width) return { edge: "top", x: track.left + rest, y: track.top };
        rest -= width;
        if (rest < height) return { edge: "right", x: track.right, y: track.top + rest };
        rest -= height;
        if (rest < width) return { edge: "bottom", x: track.right - rest, y: track.bottom };
        rest -= width;
        return { edge: "left", x: track.left, y: track.bottom - rest };
    }

    /**
     * Slides indicators apart along the track until none overlap, moving neighbors
     * by equal amounts and keeping their order. `size` is the room one indicator needs.
     * Returns new points in the order given; ones with enough room are unchanged.
     */
    function separate(points, track, size) {
        if (points.length < 2) return points.slice();
        const length = trackLength(track);
        const items = points
            .map((point, index) => ({ index, point, distance: toDistance(point, track), moved: false }))
            .sort((a, b) => a.distance - b.distance || a.index - b.index);

        // Around a corner both dimensions may be needed
        const needed = (a, b) => {
            const from = fromDistance(a.distance, track).edge;
            if (from !== fromDistance(b.distance, track).edge) return size.width + size.height;
            return from === "top" || from === "bottom" ? size.width : size.height;
        };

        for (let pass = 0; pass < 50; pass++) {
            let settled = true;
            for (let i = 0; i < items.length; i++) {
                const a = items[i];
                const b = items[(i + 1) % items.length];
                const wrap = i === items.length - 1 ? length : 0;
                // With two items on the loop, this measures both ways round
                const gap = b.distance + wrap - a.distance;
                const short = Math.min(needed(a, b), length / items.length) - gap;
                if (short > 0.01) {
                    a.distance -= short / 2;
                    b.distance += short / 2;
                    a.moved = b.moved = true;
                    settled = false;
                }
            }
            if (settled) break;
        }

        const result = points.slice();
        for (const item of items) {
            if (item.moved) result[item.index] = { ...item.point, ...fromDistance(item.distance, track) };
        }
        return result;
    }

    return {
        normalize360,
        normalize180,
        relativeAzimuth,
        compassPoint,
        unwrap,
        toViewerFrame,
        createTrack,
        project,
        trackLength,
        toDistance,
        fromDistance,
        separate
    };
});
