import { StateScreen } from '@/components/ui/state-screen'
import { CatalogImage } from './catalogImage'

/** Успешный пустой результат без категорий и повторного запроса. */
export function CatalogEmpty() {
	return <div className="catalog-panel catalog-state-panel app-content-insets">
		<StateScreen
			illustration={<CatalogImage src="/catalog/dato.webp" alt="" width={280} height={280} className="aspect-square h-auto w-[280px] max-w-full object-contain" />}
			title="А где же все блюда?"
			description="Загляни чуть позже, возможно, меню уже пополняется."
		/>
	</div>
}
