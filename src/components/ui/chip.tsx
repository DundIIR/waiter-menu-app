import { cn } from '@/lib/utils'
export function Chip({ children, active = false, className }: { children: React.ReactNode; active?: boolean; className?: string }) {
	return <span className={cn('inline-flex min-h-[34px] items-center whitespace-nowrap rounded-full text-[13px] font-semibold', active && 'bg-[var(--catalog-muted)] px-[13px]', className)}>{children}</span>
}
