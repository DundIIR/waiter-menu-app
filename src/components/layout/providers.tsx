'use client'

import NextTopLoader from 'nextjs-toploader'

export const Providers = ({ children }: { children: React.ReactNode }) => {
	return (
		<>
			{children}
			<NextTopLoader color="var(--action-accent)" showSpinner={false} />
		</>
	)
}
