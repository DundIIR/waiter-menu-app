import { Inter } from 'next/font/google'
import type { Viewport } from 'next'
import type { CSSProperties } from 'react'
import './globals.css'
import { Providers } from '@/components/layout/providers'
import { themeColors } from '@/lib/theme'

export const viewport: Viewport = {
	width: 'device-width',
	initialScale: 1,
	viewportFit: 'cover',
	themeColor: themeColors['--background'],
}

const inter = Inter({
	variable: '--font-inter',
	subsets: ['latin', 'cyrillic'],
})

export default function Layout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<html lang="ru" style={themeColors as CSSProperties}>
			<head>
				<link rel="icon" type="image/svg+xml" href="/logo.svg" />
			</head>
			<body className={`${inter.className} antialiased scrollbar`}>
				<Providers>{children}</Providers>
			</body>
		</html>
	)
}
