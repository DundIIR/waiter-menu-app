import Image from 'next/image'
import { LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function Header() {
	return (
		<header className="app-content-insets shrink-0 bg-background py-[18px]">
			<div className="flex h-[45px] items-center justify-between gap-[9px]">
				<div className="flex min-w-0 items-center gap-[9px]">
					<Image src="/logo.svg" alt="" width={45} height={45} className="shrink-0 rounded-[10px]" />
					<span className="text-[24px] font-extrabold tracking-[-0.4px]">Waiter ЮГ</span>
				</div>
				<Button type="button" variant="catalogWhite" size="catalog45" aria-label="Аккаунт" aria-disabled="true"><LogIn size={21} /></Button>
			</div>
		</header>
	)
}
