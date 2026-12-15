/** Положительный ID в диапазоне PostgreSQL integer / Prisma Int. */
export function parseDishId(value: string | string[] | undefined): number | null {
	if (typeof value !== 'string' || value.length > 10 || !/^[1-9][0-9]*$/.test(value)) return null
	const id = Number(value)
	return id <= 2_147_483_647 && String(id) === value ? id : null
}
