import localFont from 'next/font/local'
import type { Metadata, Viewport } from 'next'
import type { CSSProperties } from 'react'
import './globals.css'
import { Providers } from '@/components/layout/providers'
import { themeColors } from '@/lib/theme'
import { appBranding } from '@/lib/app-branding'

export const metadata: Metadata = {
	applicationName: appBranding.name,
	title: appBranding.name,
	description: appBranding.description,
	appleWebApp: {
		capable: true,
		title: appBranding.name,
		statusBarStyle: 'default',
	},
	other: {
		// Next.js 15.5 emits mobile-web-app-capable; retain the iOS legacy fallback too.
		'apple-mobile-web-app-capable': 'yes',
	},
}

export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	viewportFit: 'cover',
	themeColor: themeColors['--background'],
}

const nunito = localFont({
	src: './fonts/nunito-variable.woff2',
	weight: '400 800',
	style: 'normal',
	display: 'swap',
})

export default function Layout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<html lang="ru" style={themeColors as CSSProperties}>
			<body className={`${nunito.className} antialiased scrollbar`}>
				<div className="browser-chrome-sample browser-chrome-sample--top" aria-hidden="true" />
				<div className="browser-chrome-sample browser-chrome-sample--bottom" aria-hidden="true" />
				<div className="app-backdrop" aria-hidden="true" />
				<Providers>{children}</Providers>
			</body>
		</html>
	)
}
