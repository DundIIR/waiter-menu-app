import { Inter } from 'next/font/google'
import './globals.css'
import { Providers } from '@/components/layout/providers'

export const viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' as const }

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
		<html lang="ru">
			<head>
				<link rel="icon" type="image/svg+xml" href="/logo.svg" />
			</head>
			<body className={`${inter.className} antialiased scrollbar`}>
				<Providers>{children}</Providers>
			</body>
		</html>
	)
}
