import type { Metadata } from 'next'
import Header from '@/components/layout/header'
import DishModal from '@/modules/catalog/components/dishModal'

export const metadata: Metadata = {
	title: 'Waiter — меню',
}

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<main className="min-h-screen bg-[var(--catalog-muted)]">
			<Header />
			{children}
			<DishModal />
		</main>
	)
}
