import { ApiError, requestReadJson } from './http.ts';
import { PageCursorExpiredError } from '../catalog/pagedResource.ts';
import { readCategoryPage } from '../production/categoryDirectory.ts';
import { readPatternFiles, readPatternModels } from '../production/patternDirectory.ts';
import {
    isReferenceChoice,
    isReferenceId,
    readFabricPage,
    readModelDetail,
    readModelPage,
    readReferencePage,
    readRequirementPage,
    referenceSearch,
    type DirectoryQuery,
    type ReferenceChoice,
    type ReferenceKind,
} from '../production/referenceDirectory.ts';
import {
    readAccessoryCategoryPage,
    readAccessoryPage,
    readAccessoryRequirementPage,
    readBoxPage,
    readPackagingRulePage,
} from '../production/stockDirectory.ts';
import { readTechCardPage, readTechCardSource } from '../production/techDirectory.ts';

/** CRM assortment directories: paged reads validated by lib/production readers. */
const root = '/production/admin/assortment';

export async function requestDirectoryPage<T>(
    kind: string,
    query: DirectoryQuery,
    read: (value: unknown) => T,
    signal: AbortSignal,
) {
    try {
        return read(
            await requestReadJson<unknown>(
                `${root}/directory/${kind}?${referenceSearch(query)}`,
                { signal, cache: 'no-store' },
            ),
        );
    } catch (error) {
        if (
            error instanceof ApiError &&
            error.status === 422 &&
            error.code === 'invalid_cursor'
        )
            throw new PageCursorExpiredError();
        throw error;
    }
}
export const requestModelPage = (query: DirectoryQuery, signal: AbortSignal) =>
    requestDirectoryPage('models', query, readModelPage, signal);
export const requestFabricPage = (query: DirectoryQuery, signal: AbortSignal) =>
    requestDirectoryPage('fabrics', query, readFabricPage, signal);
export const requestRequirementPage = (
    query: DirectoryQuery,
    signal: AbortSignal,
) =>
    requestDirectoryPage(
        'fabric-requirements',
        query,
        readRequirementPage,
        signal,
    );
export const requestModelDetail = async (
    modelId: number,
    signal: AbortSignal,
) => {
    const model = readModelDetail(
        await requestReadJson<unknown>(`${root}/models/${modelId}`, {
            signal,
            cache: 'no-store',
        }),
    );
    if (model.id !== modelId) throw new Error('Сервер вернул другую модель. Повторите загрузку.');
    return model;
};
export const requestReferenceChoice = async (
    kind: ReferenceKind,
    value: number,
    signal: AbortSignal,
) => {
    const rows = await requestReadJson<ReferenceChoice[]>(
        `${root}/directory/selected?kind=${kind}&ids=${value}`,
        { signal, cache: 'no-store' },
    );
    if (
        !Array.isArray(rows) ||
        rows.length > 1 ||
        rows.some(
            (row) =>
                !isReferenceChoice(row) ||
                row.id !== value ||
                (kind === 'boxes' && !isReferenceId(row.max_items)),
        )
    )
        throw new Error('Не удалось прочитать выбранную запись.');
    return rows[0] ?? null;
};
export const requestModelCategories = (query: DirectoryQuery, signal: AbortSignal) => requestDirectoryPage('categories/model-categories', query, readCategoryPage, signal);
export const requestProductCategories = (query: DirectoryQuery, signal: AbortSignal) => requestDirectoryPage('categories/product-categories', query, readCategoryPage, signal);
export const requestAccessoryPage = (
    query: DirectoryQuery,
    signal: AbortSignal,
) => requestDirectoryPage('accessories', query, readAccessoryPage, signal);
export const requestBoxPage = (query: DirectoryQuery, signal: AbortSignal) =>
    requestDirectoryPage('boxes', query, readBoxPage, signal);
export const requestAccessoryCategoryPage = (
    query: DirectoryQuery,
    signal: AbortSignal,
) =>
    requestDirectoryPage(
        'accessory-categories',
        query,
        readAccessoryCategoryPage,
        signal,
    );
export const requestAccessoryRequirementPage = (
    query: DirectoryQuery,
    signal: AbortSignal,
) =>
    requestDirectoryPage(
        'accessory-requirements',
        query,
        readAccessoryRequirementPage,
        signal,
    );
export const requestPackagingRulePage = (
    query: DirectoryQuery,
    signal: AbortSignal,
) =>
    requestDirectoryPage(
        'packaging-rules',
        query,
        readPackagingRulePage,
        signal,
    );
export const requestTechCardPage = (
    query: DirectoryQuery,
    signal: AbortSignal,
) => requestDirectoryPage('tech-cards', query, readTechCardPage, signal);
export const requestTechCardModels = (
    query: DirectoryQuery,
    signal: AbortSignal,
) =>
    requestDirectoryPage(
        'tech-card-models',
        query,
        (value) => readReferencePage<ReferenceChoice>(value, isReferenceChoice),
        signal,
    );
export const requestTechCardSource = async (id: number, signal: AbortSignal) =>
    readTechCardSource(
        await requestReadJson<unknown>(
            `/production/admin/assortment/tech-cards/${id}/revision-source`,
            { signal, cache: 'no-store' },
        ),
        id,
    );
export const requestPatternModels = (
    query: DirectoryQuery,
    signal: AbortSignal,
) => requestDirectoryPage('pattern-models', query, readPatternModels, signal);
export const requestPatternFiles = (
    query: DirectoryQuery,
    signal: AbortSignal,
) => requestDirectoryPage('patterns', query, readPatternFiles, signal);
export const requestPatternSizes = (
    query: DirectoryQuery,
    signal: AbortSignal,
) =>
    requestDirectoryPage(
        'pattern-sizes',
        query,
        (value) => readReferencePage<ReferenceChoice>(value, isReferenceChoice),
        signal,
    );
