'use client'

import { useMemo } from 'react'
import { usePress, useRefraction } from '@zakisheriff/liquid-glass'

export default function ButtonGlassEffects({ element, disabled }: { element: HTMLElement; disabled: boolean }) {
	const ref = useMemo(() => ({ current: element }), [element])

	usePress(ref, { disabled })
	useRefraction(ref, { kind: 'surface' }, !disabled)

	return null
}
