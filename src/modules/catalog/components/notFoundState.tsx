'use client'

import { useRouter } from 'next/navigation'
import { StateScreen } from '@/components/ui/state-screen'
import { CatalogImage } from './catalogImage'

/** Состояние неизвестного URL; переход выполняется клиентской навигацией. */
export function NotFoundState() {
	const router = useRouter()

	return (
		<div className="catalog-panel catalog-state-panel app-content-insets">
			<StateScreen
				illustration={<CatalogImage src="/catalog/tati.webp" alt="" width={260} height={260} className="aspect-square h-auto w-[260px] max-w-full object-contain" />}
				title="Ой, куда же тебя занесло?"
				description="Кажется, ты хотел не сюда. Пойдём, я провожу тебя."
				action={{ label: 'На главную', onClick: () => router.push('/') }}
			/>
		</div>
	)
}
