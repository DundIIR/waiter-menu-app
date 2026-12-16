'use client'

import { useEffect, useState } from 'react'
import { loadGika, scheduleGikaWarmup } from '../gikaResource'

export function GikaWarmup() {
	useEffect(scheduleGikaWarmup, [])
	return null
}

/** Квадрат сохраняет геометрию ошибки, даже если иллюстрация недоступна. */
export function GikaIllustration({ size }: { size: 180 | 260 }) {
	const [url, setUrl] = useState<string | null>(null)
	useEffect(() => {
		let active = true
		void loadGika().then(source => {
			if (active) setUrl(source)
		})
		return () => { active = false }
	}, [])

	return <div aria-hidden="true" className="aspect-square max-w-full bg-contain bg-center bg-no-repeat"
		style={{ width: size, backgroundImage: url ? `url("${url}")` : undefined }} />
}
