import { dirname } from 'path'
import { fileURLToPath } from 'url'
import { FlatCompat } from '@eslint/eslintrc'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const compat = new FlatCompat({
	baseDirectory: __dirname,
})

const eslintConfig = [
	{
		ignores: ['node_modules/**', '.next/**', 'out/**', 'build/**', 'next-env.d.ts', 'tools/ysc-probe/**'],
	},
	...compat.extends('next/core-web-vitals', 'next/typescript'),
	{
		rules: {
			'@next/next/no-img-element': 'off',
			'jsx-a11y/alt-text': 'off',
			'@typescript-eslint/no-unused-vars': 'off',
			'@typescript-eslint/no-explicit-any': 'off',
		},
	},
	{
		files: ['tests/**/*.cjs'],
		rules: {
			'@typescript-eslint/no-require-imports': 'off',
			'@next/next/no-assign-module-variable': 'off',
		},
	},
]

export default eslintConfig
