import { defineConfig } from "cf/config";

export default defineConfig({
	worker: {
		name: "bike-fit",
		compatibilityDate: "2026-12-16",
	},
});
