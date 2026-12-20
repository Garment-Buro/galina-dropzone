import { isK52QaAxis, k52QaAxes, type K52Axis } from "./k52-dimensions";

export type K52PatternIssue =
    | { code: "range" | "unsupported"; axis: K52Axis }
    | { code: "invalid" | "unavailable" | "stale" | "seam" | "geometry" };

const statuses: Record<K52PatternIssue["code"], number> = {
    range: 400, unsupported: 400, invalid: 400, unavailable: 503, stale: 409, seam: 422, geometry: 422,
};
const fields: Record<K52Axis, string> = {
    lengthMm: "Длина вещи", widthMm: "Ширина вещи", sleeveMm: "Длина рукава",
    bicepMm: "Ширина рукава", hemMm: "Ширина по низу",
};

export function k52IssueMessage(issue: K52PatternIssue) {
    switch (issue.code) {
        case "range": {
            const limit = k52QaAxes[issue.axis].limit;
            const cm = String(limit / 10).replace(".", ",");
            return `${fields[issue.axis]}: допустимая прибавка от −${cm} до +${cm} см.`;
        }
        case "unsupported": return `${fields[issue.axis]} доступна только на учебном стенде.`;
        case "invalid": return "Проверьте параметры запроса лекал.";
        case "unavailable": return "Сервис лекал временно недоступен. Повторите расчёт.";
        case "stale": return "Расчёт устарел. Повторите расчёт для выбранных мерок.";
        case "seam": return "Сопряжение швов не прошло цифровую проверку. Измените одну мерку или вернитесь к проверенным.";
        case "geometry": return "Геометрия лекал для этих мерок не подтверждена. Измените одну мерку или вернитесь к проверенным.";
    }
}

export function parseK52PatternIssue(status: number, raw: unknown): K52PatternIssue {
    const body = typeof raw === "object" && raw !== null ? raw as Record<string, unknown> : {};
    const issue = typeof body.issue === "object" && body.issue !== null ? body.issue as Record<string, unknown> : {};
    if (status === 400 && (issue.code === "range" || issue.code === "unsupported") &&
        typeof issue.axis === "string" && Object.hasOwn(k52QaAxes, issue.axis)) {
        const axis = issue.axis as K52Axis;
        if (issue.code === "range" || isK52QaAxis(axis)) return { code: issue.code, axis };
    }
    if (status === 422) return { code: issue.code === "seam" ? "seam" : "geometry" };
    if (status === 409) return { code: "stale" };
    if (status === 400) return { code: "invalid" };
    return { code: "unavailable" };
}

export function k52IssueResponse(issue: K52PatternIssue) {
    return Response.json({ error: k52IssueMessage(issue), issue }, {
        status: statuses[issue.code], headers: { "Cache-Control": "no-store" },
    });
}
