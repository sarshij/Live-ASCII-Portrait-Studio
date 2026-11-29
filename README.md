# Stardust Portrait Studio

A browser-based portrait maker that turns an image into a scene of drifting particles. Adjust the live demo, add a photo and dedication, tune the motion and glow, then export the finished portrait as a PNG.

The demo image is supplied by the creator, Sarshij Karn. His website describes his work across electronics and AI in Nepal: [sarshijkarn.com.np](https://sarshijkarn.com.np). Image processing and PNG generation happen locally in your browser; selected photos are not uploaded.

## Run locally

```sh
npm install
npm run dev
```

Create a production build with:

```sh
npm run build
```

## Customize a portrait

1. Experiment with the demo. Particle detail, motion, and glow update live as you adjust them.
2. Select an image. It is center-cropped to a square for sampling.
3. Enter the dedication and generate the portrait.
4. Export the PNG after the particle formation finishes.

The optional white-background removal works best when the background is a flat, neutral white. The original image remains unchanged.
