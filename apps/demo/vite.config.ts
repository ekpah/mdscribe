import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	build: { outDir: "dist/public" },
	plugins: [react()],
	server: {
		port: 3100,
		// `bun run dev` starts the API beside Vite.
		proxy: { "/api": "http://localhost:3101" },
		strictPort: true,
	},
});
