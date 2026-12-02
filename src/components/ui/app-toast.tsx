'use client'

import { Fragment } from 'react'
import type { ReactNode } from 'react'
import { Info, X } from 'lucide-react'
import toast, { resolveValue, useToaster } from 'react-hot-toast/headless'
import { Button } from './button'

/** Содержимое общего уведомления; скрытые части не занимают место. */
type AppToastContent = {
	/** Необязательный заголовок уведомления. */
	title?: string
	/** Необязательное пояснение под заголовком. */
	description?: string
	/** Иконка слева; null скрывает её, по умолчанию используется info. */
	icon?: ReactNode
	/** Показывать ли кнопку ручного закрытия. */
	dismissible?: boolean
}

const toastOptions = { duration: 2000, removeDelay: 200 }

/** Единый вид Toast по локальному фрейму SJ3oi/Dyiq9. */
export function AppToast({ title, description, icon = <Info size={21} />, dismissible = true, visible, onClose }: AppToastContent & { visible: boolean; onClose: () => void }) {
	return (
		<div className="app-toast" data-visible={visible} role="status" aria-live="polite" aria-atomic="true" aria-hidden={!visible || undefined} inert={!visible}>
			{icon ? <span className="shrink-0 text-muted-foreground" aria-hidden="true">{icon}</span> : null}
			{title || description ? <div className="min-w-0 flex-1 space-y-[3px] [overflow-wrap:anywhere]">
				{title ? <p className="text-[15px] font-bold leading-[1.3]">{title}</p> : null}
				{description ? <p className="text-[13px] leading-[1.4] text-muted-foreground">{description}</p> : null}
			</div> : null}
			{dismissible ? <Button type="button" variant="catalog" size="catalog36" onClick={onClose} aria-label="Закрыть уведомление" className="text-muted-foreground"><X size={18} aria-hidden="true" /></Button> : null}
		</div>
	)
}

/** Повторный вызов заменяет текущее уведомление и начинает новые две секунды. */
export function showAppToast(content: AppToastContent) {
	return toast.custom(current => <AppToast {...content} visible={current.visible} onClose={() => toast.dismiss(current.id)} />, {
		...toastOptions,
		id: 'waiter-app-toast',
	})
}

export function showUnavailableToast() {
	return showAppToast({ title: 'Функция пока недоступна', description: 'Этот раздел ещё в разработке. Скоро он появится!' })
}

/** Хост внутри оболочки наследует Nunito, ширину приложения и safe-area переменные. */
export function AppToaster() {
	const { toasts } = useToaster(toastOptions)
	return <div className="app-toast-viewport">{toasts.map(current => <Fragment key={current.id}>{resolveValue(current.message, current)}</Fragment>)}</div>
}
