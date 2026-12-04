import RootLayout from './(root)/layout'
import { NotFoundState } from '@/modules/catalog/components/notFoundState'

/** Глобальный App Router 404 для неизвестных адресов. */
export default function NotFound() {
	return <RootLayout><NotFoundState /></RootLayout>
}
