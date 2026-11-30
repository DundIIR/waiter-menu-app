import { cn } from '@/lib/utils'
export function Chip({ children, active = false, className }: { children: React.ReactNode; active?: boolean; className?: string }) {
	return <span className={cn('inline-flex min-h-[36px] items-center whitespace-nowrap rounded-full text-[13px] font-medium', active && 'bg-muted px-[12px] font-semibold', className)}>{children}</span>
}
