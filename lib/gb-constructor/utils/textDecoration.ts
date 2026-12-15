import type { TextDecoration, UploadedImage } from '../types';

export const TEXT_FONTS = [
    { id: 'manrope', label: 'Manrope', family: 'GB Manrope', weight: 700 },
    { id: 'inter', label: 'Inter', family: 'GB Inter', weight: 800 },
    { id: 'mono', label: 'IBM Plex Mono', family: 'GB IBM Plex Mono', weight: 500 },
    { id: 'serif', label: 'Ponomar', family: 'GB Ponomar', weight: 400 },
] as const;

export const DEFAULT_TEXT_DECORATION: TextDecoration = {
    content: '', fontId: 'manrope', fontSize: 40, color: '#ffffff',
};

export const normalizeTextDecoration = (value: TextDecoration): TextDecoration => ({
    content: value.content.replace(/\r\n?/g, '\n').slice(0, 200).split('\n').slice(0, 6).join('\n').trim(),
    ...(value.editable ? { editable: true, maxLength: Math.min(48, Math.max(1, Math.round(Number(value.maxLength) || 12))) } : {}),
    fontId: TEXT_FONTS.some((font) => font.id === value.fontId) ? value.fontId : 'manrope',
    fontSize: Math.min(120, Math.max(12, Math.round(Number(value.fontSize) || 40))),
    color: /^#[0-9a-f]{6}$/i.test(value.color) ? value.color : '#181818',
});

// The transparent preview travels through the existing decoration pipeline;
// editable text parameters are saved beside it in the customization snapshot.
export const renderTextDecoration = async (input: TextDecoration): Promise<UploadedImage & { text: TextDecoration }> => {
    const text = normalizeTextDecoration(input);
    if (!text.content) throw new Error('Введите текст надписи.');
    if (input.content.split(/\r?\n/).length > 6) throw new Error('Оставьте до шести строк надписи.');
    if (text.editable && (/[\r\n]/.test(text.content) || text.content.length > text.maxLength!)) {
        throw new Error('Сократите пример до выбранного лимита и оставьте одну строку.');
    }
    const font = TEXT_FONTS.find((entry) => entry.id === text.fontId)!;
    const fontStyle = `${font.weight} ${text.fontSize}px "${font.family}"`;
    // A fallback font would give the saved item a different size on the production server.
    const loaded = await document.fonts.load(fontStyle, text.content).catch(() => []);
    if (!loaded.length) throw new Error('Не удалось загрузить шрифт. Проверьте соединение и повторите попытку.');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не удалось создать надпись. Попробуйте ещё раз.');
    context.font = fontStyle;
    const lines = text.content.split('\n');
    const padding = Math.ceil(text.fontSize * 0.25);
    const width = Math.ceil(Math.max(...lines.map((line) => context.measureText(line).width))) + padding * 2;
    const lineHeight = text.fontSize * 1.3;
    const height = Math.ceil(lineHeight * lines.length) + padding * 2;
    // Check the logical size as well as the raster size: the saved snapshot
    // accepts at most 4096 units and a smaller PNG alone would still fail.
    if (width > 4096) throw new Error('Сократите строку или уменьшите размер шрифта.');
    // Bound both raster dimensions and memory, including long pasted strings.
    const density = Math.min(4, 4096 / Math.max(width, height));
    canvas.width = Math.ceil(width * density);
    canvas.height = Math.ceil(height * density);
    context.scale(density, density);
    context.font = fontStyle;
    context.fillStyle = text.color;
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    lines.forEach((line, index) => context.fillText(line, width / 2, padding + text.fontSize + lineHeight * index));
    return { src: canvas.toDataURL('image/png'), width, height, text };
};
