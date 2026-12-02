'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/button'

/** Ошибка загрузки меню остаётся внутри оболочки; повтор заново запрашивает серверные данные. */
export function CatalogLoadError() {
	const router = useRouter()
	const [pending, startTransition] = useTransition()

	return (
		<section className="catalog-panel app-content-insets flex flex-col items-center justify-center gap-[18px] py-[54px] text-center" role="alert" aria-labelledby="catalog-load-error-title" aria-busy={pending}>
			<div className="flex flex-col gap-[9px]">
				<h1 id="catalog-load-error-title" className="text-[21px] font-bold">Не удалось загрузить меню</h1>
				<p className="text-[15px] text-muted-foreground">Проверьте подключение и попробуйте ещё раз</p>
			</div>
			<Button type="button" variant="catalogAccent" size="catalogText45" disabled={pending} onClick={() => startTransition(() => router.refresh())}>Повторить</Button>
		</section>
	)
}
