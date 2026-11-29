<div align="center">
  <h1>Stardust Portrait Studio</h1>
  <p><strong>Let a portrait find its way home.</strong></p>
  <p>Turn a photograph into a living constellation of particles.</p>
  <p>
    <a href="https://studio.sarshijkarn.com.np"><strong>Open the live studio ↗</strong></a>
    &nbsp;·&nbsp;
    <a href="https://sarshijkarn.com.np">About the creator</a>
  </p>
  <img
    src="docs/images/stardust-studio.png"
    alt="Stardust Portrait Studio landing page with Sarshij Karn's demo portrait"
    width="100%"
  />
  <p><sub>The live demo: a portrait made of motion.</sub></p>
</div>

---

## ✨ Make a portrait in motion

Stardust Portrait Studio transforms a photo into a portrait formed by drifting particles. Explore the creator's demo, upload your own image, and shape the reveal in a live preview.

| Live controls | A personal touch | Made to keep |
| --- | --- | --- |
| Adjust particle detail, wandering time, gathering time, and glow as the preview responds. | Add a dedication and watch the particles wander before finding their place. | Export the finished portrait as a PNG. |

## 🚀 Try it

Visit **[studio.sarshijkarn.com.np](https://studio.sarshijkarn.com.np)** to explore the live demo and make a portrait of your own.

## 🛠 Run locally

Requirements: Node.js and npm.

```bash
npm install
npm run dev
```

Create a production build:

```bash
npm run build
```

## ☁️ Deploy

This project is configured for Cloudflare Workers static assets. After authenticating Wrangler with your Cloudflare account, deploy with:

```bash
npm run deploy
```

For Cloudflare Workers Builds, use `npm run build` as the build command and `npx wrangler deploy` as the deploy command.

## 🔒 Privacy by design

Selected photos are processed locally in your browser and are never uploaded by the app. The optional white-background removal works best with a flat, neutral-white background.

## 👋 Creator

Made by **[Sarshij Karn](https://sarshijkarn.com.np)** · Electronics &amp; AI · Nepal.

Built with TypeScript, Vite, and the HTML Canvas API.
