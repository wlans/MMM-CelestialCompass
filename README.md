# MMM-CelestialCompass

A [MagicMirror²](https://magicmirror.builders) module that points to where the Sun and Moon really are, with two small icons at the edge of the mirror. It treats the mirror as a window: if the Moon is on the left edge, turn left to find it.

- The Moon shows its current phase, tilted the way it looks in the sky.
- Below the horizon, an icon is dimmed and sits low on the screen.
- Behind you, an icon is smaller and its arrow becomes a turn-around arrow.
- Everything is calculated on the mirror with [Astronomy Engine](https://github.com/cosinekitty/astronomy). There is no API key and no network use.

## Installation

On the mirror:

```bash
cd ~/MagicMirror/modules
git clone https://github.com/wlans/MMM-CelestialCompass.git
cd MMM-CelestialCompass
node scripts/add-to-config.js 39.74 -104.99 135
```

There is no `npm install` step: Astronomy Engine comes with the module. The numbers are your latitude, longitude and the direction you face when you look at the mirror. `add-to-config.js` adds the entry below to `config/config.js`. It keeps a backup next to the file, and changes nothing if the edited config doesn't match the original plus this one entry.

Or do it all from another computer that has this folder. This copies the module over SSH and adds the entry:

```bash
scripts/deploy.sh pi@mirror.local 39.74 -104.99 135
```

Add the path as a last argument if MagicMirror is not in `~/MagicMirror`. Restart MagicMirror afterwards.

## Configuration

```js
{
    module: "MMM-CelestialCompass",
    position: "fullscreen_above",
    config: {
        latitude: 39.74,
        longitude: -104.99,
        facingAzimuth: 135
    }
}
```

| Option | Default | |
| --- | --- | --- |
| `latitude`, `longitude` | required | Where the mirror is, in degrees. West and south are negative. |
| `facingAzimuth` | required | The true direction you face when you look at the mirror. See [Calibration](#calibration). |
| `showSun`, `showMoon` | `true` | |
| `showMoonPhase` | `true` | `false` draws the Moon as a full disc. |
| `showBelowHorizon` | `true` | `false` hides objects that have set. |
| `showBehindViewer` | `true` | `false` hides objects behind you. |
| `showDirection` | `true` | Compass direction, like `SW`. |
| `showAltitude` | `true` | Height above the horizon, like `24°`. |
| `iconSize` | `24` | Pixels. Arrows and text scale with it. |
| `edgePadding` | `8` | Pixels between the arrows and the edge of the screen. |
| `horizonPosition` | `0.7` | Height of the horizon on the screen, from `0` (top) to `1` (bottom). |
| `belowHorizonOpacity` | `0.35` | |
| `updateInterval` | `60000` | Milliseconds. |
| `animationDuration` | `2000` | Milliseconds. |
| `debug` | `false` | Shows the numbers behind each position, and a line at the horizon. |
| `simulatedTime` | `null` | Pretend it is this time, like `"2026-12-24T16:00"`. Uses the mirror's time zone unless it ends in an offset like `-07:00`. |
| `simulatedSpeed` | `1` | How fast simulated time runs. `60` is a minute per second, `0` stands still. |

There is no time zone option because positions depend only on the moment, not on how the clock displays it.

At the default size everything stays within 56 pixels of the edge, inside MagicMirror's normal 60 pixel margin. If your `custom.css` makes that margin smaller, lower `iconSize` or `edgePadding`.

## Calibration

`facingAzimuth` is the way **you** face when looking into the mirror. It is the opposite of the way the glass faces: if the glass faces 315°, use 135.

**With a phone.** Stand in front of the mirror, face it, and read the compass a step or two back, away from metal and electronics. Use true north, not magnetic (on an iPhone: Settings > Apps > Compass > Use True North). A magnetic compass can be off by 10° or more. Look up the magnetic declination for your town, and add it if it is east or subtract it if it is west.

**With a map.** Find your house in a satellite view with north up, and measure the angle of the wall clockwise from north. This is often better than a compass indoors.

**Check it with the Sun.** Set `debug: true` and wait until the Sun shines through a window. The `rel` column says how far to turn from the mirror to face the Sun: negative is left, positive is right. If you have to turn further right than it says, lower `facingAzimuth` by the difference. If you have to turn less far right, raise it.

## Testing

A day in 48 seconds, with the numbers on screen:

```js
simulatedTime: "2026-12-22T06:00",
simulatedSpeed: 1800,
debug: true
```

| For Denver, facing 135° | `simulatedTime` |
| --- | --- |
| Sunrise, left edge | `2026-12-22T07:18` |
| Sun crossing the top from left to right | `2026-12-22T08:35` |
| Sunset, right edge | `2026-12-22T16:39` |
| Thin Moon before sunrise | `2026-12-05T06:30` |
| Half Moon in the evening | `2026-12-16T19:00` |
| Sun and Moon close together, moved apart | `2027-01-07T15:00` |
| Summer sunset, behind you | `2026-06-21T20:15` |

Run the automated tests with `npm test`. To update Astronomy Engine, change its version in `package.json`, then run `npm install` and `npm run vendor`.

## How positions work

Compass direction and altitude become a vector in your own frame, where *a* is the altitude and *r* is the azimuth minus `facingAzimuth`:

```
right   = cos(a) sin(r)
up      = sin(a)
forward = cos(a) cos(r)
```

Dropping `forward` flattens the sky onto the glass, and `(right, up)` is the direction to look. A line drawn that way from the middle of the screen, at the height of the horizon, meets the edge where the icon goes. So:

- Things to your left are on the left edge, and things to your right on the right edge.
- In any one compass direction, higher in the sky is higher on the screen. Straight up is the top center.
- High things nearly ahead of you are on the top edge. They cross from left to right there instead of jumping between the sides.

**Behind you** (`forward` below zero), an object keeps the same `right` and `up`. It stays on the side you would turn to, and shares its place with the object that mirrors it in front, so the smaller icon and turn-around arrow tell them apart. Nothing jumps as an object passes from front to back.

**Two exceptions.** A map that keeps left, right, up and down in their places can't be smooth everywhere. This one breaks at the horizon point exactly ahead of you and the one exactly behind, where there is no direction to look. If your mirror faces a point where they rise or set, the icon moves quickly along the edge as they pass it.

**Close together**, icons slide apart along the edge by equal amounts. Their arrows and text still give the true direction.

An object counts as risen when its upper edge clears a flat horizon, with refraction included, as in published sunrise times. Hills, trees and houses are not considered.

## Adding objects

Each object is one `register` call in [lib/bodies.js](lib/bodies.js). Anything Astronomy Engine knows needs no math:

```js
register({
    id: "venus",
    option: "showVenus",
    observe: observeByName("Venus"),
    icon: `<circle r="4" fill="#fff6d8"/>`
});
```

Then add `showVenus: false` to the defaults in `MMM-CelestialCompass.js`, and `.celestial-compass .cc-venus { color: #fff6d8; }` to the CSS for its arrow and text.

The ISS needs orbit data from the internet, which Astronomy Engine doesn't have. Give it an `observe` that works out azimuth and altitude from the latest data, and returns `null` until there is some. Icons stay hidden while `observe` returns `null`. A `node_helper.js` is the place to download it.
