import type { MetadataRoute } from 'next'
import { appBranding } from '@/lib/app-branding'
import { themeColors } from '@/lib/theme'

export default function manifest(): MetadataRoute.Manifest {
	return {
		name: appBranding.name,
		short_name: appBranding.name,
		description: appBranding.description,
		start_url: '/',
		scope: '/',
		display: 'standalone',
		theme_color: themeColors['--background'],
		background_color: themeColors['--background'],
		lang: 'ru',
		icons: [
			{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
			{ src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
		],
	}
}
