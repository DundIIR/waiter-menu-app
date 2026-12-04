'use client'

import { useEffect, useRef, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { StateScreen } from '@/components/ui/state-screen'

/** Представление ошибки; источник данных и повтор передаются снаружи. */
export function CatalogErrorState({ pending, onRetry }: { pending: boolean; onRetry: () => void }) {
	return <div className="catalog-panel catalog-state-panel app-content-insets">
		<StateScreen
			illustration={<img src="/catalog/gika.png" alt="" width={260} height={260} className="aspect-square h-auto w-[260px] max-w-full object-contain" />}
			title="Ой, потеряли связь!"
			description="Не получилось загрузить меню. Проверь подключение и попробуем ещё раз?"
			role="alert"
			pending={pending}
			action={{ label: 'Повторить', onClick: onRetry }}
		/>
	</div>
}

/** Ошибка загрузки меню остаётся внутри оболочки; повтор заново запрашивает серверные данные. */
export function CatalogLoadError() {
	const router = useRouter()
	const [pending, startTransition] = useTransition()
	const retrying = useRef(false)
	useEffect(() => { if (!pending) retrying.current = false }, [pending])

	return <CatalogErrorState pending={pending} onRetry={() => {
		if (retrying.current) return
		retrying.current = true
		startTransition(() => router.refresh())
	}} />
}
