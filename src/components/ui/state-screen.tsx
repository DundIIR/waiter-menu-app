'use client'

import { useId, type ReactNode } from 'react'
import { Button } from './button'

/** Содержимое состояния; выбор сценария и запросы остаются у вызывающего экрана. */
interface StateScreenProps {
	/** Декоративная иллюстрация с заданной экраном геометрией. */
	illustration: ReactNode
	/** Основное сообщение. */
	title: string
	/** Пояснение к сообщению. */
	description: string
	/** Необязательное действие экрана. */
	action?: { label: string; onClick: () => void }
	/** Ожидание результата действия; блокирует повторное нажатие. */
	pending?: boolean
	/** Способ объявления сообщения. */
	role?: 'alert' | 'status'
	headingLevel?: 1 | 2
}

export function StateScreen({ illustration, title, description, action, pending = false, role = 'status', headingLevel = 1 }: StateScreenProps) {
	const titleId = useId()
	const Heading = headingLevel === 2 ? 'h2' : 'h1'
	return (
		<>
		<section className="flex w-full min-w-0 flex-col items-center gap-[18px] text-center" role={role} aria-labelledby={titleId} aria-busy={pending}>
			<div aria-hidden="true" className="max-w-full">{illustration}</div>
			<div className="flex w-full min-w-0 flex-col gap-[9px] break-words">
				<Heading id={titleId} className="text-[21px] font-bold leading-[1.3]">{title}</Heading>
				<p className="text-[14px] leading-[1.4] text-muted-foreground">{description}</p>
			</div>
			{action && <div className="inline-grid max-w-full">
				<span aria-hidden="true" className="invisible col-start-1 row-start-1 whitespace-nowrap px-[18px] text-[14px] font-semibold">{action.label}</span>
				<Button type="button" variant="catalogAccent" size="catalogText45" className="col-start-1 row-start-1 motion-reduce:[&_svg]:animate-none" aria-label={action.label} loading={pending} disabled={pending} onClick={action.onClick}>{action.label}</Button>
			</div>}
		</section>
		<span role="status" className="sr-only">{pending ? 'Выполняется действие…' : ''}</span>
		</>
	)
}
