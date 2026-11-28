import { CatalogScreen } from '@/modules/catalog/components/catalogScreen'
import { demoCategories } from '@/modules/catalog/demoData'

export default function CatalogPreview() {
	return <><p className="bg-[var(--catalog-muted)] px-4 pb-2 text-center text-xs">Тестовые данные для визуальной проверки</p><CatalogScreen categories={demoCategories} /></>
}
