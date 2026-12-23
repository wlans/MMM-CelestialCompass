/* global Module, Log, Astronomy, CelestialCompass */

Module.register("MMM-CelestialCompass", {
    requiresVersion: "2.15.0",

    defaults: {
        latitude: null, // required, in degrees. West and south are negative
        longitude: null, // required
        facingAzimuth: null, // required: true (not magnetic) direction you face when you look at the mirror

        showSun: true,
        showMoon: true,
        showMoonPhase: true, // false draws a full disc
        showBelowHorizon: true,
        showBehindViewer: true,
        showDirection: true, // "SW"
        showAltitude: true, // "24°"

        iconSize: 24,
        edgePadding: 8, // pixels between the arrows and the edge of the screen
        horizonPosition: 0.7, // height of the horizon on the screen, from 0 (top) to 1 (bottom)
        belowHorizonOpacity: 0.35,

        updateInterval: 60 * 1000,
        animationDuration: 2000,

        debug: false,
        simulatedTime: null, // e.g. "2026-12-24T16:00", on the mirror's clock unless it has an offset
        simulatedSpeed: 1 // 60 is a minute per second. Only used with simulatedTime
    },

    getScripts: function () {
        return [
            this.file("node_modules/astronomy-engine/astronomy.browser.min.js"),
            this.file("lib/projection.js"),
            this.file("lib/bodies.js")
        ];
    },

    getStyles: function () {
        return [this.file("MMM-CelestialCompass.css")];
    },

    start: function () {
        this.wrapper = null;
        this.indicators = [];
        this.timer = null;
        this.simulation = null;

        const { latitude, longitude, facingAzimuth } = this.config;
        this.ready = Number.isFinite(latitude) && Math.abs(latitude) <= 90 && Number.isFinite(longitude) && Math.abs(longitude) <= 180 && Number.isFinite(facingAzimuth);
        if (!this.ready) {
            Log.error(`${this.name}: latitude, longitude and facingAzimuth are required, as numbers without quotes.`);
            return;
        }
        if (typeof Astronomy === "undefined") {
            this.ready = false;
            Log.error(`${this.name}: Astronomy Engine is missing. Run "npm install" in modules/${this.name}, then restart.`);
            return;
        }

        if (this.config.simulatedTime) {
            const from = new Date(this.config.simulatedTime).getTime();
            if (Number.isNaN(from)) Log.error(`${this.name}: can't read simulatedTime "${this.config.simulatedTime}", using the real time.`);
            else this.simulation = { from, began: Date.now(), speed: Number(this.config.simulatedSpeed) || 0 };
        }

        // A sped-up sky needs a new position every second to look right
        const fast = this.simulation && Math.abs(this.simulation.speed) > 1;
        this.interval = fast ? 1000 : Math.max(1000, Number(this.config.updateInterval) || 60000);
        this.moveDuration = Math.min(Math.max(0, Number(this.config.animationDuration) || 0), this.interval);

        // The arrow, the icon and the text under it, in pixels. The CSS uses the same numbers
        const icon = this.config.iconSize;
        const text = this.config.showDirection || this.config.showAltitude ? Math.round(icon * 0.42) : 0;
        this.sizes = {
            icon,
            text,
            arrow: Math.round(icon * 0.42),
            inset: this.config.edgePadding + Math.round(icon * 0.42) + icon / 2
        };
        this.room = {
            width: Math.max(icon + 2 * this.sizes.arrow, text * 5.2) + 4,
            height: icon + 2 * Math.max(this.sizes.arrow, text * 1.4) + 4
        };
    },

    now: function () {
        if (!this.simulation) return new Date();
        const { from, began, speed } = this.simulation;
        return new Date(from + (Date.now() - began) * speed);
    },

    // Built once. Updates only change what is already on the page
    getDom: function () {
        if (this.wrapper) return this.wrapper;

        const wrapper = document.createElement("div");
        wrapper.className = "celestial-compass";
        this.wrapper = wrapper;
        if (!this.ready) return wrapper;

        const style = wrapper.style;
        style.setProperty("--cc-icon", `${this.sizes.icon}px`);
        style.setProperty("--cc-arrow", `${this.sizes.arrow}px`);
        style.setProperty("--cc-text", `${this.sizes.text}px`);
        style.setProperty("--cc-move", `${this.moveDuration}ms`);

        this.indicators = CelestialCompass.bodies.enabled(this.config).map((body) => this.createIndicator(body));
        wrapper.append(...this.indicators.map((indicator) => indicator.element));

        if (this.config.debug) {
            this.horizonLine = document.createElement("div");
            this.horizonLine.className = "cc-debug-horizon";
            this.debugText = document.createElement("pre");
            this.debugText.className = "cc-debug";
            wrapper.append(this.horizonLine, this.debugText);
        }

        // Fires once when the wrapper gets its size, then only if the screen changes
        this.resizeObserver = new ResizeObserver(() => this.update());
        this.resizeObserver.observe(wrapper);
        this.startTimer();
        return wrapper;
    },

    createIndicator: function (body) {
        const element = document.createElement("div");
        element.className = `cc-indicator cc-${body.id}`;
        // This markup is all from this module's own files
        element.innerHTML = `
            <svg class="cc-icon" viewBox="-12 -12 24 24">${body.icon.replaceAll("{uid}", `${this.identifier}-${body.id}`)}</svg>
            <div class="cc-pointer"><svg viewBox="-5 -5 10 10">
                <path class="cc-ahead" d="M0-4.8L3.4 4L0 2.2L-3.4 4Z"/>
                <path class="cc-behind" d="M-3 4V-.6A2.6 2.6 0 0 1 2.2-.6V3.2M-.1 1.2L2.2 3.8L4.5 1.2"/>
            </svg></div>
            <div class="cc-label"></div>`;
        return {
            body,
            element,
            icon: element.querySelector(".cc-icon"),
            pointer: element.querySelector(".cc-pointer"),
            label: element.querySelector(".cc-label"),
            bearing: 0,
            position: null // where it is now, or null while hidden
        };
    },

    startTimer: function () {
        if (this.timer || !this.ready) return;
        this.timer = setInterval(() => this.update(), this.interval);
    },

    suspend: function () {
        clearInterval(this.timer);
        this.timer = null;
    },

    resume: function () {
        if (!this.wrapper) return; // getDom starts it
        this.startTimer();
        this.update();
    },

    update: function () {
        const width = this.wrapper.clientWidth;
        const height = this.wrapper.clientHeight;
        if (!width || !height) return; // MagicMirror has the module hidden

        const { project, createTrack, separate } = CelestialCompass.projection;
        const { config } = this;
        const track = createTrack(width, height, this.sizes.inset, config.horizonPosition);
        const date = this.now();

        const shown = [];
        for (const indicator of this.indicators) {
            const sky = this.observe(indicator.body, date);
            if (!sky) {
                this.hideIndicator(indicator);
                continue;
            }
            const point = project(sky.azimuth, sky.altitude, config.facingAzimuth, track);
            const below = sky.altitude + (indicator.body.angularRadius || 0) < 0;
            if ((below && !config.showBelowHorizon) || (point.behind && !config.showBehindViewer)) {
                this.hideIndicator(indicator);
            } else {
                shown.push({ indicator, sky, point, below });
            }
        }

        const spaced = separate(shown.map((item) => item.point), track, this.room);
        shown.forEach((item, i) => {
            item.position = spaced[i];
            this.drawIndicator(item, width, height);
        });

        if (config.debug) this.drawDebug(date, shown, track);
    },

    observe: function (body, date) {
        try {
            return body.observe(date, this.config);
        } catch (error) {
            Log.error(`${this.name}: could not work out where ${body.id} is:`, error);
            return null;
        }
    },

    hideIndicator: function (indicator) {
        indicator.element.style.opacity = 0;
        indicator.position = null;
    },

    drawIndicator: function ({ indicator, sky, point, position, below }, width, height) {
        const { body, element, icon, pointer, label } = indicator;
        const { config } = this;

        // Slide along the edge, but never fly across the middle of the mirror: the first
        // time, and after a long pause, it fades in at the new place instead
        const last = indicator.position;
        const jump = !last || Math.hypot(position.x - last.x, position.y - last.y) > Math.min(width, height) * 0.3;
        element.classList.toggle("cc-jump", jump);
        indicator.bearing = CelestialCompass.projection.unwrap(indicator.bearing, point.bearing);
        element.style.transform = `translate(${position.x.toFixed(1)}px, ${position.y.toFixed(1)}px)`;
        pointer.style.transform = `rotate(${indicator.bearing.toFixed(1)}deg)`;
        element.style.opacity = below ? config.belowHorizonOpacity : 1;
        if (jump) {
            element.getBoundingClientRect(); // apply the move before transitions come back on
            element.classList.remove("cc-jump");
            element.animate([{ opacity: 0 }, {}], { duration: this.moveDuration, easing: "ease-out" });
        }
        indicator.position = { x: position.x, y: position.y };

        element.classList.toggle("cc-is-behind", point.behind);
        element.dataset.edge = position.edge;
        // Keep the text clear of an arrow that points down
        element.classList.toggle("cc-label-above", point.bearing > 125 && point.bearing < 235);

        label.textContent = this.labelFor(sky);
        if (body.draw) body.draw(icon, sky, config);
    },

    labelFor: function ({ azimuth, altitude }) {
        const parts = [];
        if (this.config.showDirection) parts.push(CelestialCompass.projection.compassPoint(azimuth));
        if (this.config.showAltitude) {
            const degrees = Math.round(altitude);
            parts.push(`${degrees < 0 ? "\u2212" : ""}${Math.abs(degrees)}°`);
        }
        return parts.join(" · ");
    },

    drawDebug: function (date, shown, track) {
        this.horizonLine.style.transform = `translateY(${track.pivotY}px)`;
        const number = (value) => value.toFixed(1).padStart(7);
        const lines = [
            `${date.toLocaleString()}${this.simulation ? `  (simulated, ${this.simulation.speed}x)` : ""}`,
            `facing ${this.config.facingAzimuth}°`,
            "",
            "           az     rel     alt       x       y  edge"
        ];
        for (const { indicator, sky, point, position, below } of shown) {
            const flags = [position.edge, point.behind && "behind", below && "below", position !== point && "moved apart"].filter(Boolean);
            lines.push(
                indicator.body.id.padEnd(6) +
                    [sky.azimuth, point.relativeAzimuth, sky.altitude, position.x, position.y].map((value) => ` ${number(value)}`).join("") +
                    `  ${flags.join(", ")}`
            );
        }
        this.debugText.textContent = lines.join("\n");
    }
});
