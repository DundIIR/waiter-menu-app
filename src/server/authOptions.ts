import type { AuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import { prisma } from '@/server/prisma'
import { compare } from 'bcrypt'

export const authOptions: AuthOptions = {
	providers: [
		CredentialsProvider({
			name: 'Credentials',
			credentials: {
				email: { label: 'Email', type: 'text' },
				password: { label: 'Password', type: 'password' },
			},
			async authorize(credentials) {
				if (!credentials) {
					return null
				}

				const values = {
					email: credentials.email,
				}

				const findUser = await prisma.user.findFirst({ where: values })
				if (!findUser) {
					return null
				}

				const isPasswordCorrect = await compare(credentials.password, findUser.password)

				if (!isPasswordCorrect) {
					return null
				}

				if (!findUser.verified) {
					return null
				}

				const user = {
					id: String(findUser.id),
					name: findUser.fullName,
					email: findUser.email,
					role: findUser.role,
				}

				return user
			},
		}),
	],
	secret: process.env.NEXTAUTH_SECRET,
	session: {
		strategy: 'jwt',
	},
	callbacks: {
		async jwt({ token }: { token: any }) {
			const findUser = await prisma.user.findFirst({ where: { email: token.email } })

			if (findUser) {
				token.id = String(findUser.id)
				token.name = findUser.fullName
				token.email = findUser.email
				token.role = findUser.role
			}
			return token
		},
		async session({ session, token }: { session: any; token: any }) {
			if (session.user) {
				session.user.id = String(token.id)
				session.user.role = token.role
				session.user.name = token.name
				return session
			}
		},
	},
}
