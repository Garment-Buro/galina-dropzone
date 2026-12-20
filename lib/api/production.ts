import { request, requestJson, requestReadJson } from './http';
import type { QaCutView, QaPackageBinding, QaReviewDecision } from '@/lib/production/qa-cut-types';
import type {
    AdminEmployeeCodeResponse,
    AdminEmployeeWrite,
    AdminInboxItem,
} from '@/lib/production/adminTypes';
import type { Command, Employee, Project, ProductionBagLabel, Queue } from '@/lib/production/types';

const headers = (token: string): Record<string, string> =>
    token ? { Authorization: `Bearer ${token}` } : {};
const json = (method: string, body: unknown): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
});
export const productionApi = {
    qaCut: (token:string,projectId:number,unitId:number,body?:QaPackageBinding&{checksConfirmed:true;reviewId:string},key?:string) =>
        requestJson<QaCutView>(`/production/projects/${projectId}/qa-cut/${unitId}?station=cut`,body ? {
            ...json('POST',body), headers:{ ...headers(token),'Content-Type':'application/json','Idempotency-Key':key ?? '' },cache:'no-store',
        } : { headers:headers(token),cache:'no-store' }),
    qaK52Review: (token:string,projectId:number,unitId:number,body?:(QaPackageBinding&({decision:Extract<QaReviewDecision,"approve">;checked:true}|{decision:Extract<QaReviewDecision,"return">;reason:string})),key?:string) =>
        requestJson<QaCutView>(`/production/projects/${projectId}/qa-k52-review/${unitId}?station=tech`,body ? {
            ...json('POST',body), headers:{ ...headers(token),'Content-Type':'application/json','Idempotency-Key':key ?? '' },cache:'no-store',
        } : { headers:headers(token),cache:'no-store' }),
    resolveOrder: (token: string, id: number) =>
        requestJson<{ project_id: number }>(
            `/production/orders/${id}/project`,
            {
                headers: headers(token),
                cache: 'no-store',
            },
        ),
    me: (token: string, signal?: AbortSignal) =>
        requestJson<Employee>('/production/me', {
            headers: headers(token),
            cache: 'no-store',
            signal,
        }),
    queue: (token: string, cursor?: number, signal?: AbortSignal) =>
        requestJson<Queue>(
            `/production/projects${cursor ? `?cursor=${cursor}` : ''}`,
            { headers: headers(token), cache: 'no-store', signal },
        ),
    project: (token: string, id: number, signal?: AbortSignal, station?: string) =>
        requestJson<Project>(`/production/projects/${id}${station ? `?station=${station}` : ''}`, {
            headers: headers(token),
            cache: 'no-store',
            signal,
        }),
    command: (
        token: string,
        id: number,
        version: number,
        key: string,
        command: Command,
        station?: string,
    ) =>
        requestJson<{ version: number }>(
            `/production/projects/${id}/commands${station ? `?station=${station}` : ''}`,
            {
                method: 'POST',
                headers: {
                    ...headers(token),
                    'Content-Type': 'application/json',
                    'Idempotency-Key': key,
                },
                body: JSON.stringify({ ...command, expected_version: version }),
            },
        ),
    upload: (token: string, id: number, slot: number, file: File) => {
        const body = new FormData();
        body.append('file', file);
        return requestJson<{
            attachment_id: number;
            checksum_sha256: string;
            size_bytes: number;
            content_type: string;
        }>(`/production/units/${id}/files?slot=${slot}`, {
            method: 'POST',
            headers: headers(token),
            body,
        });
    },
    download: (
        token: string,
        id: number,
        station?: string,
        inline = false,
    ) =>
        requestJson<{ url: string; filename: string }>(
            `/production/files/${id}/download?${new URLSearchParams({
                ...(station ? { station } : {}),
                ...(inline ? { inline: 'true' } : {}),
            })}`,
            { headers: headers(token), cache: 'no-store' },
        ),
    cdekWaybill: async (token: string, id: number) => {
        const response = await request(
            `/production/projects/${id}/cdek-waybill?station=packing`,
            { method: 'POST', headers: headers(token) },
        );
        return response.blob();
    },
};

/** Staff session cookie; cross-tab coordination stays in the auth store. */
export const productionSessionApi = {
    current: () => requestReadJson<Employee>('/production/me', { cache: 'no-store' }),
    login: (code: string) => requestJson('/production/auth/login', json('POST', { code })),
    logout: () => requestJson('/production/auth/logout', { method: 'POST' }),
};

/** Public bag label behind a QR code; needs no staff session. */
export const getProductionLabel = (token: string, signal?: AbortSignal) =>
    requestJson<ProductionBagLabel>(`/production/labels/${token}`, { cache: 'no-store', signal });

/** CRM administration. Callers run these inside `runAuthenticated`. */
export const productionAdminApi = {
    read: <T>(path: string, signal?: AbortSignal) =>
        requestJson<T>(`/production/admin/${path}`, { cache: 'no-store', signal }),
    updateInboxItem: (section: string, id: number, body: unknown) =>
        requestJson<AdminInboxItem>(`/production/admin/${section}/${id}`, json('PATCH', body)),
    reviewPayout: (id: number, body: unknown) =>
        requestJson(`/production/admin/payouts/${id}/review`, json('POST', body)),
    saveEmployee: (id: number | null, body: AdminEmployeeWrite) =>
        requestJson<AdminEmployeeCodeResponse>(
            id ? `/production/admin/employees/${id}` : '/production/admin/employees',
            json(id ? 'PUT' : 'POST', body),
        ),
    issueEmployeeCode: (id: number) =>
        requestJson<AdminEmployeeCodeResponse>(`/production/admin/employees/${id}/code`, { method: 'POST' }),
};
