import Image from 'next/image'
import { LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'

export default function Header() {
	return (
		<header className="bg-[var(--catalog-muted)] pt-[env(safe-area-inset-top)]">
			<div className="mx-auto flex h-[63px] w-[min(354px,calc(100%-21px))] items-center justify-between">
				<div className="flex items-center gap-[10px]">
					<Image src="/logo.svg" alt="" width={36} height={36} className="rounded-[7px]" />
					<span className="text-[21px] font-extrabold tracking-[-0.4px]">Waiter ЮГ</span>
				</div>
				<Button type="button" variant="catalogWhite" size="catalog44" aria-label="Аккаунт" aria-disabled="true"><LogIn size={20} /></Button>
			</div>
		</header>
	)
}
