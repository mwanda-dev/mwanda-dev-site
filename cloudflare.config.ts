import type { CloudflareConfig } from "cf/config";

export default {
	worker: {
		name: "mwanda-dev",
		compatibilityDate: "2026-12-16",
		observability: { enabled: true },
	},
} satisfies CloudflareConfig;
