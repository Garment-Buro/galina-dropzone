"use client";

import { ArrowDownToLine, ArrowRight, FileText } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import { CabinetIcon, CabinetPanel, CabinetSectionHeading, CabinetStat } from "./cabinet-shell";
import styles from "./cabinet.module.css";

export function GuestAnalytics() {
  return (
    <div className={styles.analytics}>
      <CabinetPanel tone="dark" className={styles.earnings}>
        <div><p>Твой заработок</p><strong>—</strong></div>
      </CabinetPanel>
      <dl className={styles.stats} aria-label="Показатели аналитики">
        <CabinetStat label="Переходы" value="—" icon="visits" />
        <CabinetStat label="Продажи" value="—" icon="orders" />
        <CabinetStat label="Конверсия" value="—" icon="conversion" />
      </dl>
      <CabinetPanel className={styles.analyticsProducts}>
        <CabinetSectionHeading title="Переходы и заказы по ссылкам" id="guest-analytics" />
        <p className={styles.emptyCopy}>Здесь появится статистика по твоим товарам.</p>
        <Button variant="outline" render={<Link href={routes.partnerAnalyticsRegistration} />}>
          Открыть аналитику <ArrowRight aria-hidden="true" />
        </Button>
      </CabinetPanel>
    </div>
  );
}

export function GuestFinance() {
  return (
    <div className={styles.financePage}>
      <div className={styles.financeLayout}>
        <section className={styles.financeTotals} aria-label="Начисления и счёт">
          <CabinetPanel tone="dark" className={styles.financeBalance}>
            <div className={styles.balanceSummary}>
              <div><p>Начислено в пилоте</p><strong>—</strong><p>Тестовый счёт ещё не подключён</p></div>
              <CabinetIcon name="coins" />
            </div>
            <Button className={styles.orangeAction} render={<Link href={routes.partnerFinanceRegistration} />}>
              Подключить тестовый счёт <ArrowRight aria-hidden="true" />
            </Button>
          </CabinetPanel>
          <dl className={styles.stats} aria-label="Показатели финансов">
            <CabinetStat label="Начислено" value="—" tone="dark" />
            <CabinetStat label="За 30 дней" value="—" />
            <CabinetStat label="Заказы" value="—" />
          </dl>
        </section>
      </div>
      <section className={styles.history} aria-labelledby="guest-finance">
        <CabinetSectionHeading title="Последние начисления" id="guest-finance" />
        <div className={styles.historyBody}><p className={styles.emptyCopy}>Здесь появится история твоих начислений.</p></div>
        <div className={styles.financeActions}>
          <Button variant="outline" render={<Link href={routes.partnerFinanceRegistration} />}><FileText aria-hidden="true" /> Отчёт</Button>
          <Button variant="outline" render={<Link href={routes.partnerFinanceRegistration} />}><ArrowDownToLine aria-hidden="true" /> CSV</Button>
        </div>
      </section>
    </div>
  );
}
