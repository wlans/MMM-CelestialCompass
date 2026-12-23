/*
 * The things the module can point at. Each body is one object:
 *
 *   id            unique name, also used as a CSS class
 *   option        config option that turns it on, e.g. "showSun"
 *   angularRadius degrees; it counts as risen once its upper edge clears the horizon
 *   observe       (date, observer) => { azimuth, altitude, ... } in degrees, or null
 *                 while there is nothing to show. Extra fields go to `draw`.
 *   icon          SVG markup for a 24 x 24 box centered on 0,0. {uid} is replaced
 *                 by text that is unique on the page, for gradient ids.
 *   draw          optional (svg, observation, config), called on every update
 *
 * Add one with CelestialCompass.bodies.register({...}). See the README.
 */
(function (root, factory) {
    const node = typeof module === "object" && module.exports;
    const api = factory(() => (node ? require("../vendor/astronomy.browser.min.js") : root.Astronomy));
    if (node) module.exports = api;
    root.CelestialCompass = Object.assign(root.CelestialCompass || {}, { bodies: api });
})(typeof globalThis !== "undefined" ? globalThis : this, function (getAstronomy) {
    "use strict";

    const RAD = Math.PI / 180;
    const registry = new Map();

    function register(body) {
        if (!body || !body.id || !body.option || !body.icon || typeof body.observe !== "function") {
            throw new Error("A body needs an id, option, icon and observe function");
        }
        registry.set(body.id, body);
    }

    /** Bodies turned on in the config, in the order they were registered. */
    function enabled(config) {
        return [...registry.values()].filter((body) => config[body.option] === true);
    }

    /**
     * Apparent direction of anything Astronomy Engine knows by name, as seen from the
     * observer's spot on the ground and including refraction by the atmosphere.
     */
    function locate(name, date, { latitude, longitude, elevation = 0 }) {
        const Astronomy = getAstronomy();
        const observer = new Astronomy.Observer(latitude, longitude, elevation);
        const equator = Astronomy.Equator(name, date, observer, true, true);
        const { azimuth, altitude } = Astronomy.Horizon(date, observer, equator.ra, equator.dec, "normal");
        return { azimuth, altitude };
    }

    /** observe function for a planet, or anything else Astronomy Engine knows by name. */
    function observeByName(name) {
        return (date, observer) => locate(name, date, observer);
    }

    /**
     * Which way the bright side of the Moon points for someone looking straight at it:
     * degrees clockwise from their right, along the line from the Moon to the Sun.
     */
    function brightLimbAngle(moon, sun) {
        const turn = (sun.azimuth - moon.azimuth) * RAD;
        const moonAlt = moon.altitude * RAD;
        const sunAlt = sun.altitude * RAD;
        const right = Math.cos(sunAlt) * Math.sin(turn);
        const up = Math.sin(sunAlt) * Math.cos(moonAlt) - Math.cos(sunAlt) * Math.sin(moonAlt) * Math.cos(turn);
        return Math.atan2(-up, right) / RAD;
    }

    function observeMoon(date, observer) {
        const Astronomy = getAstronomy();
        const moon = locate("Moon", date, observer);
        return {
            ...moon,
            phase: Astronomy.MoonPhase(date), // 0 new, 90 first quarter, 180 full, 270 last quarter
            illumination: Astronomy.Illumination("Moon", date).phase_fraction,
            limbAngle: brightLimbAngle(moon, locate("Sun", date, observer))
        };
    }

    /** Outline of the lit part of a disc centered on 0,0, with the bright side to the right. */
    function litPath(illumination, radius) {
        const lit = Math.min(1, Math.max(0, illumination));
        const terminator = (Math.abs(1 - 2 * lit) * radius).toFixed(3);
        const sweep = lit > 0.5 ? 1 : 0;
        return `M0 ${-radius}A${radius} ${radius} 0 0 1 0 ${radius}A${terminator} ${radius} 0 0 ${sweep} 0 ${-radius}Z`;
    }

    const MOON_RADIUS = 9.5;

    const rays = Array.from({ length: 8 }, (_, i) => `<path d="M0-8.6V-11" transform="rotate(${i * 45})"/>`).join("");

    register({
        id: "sun",
        option: "showSun",
        angularRadius: 0.267,
        observe: observeByName("Sun"),
        icon: `<defs><radialGradient id="{uid}-glow">
                <stop offset=".3" stop-color="#ffb52e" stop-opacity=".55"/>
                <stop offset="1" stop-color="#ffb52e" stop-opacity="0"/>
            </radialGradient></defs>
            <circle r="17" fill="url(#{uid}-glow)"/>
            <circle r="5.8" fill="#ffc94d"/>
            <g stroke="#ffc94d" stroke-width="1.6" stroke-linecap="round">${rays}</g>`
    });

    register({
        id: "moon",
        option: "showMoon",
        angularRadius: 0.259,
        observe: observeMoon,
        icon: `<circle r="${MOON_RADIUS}" fill="#dce8ff" opacity=".2"/><path class="lit" fill="#e6eeff"/>`,
        draw(svg, { illumination, limbAngle }, config) {
            const lit = svg.querySelector(".lit");
            lit.setAttribute("d", litPath(config.showMoonPhase ? illumination : 1, MOON_RADIUS));
            lit.setAttribute("transform", `rotate(${limbAngle.toFixed(1)})`);
        }
    });

    return { register, enabled, observeByName, brightLimbAngle, litPath };
});
