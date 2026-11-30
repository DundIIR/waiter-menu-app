import { CatalogScreen } from '@/modules/catalog/components/catalogScreen'
import { demoCategories } from '@/modules/catalog/demoData'

export default function CatalogPreview() {
	return <><p className="app-content-insets shrink-0 bg-background pb-[9px] text-center text-xs">Тестовые данные для визуальной проверки</p><CatalogScreen categories={demoCategories} /></>
}
