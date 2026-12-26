'use client';

import { useEffect, useRef, useState } from 'react';
import { PiArrowBendUpRight, PiX } from 'react-icons/pi';
import { TicketConversation, ticketDate } from '@/components/support/TicketConversation';
import { useTicketThread, type TicketThread } from '@/hooks/support/useTicketThread';
import { productionAdminApi } from '@/lib/api/production';
import type { TicketDetail } from '@/lib/api/support';
import { customerOrderShortNumber } from '@/lib/customer-orders';
import {
    type AdminInboxItem, type AdminInboxPriority, type AdminInboxStatus,
    priorityLabels, stationLabels, statusLabels,
} from '@/lib/production/adminTypes';
import { useProductionAuthStore } from '@/store/productionAuthStore';
import styles from './ProductionAdmin.module.css';
import ui from './Inbox.module.css';

type StaffTicket = AdminInboxItem & TicketDetail;
type Props = { item: StaffTicket; thread: TicketThread };

function Context({ item }: { item: StaffTicket }) {
    const orderLabel = item.order && `Заказ №${item.order.id}${item.order_reference ? ' · ' + customerOrderShortNumber(item.order_reference) : ''}`;
    const station = item.station && stationLabels[item.station as keyof typeof stationLabels];
    return (
        <div className={ui.context}>
            <strong>{item.reporter_name || item.order?.customer || 'Автор не указан'}</strong>
            <small>{[item.reporter_email, item.reporter_phone].filter(Boolean).join(' · ')}</small>
            {item.kind === 'production_problem' && (
                <span>{[station, item.project_id && `Проект №${item.project_id}`,
                    item.production_unit_id && `Изделие №${item.production_unit_id}`].filter(Boolean).join(' · ')}</span>
            )}
            {item.order && item.order.items.length > 0 ? (
                <details>
                    <summary>{orderLabel}</summary>
                    {item.order.items.map((line, i) => (
                        <div key={i}>{line.title} · {line.size} · {line.color} · {line.quantity} шт.</div>
                    ))}
                </details>
            ) : item.order && <span>{orderLabel}</span>}
            <small>Создано {ticketDate(item.created_at)}</small>
        </div>
    );
}

type Fields = Pick<AdminInboxItem, 'status' | 'priority' | 'assigned_to_user_id' | 'admin_note'>;

function InboxForm({ item, thread }: Props) {
    const user = useProductionAuthStore(state => state.user);
    const run = useProductionAuthStore(state => state.runAuthenticated);
    // Keep unsaved fields across replies, but use the current server values
    // for untouched fields (e.g. automatic status changes after a reply).
    const [draft, setDraft] = useState<Partial<Fields>>({});
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const values = { ...item, ...draft };
    const production = item.kind === 'production_problem';
    const active = ['new', 'in_progress'].includes(item.status);
    const statuses = (['new', 'in_progress', 'resolved', 'closed'] as const)
        .filter(status => !production || active === ['new', 'in_progress'].includes(status));
    if (!statuses.includes(values.status)) values.status = item.status;
    const available = !values.assigned_to_user_id || [user?.id, item.assigned_to_user_id].includes(values.assigned_to_user_id);
    if (!available) values.assigned_to_user_id = item.assigned_to_user_id;
    const dirty = Object.keys(draft).length > 0;
    function change(next: Partial<Fields>) {
        setDraft({ ...draft, ...next });
        setNotice('');
    }

    async function apply(fields: Fields) {
        if (thread.busy) return;
        setError('');
        setNotice('');
        try {
            await thread.save(() => run(() => productionAdminApi.updateInboxItem(
                production ? 'problems' : 'support', item.id, {
                    expected_version: item.version,
                    status: fields.status,
                    priority: fields.priority,
                    assigned_to_user_id: fields.assigned_to_user_id,
                    admin_note: fields.admin_note?.trim() || null,
                },
            )));
            setDraft({});
            setNotice('Изменения сохранены');
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Не удалось сохранить изменения');
        }
    }

    return (
        <form className={ui.form} onSubmit={event => {
            event.preventDefault();
            void apply(values);
        }}>
            <div className={ui.pair}>
                <label>Статус
                    <select disabled={thread.busy} value={values.status}
                        onChange={event => change({ status: event.target.value as AdminInboxStatus })}>
                        {statuses.map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}
                    </select>
                </label>
                <label>Приоритет
                    <select disabled={thread.busy} value={values.priority}
                        onChange={event => change({ priority: event.target.value as AdminInboxPriority })}>
                        {(['low', 'normal', 'high', 'critical'] as const).map(value =>
                            <option key={value} value={value}>{priorityLabels[value]}</option>)}
                    </select>
                </label>
            </div>
            <label>Ответственный
                <select disabled={thread.busy} value={values.assigned_to_user_id ?? ''}
                    onChange={event => change({ assigned_to_user_id: Number(event.target.value) || null })}>
                    <option value="">Без ответственного</option>
                    {item.assigned_to_user_id && item.assigned_to_user_id !== user?.id &&
                        <option value={item.assigned_to_user_id}>Администратор №{item.assigned_to_user_id}</option>}
                    {user && <option value={user.id}>Я</option>}
                </select>
            </label>
            <label>Внутренний комментарий
                <textarea disabled={thread.busy} maxLength={5000} rows={2}
                    placeholder="Что осталось сделать" value={values.admin_note ?? ''}
                    onChange={event => change({ admin_note: event.target.value })} />
            </label>
            {error && <span role="alert" className={styles.error}>{error}</span>}
            {notice && <small role="status">{notice}</small>}
            {dirty ? (
                <div className={ui.buttons}>
                    <button className={styles.primaryButton} type="submit" disabled={thread.busy}>Сохранить</button>
                    <button type="button" disabled={thread.busy} onClick={() => { setDraft({}); setError(''); }}>Сбросить</button>
                </div>
            ) : active && user && !item.assigned_to_user_id && (
                <button type="button" disabled={thread.busy}
                    onClick={() => void apply({ ...item, assigned_to_user_id: user.id, status: 'in_progress' })}>
                    Взять в работу
                </button>
            )}
        </form>
    );
}

function Routing({ item, thread }: Props) {
    const [target, setTarget] = useState('');
    const [comment, setComment] = useState('');
    const [error, setError] = useState('');
    if (!item.routing_targets?.length) return null;
    return (
        <details className={ui.routing}>
            <summary><PiArrowBendUpRight /> Решить и передать изделие</summary>
            <form className={ui.form} onSubmit={async event => {
                event.preventDefault();
                if (thread.busy) return;
                setError('');
                try {
                    await thread.save(() => thread.api.reply(item.id, 'route', {
                        expected_version: item.version, target, comment: comment.trim(),
                    }));
                } catch (failure) {
                    setError(failure instanceof Error ? failure.message : 'Не удалось передать изделие');
                }
            }}>
                <label>Куда передать изделие
                    <select required disabled={thread.busy} value={target} onChange={event => setTarget(event.target.value)}>
                        <option value="">Выберите действие</option>
                        {item.routing_targets.map(option =>
                            <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                </label>
                <label>Решение для журнала производства
                    <textarea required minLength={3} maxLength={1000} rows={2}
                        disabled={thread.busy} value={comment} onChange={event => setComment(event.target.value)} />
                </label>
                <small>Проблема закроется. Работа с изделием №{item.production_unit_id} возобновится на выбранном этапе.</small>
                {error && <span role="alert" className={styles.error}>{error}</span>}
                <button className={styles.primaryButton} type="submit" disabled={thread.busy || !target || comment.trim().length < 3}>
                    Передать изделие
                </button>
            </form>
        </details>
    );
}

export function AdminInboxDetails({ section, id, onClose, onSaved }: {
    section: 'support' | 'problems';
    id: number;
    onClose: () => void;
    onSaved: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const thread = useTicketThread(id, section === 'problems' ? 'production' : 'admin', onSaved);
    const item = thread.data as StaffTicket | undefined;
    useEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);

    return (
        <dialog ref={dialog} className={ui.dialog} aria-labelledby="inbox-dialog-title"
            onCancel={event => { event.preventDefault(); if (!thread.busy) onClose(); }}>
            <header className={ui.header}>
                <div>
                    <small>{section === 'support' ? 'Поддержка' : 'Проблема на производстве'} · №{id}</small>
                    <h2 id="inbox-dialog-title">{item?.subject || 'Обращение'}</h2>
                </div>
                <button type="button" className={styles.iconButton} aria-label="Закрыть" disabled={thread.busy} onClick={onClose}>
                    <PiX />
                </button>
            </header>
            <div className={ui.layout}>
                <div className={ui.conversation}>
                    <TicketConversation id={id} thread={thread} />
                    {item && <Routing thread={thread} item={item} />}
                </div>
                {item && (
                    <aside className={ui.side}>
                        <Context item={item} />
                        <InboxForm thread={thread} item={item} />
                    </aside>
                )}
            </div>
        </dialog>
    );
}
