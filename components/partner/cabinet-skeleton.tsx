import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { periods } from "./cabinet-metrics";
import { CabinetPanel } from "./cabinet-shell";
import layout from "./cabinet.module.css";
import styles from "./cabinet-skeleton.module.css";
import documents from "./partner.module.css";

type Section = "products" | "analytics" | "finance" | "documents";

function MetricSkeletons({ finance = false }: { finance?: boolean }) {
  return (
    <div className={layout.stats}>
      {[0, 1, 2].map((index) => (
        <div key={index} className={layout.stat} data-tone={finance && index === 0 ? "dark" : undefined}>
          {!finance && <Skeleton className="size-[1em] shrink-0" />}
          <div className={styles.metricText}>
            <Skeleton className="h-[.5em] w-[3.55em] max-w-full" />
            <Skeleton className="h-[.65em] w-[2.4em] max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}

function ProductsSkeleton() {
  return (
    <>
      <Skeleton className={styles.preview} />
      <div className={layout.products}>
        <CabinetPanel tone="dark" className={layout.salesBanner}>
          <div className={layout.salesSummary}>
            <div className={styles.salesLines}>
              <Skeleton className="h-[.92em] w-[9em] max-w-full" />
              <Skeleton className="h-[.65em] w-full" />
              <Skeleton className="h-[.65em] w-3/5" />
            </div>
            <Skeleton className="h-[2.125em] w-[1.875em] shrink-0" />
          </div>
          <Skeleton className={styles.salesAction} />
        </CabinetPanel>
        <div className={cn(layout.productGrid, styles.productGrid)}>
          <div className={layout.createTile}>
            <div className="size-[3.9em]"><Skeleton className="size-full" /></div>
            <Skeleton className="h-[.6em] w-[4.5em]" />
          </div>
          {[0, 1, 2].map((index) => (
            <div className={layout.productTile} key={index}>
              <div className={layout.productImage}><Skeleton className={styles.productPhoto} /></div>
              <div className={layout.tileProductLine}>
                <Skeleton className={cn(styles.tileLabel, "w-2/5")} />
                <Skeleton className={cn(styles.tileLabel, "w-1/4")} />
              </div>
              <div className={layout.tileMetrics}>
                <Skeleton className="my-[.175em] h-[.8em] w-[5.75em]" />
                <Skeleton className="my-[.175em] h-[.8em] w-[4em]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

const chartHeights = [42, 56, 32, 68, 51, 79, 45];

function AnalyticsSkeleton({ item }: { item: boolean }) {
  return (
    <div className={layout.analytics}>
      <div className={layout.analyticsFilters}>
        <Skeleton className={styles.filter} />
        <div className={layout.periods}>
          {periods.map(({ value }) => <Skeleton className={styles.period} key={value} />)}
        </div>
      </div>
      <CabinetPanel tone="dark" className={layout.earnings}>
        <div className={styles.earningsText}>
          <Skeleton className="h-[.78em] w-[7.4em]" />
          <Skeleton className="h-[2.18em] w-[7.7em]" />
        </div>
      </CabinetPanel>
      <MetricSkeletons />
      <div className={layout.analyticsPanels}>
        <CabinetPanel className={layout.chartPanel}>
          <div className={layout.sectionHeading}>
            <Skeleton className="h-[.72em] w-[8.8em]" />
            <Skeleton className={styles.chartMode} />
          </div>
          <ol className={layout.bars}>
            {chartHeights.map((height) => (
              <li key={height}>
                <div className={layout.barTrack}>
                  <Skeleton className={styles.chartBar} style={{ height: `${height}%` }} />
                </div>
                <Skeleton className="h-[.48em] w-[.9em]" />
              </li>
            ))}
          </ol>
        </CabinetPanel>
        <CabinetPanel className={layout.sourcePanel}>
          <div className={cn(layout.sectionHeading, styles.sourceHeading)}>
            <Skeleton className="h-[.875em] w-[12em]" />
          </div>
          <ul className={layout.sources}>
            {[0, 1, 2, 3].map((index) => (
              <li key={index}>
                <Skeleton className="h-[1.1em] w-[1.3em]" />
                <Skeleton className="h-[.48em] w-3/4" />
                <Skeleton className="h-[.375em] w-full" />
                <Skeleton className="h-[.5em] w-[1.25em] justify-self-end" />
              </li>
            ))}
          </ul>
        </CabinetPanel>
      </div>
      <CabinetPanel className={layout.analyticsProducts}>
        <div className={cn(layout.sectionHeading, styles.rankedHeading)}>
          <Skeleton className="h-[.75em] w-[7em]" />
          <Skeleton className="h-[.55em] w-[4.5em]" />
        </div>
        {item ? (
          <div className={layout.reportActions}>
            <Skeleton className="h-11 w-[9em]" />
          </div>
        ) : (
          <ul className={layout.rankedItems}>
            {[0, 1].map((index) => (
              <li key={index} className={styles.rankedRow}>
                <div className={layout.productImage}><Skeleton className={styles.productPhoto} /></div>
                <div className={styles.metricText}>
                  <Skeleton className="h-[.64em] w-4/5" />
                  <Skeleton className="h-[.54em] w-3/5" />
                </div>
                <Skeleton className="size-[.65em]" />
              </li>
            ))}
          </ul>
        )}
      </CabinetPanel>
      <div className={cn(layout.attribution, styles.attribution)}>
        <Skeleton className="h-[.7em] w-[13em] max-w-full" />
      </div>
    </div>
  );
}

function FinanceSkeleton() {
  return (
    <div className={layout.financePage}>
      <div className={layout.financeLayout}>
        <div className={layout.financeTotals}>
          <CabinetPanel tone="dark" className={layout.financeBalance}>
            <div className={layout.balanceSummary}>
              <div className={styles.balanceLines}>
                <Skeleton className="h-[.72em] w-[5em]" />
                <Skeleton className="h-[1.85em] w-[6.5em]" />
                <Skeleton className="h-[.59em] w-[8em] max-w-full" />
              </div>
              <Skeleton className={cn(styles.balanceIcon, "mr-[.6em] size-[3.6875em] shrink-0")} />
            </div>
            <Skeleton className={styles.balanceAction} />
          </CabinetPanel>
          <MetricSkeletons finance />
        </div>
        <CabinetPanel tone="dark" className={layout.income}>
          <div className={layout.incomeHeader}>
            <div className={styles.incomeLines}>
              <Skeleton className="h-[.68em] w-[4em]" />
              <Skeleton className="h-[1.48em] w-[5.75em]" />
            </div>
            <Skeleton className={styles.incomePeriod} />
          </div>
          <Skeleton className={cn(layout.incomeTrend, styles.incomeChart)} />
        </CabinetPanel>
        <div className={layout.history}>
          <div className={layout.sectionHeading}>
            <Skeleton className="h-[.85em] w-[12em] max-w-full" />
          </div>
          <div className={layout.historyBody}>
            <ul className={layout.historyRows}>
              {[0, 1, 2].map((index) => (
                <li key={index}>
                  <Skeleton className="h-[.75em] w-[9em]" />
                  <Skeleton className="h-[.75em] w-[5em]" />
                </li>
              ))}
            </ul>
          </div>
          <div className={layout.financeActions}>
            <Skeleton className={styles.financeAction} />
            <Skeleton className={styles.financeAction} />
          </div>
        </div>
      </div>
    </div>
  );
}

function DocumentsSkeleton() {
  return (
    <div className={documents.workspaceLayout}>
      <div className={documents.workspaceNav}>
        <div className={documents.workspaceNavGroup}>
          <div className={styles.documentGroupTitle}>
            <Skeleton className="h-[.65rem] w-[5rem]" />
          </div>
          {[0, 1].map((index) => (
            <div className={styles.documentLink} key={index}>
              <Skeleton className="h-[.65rem] w-[10.75rem] max-w-4/5" />
              <Skeleton className="size-[.65rem]" />
            </div>
          ))}
        </div>
      </div>
      <div className={documents.documentArticle}>
        <Skeleton className={styles.documentTitle} />
        <div className={styles.documentText}>
          {Array.from({ length: 10 }, (_, index) => <Skeleton key={index} />)}
        </div>
        <Skeleton className="h-[.66rem] w-[11rem] max-w-full" />
      </div>
    </div>
  );
}

export function CabinetContentSkeleton({ section, itemAnalytics = false }: { section: Section; itemAnalytics?: boolean }) {
  return (
    <div aria-hidden="true" data-cabinet-skeleton-section={section} className={styles.content}>
      {section === "products" && <ProductsSkeleton />}
      {section === "analytics" && <AnalyticsSkeleton item={itemAnalytics} />}
      {section === "finance" && <FinanceSkeleton />}
      {section === "documents" && <DocumentsSkeleton />}
    </div>
  );
}
