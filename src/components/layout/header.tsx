'use client'

import Image from 'next/image'
import { LogIn } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { showAppToast, showUnavailableToast } from '@/components/ui/app-toast'
import { appBranding } from '@/lib/app-branding'
import { version } from '../../../package.json'

export default function Header() {
	return (
		<header className="app-header app-content-insets shrink-0 bg-background py-[18px]">
			<div className="flex h-[45px] items-center justify-between gap-[9px]">
				<div className="flex min-w-0 items-center gap-[9px]">
					<Image src="/logo.svg" alt="" width={45} height={45} className="shrink-0 rounded-[10px]" />
					<button type="button" onClick={() => showAppToast({ title: 'Версия приложения', description: `${appBranding.name} · v${version}` })} className="text-left text-[24px] font-extrabold tracking-[-0.4px] focus-visible:outline-2 focus-visible:outline-action-accent" aria-label={`Версия приложения ${appBranding.name}`}>{appBranding.name}</button>
				</div>
				<Button type="button" variant="catalogWhite" size="catalog45" aria-label="Аккаунт" onClick={showUnavailableToast}><LogIn size={21} /></Button>
			</div>
		</header>
	)
}
