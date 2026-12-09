import globals from "globals";
import tseslint from "typescript-eslint";
import stylistic from "@stylistic/eslint-plugin";
import { defineConfig } from "eslint/config";

export default defineConfig([
	{
		ignores: ["node_modules/**", "dist/**", "saves/**", "reference/**"],
	},
	tseslint.configs.recommended,
	{
		files: ["**/*.{js,mjs,cjs,ts,mts,cts}"],
		languageOptions: {
			globals: globals.node,
		},
		plugins: {
			"@stylistic": stylistic,
		},
		rules: {
			"indent": "off",
			"@stylistic/indent": ["error", "tab"],
			"no-tabs": "off",
			"@stylistic/no-tabs": "off",
			"@typescript-eslint/no-unused-vars": "warn",
		},
	},
]);