import type { Metadata } from 'next'
import { Nunito } from 'next/font/google'
import Header from '@/components/layout/header'
import DishModal from '@/modules/catalog/components/dishModal'
import { CatalogActions } from '@/modules/catalog/components/catalogScreen'

export const metadata: Metadata = {
	title: 'Waiter — меню',
}

const nunito = Nunito({ subsets: ['latin', 'cyrillic'] })

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<main className={`app-shell ${nunito.className}`}>
			<div id="app-scroll" className="app-scroll" role="region" tabIndex={0} aria-label="Каталог меню">
				<Header />
				{children}
			</div>
			<CatalogActions />
			<DishModal />
		</main>
	)
}
