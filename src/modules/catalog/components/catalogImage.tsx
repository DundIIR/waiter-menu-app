'use client'

import { useCallback, useState, type ReactNode } from 'react'

const placeholders = {
	dish: '/catalog/dish-placeholder.webp',
	ingredient: '/catalog/ingredient-placeholder.webp',
}

interface ImageProps {
	alt: string
	width?: number
	height?: number
	className?: string
	draggable?: boolean
}

function ImageAttempt({ fallback, ...props }: ImageProps & { src: string; fallback: ReactNode }) {
	const [status, setStatus] = useState<'pending' | 'loaded' | 'failed'>('pending')
	// Событие загрузки или ошибки могло произойти до гидратации.
	const checkImage = useCallback((image: HTMLImageElement | null) => {
		if (image?.complete) setStatus(image.naturalWidth > 0 ? 'loaded' : 'failed')
	}, [])

	if (status === 'failed') return fallback
	return <img {...props} ref={checkImage} style={status === 'loaded' ? undefined : { visibility: 'hidden' }}
		onLoad={() => setStatus('loaded')} onError={() => setStatus('failed')} />
}

/** У каждого URL своя попытка. Заглушка монтируется только при отсутствии или отказе фото. */
export function CatalogImage({ src, placeholder, ...props }: ImageProps & {
	src?: string | null
	placeholder?: keyof typeof placeholders
}) {
	const source = src?.trim()
	const backup = placeholder && placeholders[placeholder]
	const empty = <span aria-hidden="true" className={props.className ?? 'h-full w-full'} style={{ display: 'block' }} />
	const fallback = backup
		? <ImageAttempt key={backup} {...props} src={backup} alt="" fallback={empty} />
		: empty
	if (!source || source === backup) return fallback
	return <ImageAttempt key={source} {...props} src={source} fallback={fallback} />
}
