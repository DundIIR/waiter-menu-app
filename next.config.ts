import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
	// Keep ordinary next build/start unchanged; only the Docker builder opts in.
	...(process.env.WAITER_STANDALONE === '1' ? { output: 'standalone' as const } : {}),
	images: {
		// The public YSC Dev build serves approved assets directly, without a public decoder.
		...(process.env.WAITER_YSC_DEV === '1' ? { unoptimized: true } : {}),
		domains: ['media.dodostatic.net'], // разрешаем картинки с этого домена
	},
}

export default nextConfig
