import { Skeleton } from '@/components/ui/skeleton'
import styles from './catalogSkeleton.module.css'

const categoryWidths = [75, 70, 77, 87]
const headingWidths = [111, 81, 126]

function CatalogCardSkeleton() {
	return (
		<div className={styles.card}>
			<div className={styles.cardBackground}>
				<div className={styles.divider} />
			</div>
			<div className={styles.imageArea}>
				<Skeleton className={`${styles.placeholder} ${styles.image}`} />
			</div>
			<div className={styles.cardText}>
				<div className={styles.name}>
					<Skeleton className={`${styles.placeholder} ${styles.line}`} />
					<Skeleton className={`${styles.placeholder} ${styles.secondLine}`} />
				</div>
				<div className={styles.bottomRow}>
					<Skeleton className={`${styles.placeholder} ${styles.portion}`} />
					<div className={styles.hiddenPrice} />
				</div>
			</div>
		</div>
	)
}

export function CatalogSkeleton() {
	return (
		<div className={`catalog-panel ${styles.panel}`} aria-busy="true" aria-label="Загрузка меню">
			<p role="status" className="sr-only">Загружаем меню…</p>
			<div className={`app-content-insets ${styles.content}`} aria-hidden="true">
				<div className={styles.rail}>
					{categoryWidths.map((width, index) => (
						<Skeleton key={index} className={`${styles.placeholder} ${styles.chip}`} style={{ width }} />
					))}
				</div>
				<div className={styles.sections}>
					{headingWidths.map((width, index) => (
						<div key={index} className={styles.section}>
							<div className={styles.heading}>
								<Skeleton className={`${styles.placeholder} ${styles.headingLine}`} style={{ width }} />
							</div>
							<div className="grid grid-cols-3 items-stretch gap-[var(--catalog-gap)]">
								{[0, 1, 2].map(card => <CatalogCardSkeleton key={card} />)}
							</div>
						</div>
					))}
				</div>
			</div>
		</div>
	)
}
