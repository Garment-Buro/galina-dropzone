export interface EditorModelOption {
    id: number;
    name: string;
    is_active: boolean;
}
export interface EditorModel extends EditorModelOption {
    sizes: EditorSize[];
}
export interface EditorSize {
    id: number;
    code: string;
    is_active: boolean;
}
export interface EditorFabric extends EditorModelOption {
    color_name: string;
    color_hex: string | null;
}
export interface EditorOptionPage<T> {
    items: T[];
    next_cursor: number | null;
}
export interface EditorQuery {
    query?: string;
    cursor?: string | null;
    limit?: number;
    model_id?: number;
}
