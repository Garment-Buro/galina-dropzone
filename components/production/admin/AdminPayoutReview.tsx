'use client';
import { useEffect } from 'react';
import { PiBank, PiCalendar, PiUserCircle, PiWallet, PiX } from 'react-icons/pi';
import {
    type AdminPayout,
    date,
    money,
    statusLabels,
} from '@/lib/production/adminTypes';
import styles from './ProductionAdmin.module.css';

export function AdminPayoutReview({
    payout,
    onClose,
}: {
    payout: AdminPayout;
    onClose: () => void;
}) {
    useEffect(() => {
        const closeOnEscape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', closeOnEscape);
        return () => window.removeEventListener('keydown', closeOnEscape);
    }, [onClose]);

    return (
        <div
            className={styles.modalBackdrop}
            role="presentation"
            onMouseDown={(event) => {
                if (event.target === event.currentTarget) onClose();
            }}
        >
            <div
                className={styles.payoutDialog}
                role="dialog"
                aria-modal="true"
                aria-labelledby="payout-review-title"
            >
                <div className={styles.dialogHeading}>
                    <div>
                        <span className={styles.eyebrow}>ВЫПЛАТА ПАРТНЁРУ</span>
                        <h2 id="payout-review-title">№{payout.id}</h2>
                    </div>
                    <button
                        type="button"
                        className={styles.iconButton}
                        aria-label="Закрыть выплату"
                        title="Закрыть"
                        onClick={onClose}
                    >
                        <PiX aria-hidden />
                    </button>
                </div>

                <div className={styles.payoutSummary}>
                    <p className={styles.payoutAmount}>
                        <PiWallet aria-hidden />
                        <span>
                            <small>Сумма выплаты</small>
                            <strong>{money(payout.amount)}</strong>
                        </span>
                    </p>
                    <dl>
                        <div>
                            <dt>
                                <PiUserCircle aria-hidden /> Партнёр
                            </dt>
                            <dd>{payout.partner}</dd>
                        </div>
                        <div>
                            <dt>
                                <PiCalendar aria-hidden /> Создана
                            </dt>
                            <dd>{date(payout.created_at)}</dd>
                        </div>
                        <div>
                            <dt>
                                <PiBank aria-hidden /> Состояние
                            </dt>
                            <dd>
                                {statusLabels[payout.status] || payout.status}
                            </dd>
                        </div>
                    </dl>
                </div>

                <div className={styles.payoutNotice}>
                    {payout.note && <p>{payout.note}</p>}
                    {payout.bank_state !== payout.status && <p>Банк — {statusLabels[payout.bank_state] || payout.bank_state}</p>}
                    {!!payout.can_sign && (
                        <p>Сверьте получателя, счёт и сумму. Подпишите платёж в Точке без редактирования.
                            Если данные неверны, отклоните платёж и проверьте начисление.</p>
                    )}
                </div>
                {!!payout.can_sign && (
                    <div className={styles.actions}>
                        <a className={styles.primaryButton} target="_blank" rel="noopener noreferrer"
                            href={`/api/production/admin/payouts/${payout.id}/sign`}>
                            Открыть в Точке
                        </a>
                    </div>
                )}
            </div>
        </div>
    );
}
