import { Nunito } from 'next/font/google'
import Header from '@/components/layout/header'
import DishModal from '@/modules/catalog/components/dishModal'
import { CatalogActions } from '@/modules/catalog/components/catalogScreen'
import { AppToaster } from '@/components/ui/app-toast'

const nunito = Nunito({ subsets: ['latin', 'cyrillic'] })

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode
}>) {
	return (
		<main className={`app-shell ${nunito.className}`} aria-label="Меню ресторана">
			<Header />
			{children}
			<CatalogActions />
			<DishModal />
			<AppToaster />
		</main>
	)
}
