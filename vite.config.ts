import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

/** /espace… est une page à part (titre, icône et code à elle) ; en ligne, c'est netlify.toml qui fait ce renvoi. */
const spacePage: Plugin = {
  name: "page-espace",
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (/^\/espace(\/[^.]*)?(\?|$)/.test(req.url ?? "")) req.url = "/espace.html"
      next()
    })
  },
}

export default defineConfig({
  plugins: [react(), spacePage],
  server: { port: 5173, strictPort: true },
  build: {
    rolldownOptions: {
      input: {
        logiciel: fileURLToPath(new URL("index.html", import.meta.url)),
        espace: fileURLToPath(new URL("espace.html", import.meta.url)),
      },
    },
  },
})
