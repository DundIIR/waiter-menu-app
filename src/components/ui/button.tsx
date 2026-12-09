'use client'

import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import dynamic from 'next/dynamic'

import { cn } from '@/lib/utils'
import { Loader } from 'lucide-react'
import { uiKitConfig, type ButtonAppearance } from './ui-kit.config'
import './button-glass.css'

const ButtonGlassEffects = dynamic(() => import('./button-glass-effects'), { ssr: false })

const subscribeToGlassSupport = () => () => {}
const noGlass = () => false
const browserSupportsGlass = () => typeof CSS !== 'undefined' &&
	typeof ResizeObserver !== 'undefined' &&
	CSS.supports('color', 'color-mix(in srgb, white, transparent)') &&
	(CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'))

const buttonVariants = cva(
	'inline-flex items-center justify-center whitespace-nowrap rounded-md active:translate-y-[1px] text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 disabled:bg-gray-500',
	{
		variants: {
			variant: {
				default: 'bg-primary text-primary-foreground hover:bg-primary/90',
				destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
				outline: 'border border-primary text-primary bg-transparent hover:bg-secondary',
				secondary: 'bg-secondary text-primary hover:bg-secondary/50',
				ghost: 'hover:bg-secondary hover:text-secondary-foreground',
				link: 'text-primary underline-offset-4 hover:underline',
				catalog: 'rounded-full bg-muted text-foreground',
				catalogAccent: 'rounded-full bg-action-accent text-foreground',
				catalogWhite: 'rounded-full bg-card text-card-foreground',
			},
			size: {
				default: 'h-10 px-4 py-2',
				sm: 'h-9 rounded-md px-3',
				lg: 'h-11 rounded-md px-8',
				icon: 'h-10 w-10',
				catalog36: 'h-[36px] w-[36px] shrink-0 p-0',
				catalog45: 'h-[45px] w-[45px] shrink-0 p-0',
				catalogText45: 'h-[45px] shrink-0 px-[18px] py-0 text-[14px] font-semibold',
				catalog54: 'h-[54px] w-[54px] shrink-0 p-0',
			},
		},
		defaultVariants: {
			variant: 'default',
			size: 'default',
		},
	},
)

export interface ButtonProps
	extends React.ButtonHTMLAttributes<HTMLButtonElement>,
		VariantProps<typeof buttonVariants> {
	asChild?: boolean
	loading?: boolean
	appearance?: ButtonAppearance
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
	({ className, variant = 'default', size, asChild = false, children, disabled, loading, appearance = uiKitConfig.button.appearance, ...props }, ref) => {
		const Comp = asChild ? Slot : 'button'
		const glass = React.useSyncExternalStore(subscribeToGlassSupport, appearance === 'glass' ? browserSupportsGlass : noGlass, noGlass)
		const [glassElement, setGlassElement] = React.useState<HTMLButtonElement | null>(null)
		const setGlassRef = React.useCallback((element: HTMLButtonElement | null) => {
			setGlassElement(element)
			if (typeof ref === 'function') {
				const cleanup: unknown = ref(element)
				if (typeof cleanup === 'function') return () => {
					setGlassElement(null)
					cleanup()
				}
			} else if (ref) {
				ref.current = element
			}
		}, [ref])
		const unavailable = Boolean(disabled || loading || props['aria-disabled'] === true || props['aria-disabled'] === 'true')

		return (
			<>
				<Comp
					disabled={disabled || loading}
					className={cn(buttonVariants({ variant, size, className }), glass && 'lg-glass waiter-button-glass')}
					ref={glass ? setGlassRef : ref}
					{...props}
					data-glass-variant={glass ? variant ?? '' : undefined}
				>
					{!loading ? children : <Loader className="w-5 h-5 animate-spin" />}
				</Comp>
				{glass && glassElement && <ButtonGlassEffects element={glassElement} disabled={unavailable} />}
			</>
		)
	},
)
Button.displayName = 'Button'

export { Button, buttonVariants }
