# Interactive Koi Pond

**[Open the live demo](https://tuvish.github.io/interactive-koi-pond/)**

[![Five koi swim through shifting sunlight, leaving ripples between lily pads](./koi-pond.gif)](https://tuvish.github.io/interactive-koi-pond/)

Five koi swim beneath lily pads and shifting patches of sunlight. Watch a tail flick leave a wake, or tap a fish to see it leap and splash back into the water.

## Run locally

Download the ZIP from **Code → Download ZIP**, extract it, and open `index.html` in a modern browser. The pond runs offline with no dependencies or build step.

## Controls

- Click or tap a koi to make it jump.
- Move your cursor near the dragonfly or tap it to send it to another lily pad.
- Move the mouse across the surface or tap open water to send out ripples.
- Press **Tab** to focus a koi or the dragonfly, then **Enter** or **Space** to activate it.
- Select **Pause pond** to freeze the scene or **Play pond** to resume. The pond starts paused if your device requests reduced motion.

## How it works

Each koi follows a curved spine, so its tail trails the turn of its head. A wave simulation carries the wake beyond the fish and bends the reflections as it passes. The renderer draws the scene with Canvas 2D, then translates the colors and brightness into a grid of ASCII characters.

The animation and interaction code lives in [pond.js](pond.js). The [HTML](index.html) and [CSS](style.css) provide the full-screen canvas and controls.
