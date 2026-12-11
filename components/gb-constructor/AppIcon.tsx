import type { SVGProps } from "react";

export type AppIconName =
    | "arrow-left"
    | "arrow-up-right"
    | "arrow-up"
    | "back"
    | "catalog-back"
    | "chat"
    | "check"
    | "chevron-down"
    | "chevron-up"
    | "clock"
    | "close"
    | "copy"
    | "credit-card"
    | "customer"
    | "delete"
    | "discount-lock"
    | "expand"
    | "heart"
    | "heart-outline"
    | "info"
    | "map-pin"
    | "plus"
    | "rotate"
    | "search"
    | "share"
    | "size-filter"
    | "sort-arrow"
    | "spinner";

type AppIconProps = Omit<SVGProps<SVGSVGElement>, "children"> & {
    name: AppIconName;
    title?: string;
};

const ICON_VIEW_BOX: Record<AppIconName, string> = {
    "arrow-left": "0 0 24 24",
    "arrow-up-right": "0 0 10 10",
    "arrow-up": "0 0 8 7",
    back: "0 0 25 21",
    "catalog-back": "0 0 15.2593 13",
    chat: "0 0 19 19",
    check: "0 0 24 24",
    "chevron-down": "0 0 24 24",
    "chevron-up": "0 0 12 10",
    clock: "0 0 36 36",
    close: "0 0 16 16",
    copy: "0 0 24 24",
    "credit-card": "0 0 24 24",
    customer: "0 0 11 16",
    delete: "0 0 16 18",
    "discount-lock": "0 0 11 15",
    expand: "0 0 9 9",
    info: "0 0 15 15",
    heart: "0 0 12 12",
    "heart-outline": "0 0 12 12",
    "map-pin": "0 0 10 12",
    plus: "0 0 17 17",
    rotate: "0 0 24 24",
    search: "0 0 12 12",
    share: "0 0 17 17",
    "size-filter": "0 0 16 11",
    "sort-arrow": "0 0 8.57895 11.7368",
    spinner: "0 0 24 24",
};

/** Line icons inherit this width from the <svg>; pass strokeWidth to change it. */
const ICON_STROKE_WIDTH: Partial<Record<AppIconName, number>> = {
    "arrow-left": 2,
    chat: 1.7,
    check: 2,
    "chevron-down": 2,
    clock: 2.5,
    close: 1.2,
    copy: 2,
    "credit-card": 2,
    rotate: 2,
};

const IconPath = ({ name }: { name: AppIconName }) => {
    switch (name) {
        case "arrow-left":
            return <path d="M19 12H5m0 0 7 7m-7-7 7-7" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "arrow-up-right":
            return <path d="M2 8 8 2M3 2h5v5" stroke="currentColor" strokeWidth="1.4" />;
        case "chat":
            return <path d="M4.1 3.5h10.8c1.1 0 2 .9 2 2v6.3c0 1.1-.9 2-2 2H8.2l-3.8 2.4v-2.4h-.3c-1.1 0-2-.9-2-2V5.5c0-1.1.9-2 2-2Z" stroke="currentColor" strokeLinejoin="round" />;
        case "check":
            return <path d="m5 12.5 4.1 4.1L19 6.8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "chevron-down":
            return <path d="m6 9 6 6 6-6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "clock":
            return (
                <>
                    <circle cx="18" cy="18" r="14" stroke="currentColor" />
                    <path d="M18 9v9l6 4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
                </>
            );
        case "close":
            return <path d="m12 4-8 8m0-8 8 8" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "copy":
            return (
                <>
                    <rect x="8" y="8" width="11" height="11" rx="2" stroke="currentColor" />
                    <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" stroke="currentColor" strokeLinecap="round" />
                </>
            );
        case "credit-card":
            return (
                <>
                    <rect x="3" y="6" width="18" height="13" rx="2" stroke="currentColor" />
                    <path d="M3 10h17.5M7 15h2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
                </>
            );
        case "heart":
            return <><path d="M9.15 8.71233C8.4 9.53425 7.35 10.6301 6 12C4.575 10.6027 3.5 9.49315 2.775 8.67123C2.05 7.84932 1.475 7.16438 1.05 6.61644C0.65 6.06849 0.375 5.57534 0.225 5.13699C0.0750001 4.69863 0 4.19178 0 3.61644C0 2.63014 0.325 1.78082 0.975 1.06849C1.625 0.356164 2.4 0 3.3 0C3.85 0 4.3625 0.116439 4.8375 0.349315C5.3125 0.582192 5.7 0.90411 6 1.31507C6.3 0.90411 6.69375 0.582192 7.18125 0.349315C7.66875 0.116439 8.175 0 8.7 0C9.6 0 10.375 0.356164 11.025 1.06849C11.675 1.78082 12 2.63014 12 3.61644C12 4.16438 11.9188 4.67123 11.7563 5.13699C11.5938 5.60274 11.3125 6.10959 10.9125 6.65753C10.4875 7.20548 9.9 7.89041 9.15 8.71233Z" fill="currentColor" /></>;
        case "heart-outline":
            return <><path d="M8.7002 0.5C9.44853 0.50005 10.0925 0.788708 10.6553 1.40527C11.2191 2.02314 11.5 2.75157 11.5 3.61621C11.5 4.11425 11.4263 4.56538 11.2842 4.97266C11.1427 5.378 10.8896 5.84063 10.5088 6.3623C10.0959 6.89362 9.52075 7.56352 8.78027 8.375C8.10257 9.11768 7.17369 10.0882 5.99414 11.29C4.74982 10.0613 3.8024 9.07995 3.15039 8.34082C2.43149 7.52582 1.86575 6.8508 1.4502 6.31543C1.06998 5.79377 0.825905 5.34843 0.698242 4.97559C0.569787 4.60019 0.5 4.14926 0.5 3.61621C0.500049 2.75157 0.780927 2.02314 1.34473 1.40527C1.90748 0.788708 2.55147 0.50005 3.2998 0.5C3.77649 0.5 4.21354 0.600017 4.61719 0.797852C5.02234 0.996483 5.34547 1.26756 5.5957 1.61035L6 2.16309L6.4043 1.61035C6.65235 1.27055 6.97914 1.00021 7.39648 0.800781C7.8187 0.599089 8.25198 0.5 8.7002 0.5Z" stroke="currentColor" /></>;
        case "plus":
            return <><path d="M8.49467 1V16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><path d="M1 8.50533L16 8.50533" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></>;
        case "share":
            return <><path d="M7.4375 12.75V4.09063L4.675 6.85313L3.1875 5.3125L8.5 0L13.8125 5.3125L12.325 6.85313L9.5625 4.09063V12.75H7.4375ZM2.125 17C1.54062 17 1.04036 16.7919 0.624219 16.3758C0.208073 15.9596 0 15.4594 0 14.875V11.6875H2.125V14.875H14.875V11.6875H17V14.875C17 15.4594 16.7919 15.9596 16.3758 16.3758C15.9596 16.7919 15.4594 17 14.875 17H2.125Z" fill="currentColor" /></>;
        case "sort-arrow":
            return <><path d="M4.28947 11.2368L4.28947 0.5" stroke="currentColor" strokeLinecap="round" /><path d="M0.5 4.28947L4.28947 0.5L8.07895 4.28947" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" /></>;
        case "rotate":
            return (
                <>
                    <path d="M19 8a7 7 0 1 0 1 5" stroke="currentColor" strokeLinecap="round" />
                    <path d="M19 4v4h-4" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
                </>
            );
        case "search":
            return (
                <>
                    <circle cx="5" cy="5" r="3.65" stroke="currentColor" strokeWidth="1.35" />
                    <path d="m7.7 7.7 2.8 2.8" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
                </>
            );
        case "spinner":
            return (
                <>
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" opacity=".25" />
                    <path d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4Zm2 5.291A7.962 7.962 0 0 1 4 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647Z" fill="currentColor" opacity=".75" />
                </>
            );
        case "arrow-up":
            return <path d="M7.5 6.5 4 .5.5 6.5" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "back":
            return (
                <>
                    <path d="M11.857 1 1 10.5 11.857 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M1 10.5h22.167" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </>
            );
        case "catalog-back":
            return <path d="M7.62963 12.5 0.5 6.5 7.62963 0.5M0.5 6.5h14.2593" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "chevron-up":
            return <path d="M.5 9.5 6 .5l5.5 9" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />;
        case "customer":
            return (
                <>
                    <circle cx="5.5" cy="2.5" r="2" fill="none" stroke="currentColor" />
                    <path d="M.5 11c0-2.76 2.24-5 5-5s5 2.24 5 5" fill="none" stroke="currentColor" strokeLinejoin="round" />
                </>
            );
        case "delete":
            return <path d="M5.4 13.5 8 10.9l2.6 2.6 1.4-1.4-2.6-2.6L12 6.9l-1.4-1.4L8 8.1 5.4 5.5 4 6.9l2.6 2.6L4 12.1l1.4 1.4ZM3 18c-.55 0-1.02-.196-1.413-.588A1.926 1.926 0 0 1 1 16V3H0V1h5V0h6v1h5v2h-1v13c0 .55-.196 1.02-.588 1.412A1.926 1.926 0 0 1 13 18H3Zm10-15H3v13h10V3Z" fill="currentColor" />;
        case "discount-lock":
            return <path d="M1.375 15A1.36 1.36 0 0 1 0 13.571V6.43A1.36 1.36 0 0 1 1.375 5h.688V3.571C2.063 1.59 3.6 0 5.5 0s3.438 1.59 3.438 3.571V5h.687A1.36 1.36 0 0 1 11 6.429v7.142A1.36 1.36 0 0 1 9.625 15h-8.25Zm0-1.429h8.25V6.43h-8.25v7.142ZM5.5 11.43c.76 0 1.375-.64 1.375-1.429S6.26 8.571 5.5 8.571 4.125 9.211 4.125 10s.616 1.429 1.375 1.429ZM3.438 5h4.124V3.571c0-1.19-.923-2.142-2.062-2.142s-2.063.952-2.063 2.142V5Z" fill="currentColor" />;
        case "expand":
            return (
                <>
                    <path d="M6.1.5h2.4v2.4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M.5 6.1v2.4h2.4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" />
                </>
            );
        case "info":
            return (
                <>
                    <path d="M6.633 5.13v-.95H7.71v.95H6.633Zm0 4.87V5.724H7.71V10H6.633Z" fill="currentColor" />
                    <circle cx="7.166" cy="7.166" r="6.677" fill="none" stroke="currentColor" strokeWidth=".977" />
                </>
            );
        case "map-pin":
            return <path d="M5.883 5.648A1.17 1.17 0 0 0 6.25 4.8c0-.33-.122-.613-.367-.848A1.24 1.24 0 0 0 5 3.6c-.344 0-.638.118-.883.352A1.17 1.17 0 0 0 3.75 4.8c0 .33.122.613.367.848C4.362 5.883 4.656 6 5 6s.638-.117.883-.352ZM5 10.41c1.27-1.12 2.214-2.138 2.828-3.053.615-.915.922-1.727.922-2.437 0-1.09-.362-1.983-1.086-2.678C6.94 1.547 6.052 1.2 5 1.2s-1.94.347-2.664 1.042C1.612 2.937 1.25 3.83 1.25 4.92c0 .71.307 1.522.922 2.437C2.786 8.272 3.73 9.29 5 10.41ZM5 12C3.323 10.63 2.07 9.358 1.242 8.183.414 7.008 0 5.92 0 4.92c0-1.5.503-2.695 1.508-3.585C2.513.445 3.677 0 5 0s2.487.445 3.492 1.335C9.497 2.225 10 3.42 10 4.92c0 1-.414 2.088-1.242 3.263C7.93 9.358 6.677 10.63 5 12Z" fill="currentColor" />;
        case "size-filter":
            return (
                <>
                    <path d="M.5 2h15M.5 9h15" fill="none" stroke="currentColor" strokeLinecap="round" />
                    <circle cx="9.875" cy="2" r="1.375" fill="currentColor" stroke="currentColor" />
                    <circle cx="6.125" cy="9" r="1.375" fill="currentColor" stroke="currentColor" />
                </>
            );
    }
};

/**
 * Project icons as components: they take the text color (currentColor), need no
 * extra request and can be sized and recolored with CSS. Illustrations and logos
 * stay as files in public/.
 */
export function AppIcon({ name, title, color, ...props }: AppIconProps) {
    return (
        <svg
            strokeWidth={ICON_STROKE_WIDTH[name]}
            viewBox={ICON_VIEW_BOX[name]}
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            {...props}
            color={color ?? "currentColor"}
            focusable="false"
            aria-hidden={title ? undefined : true}
            role={title ? "img" : undefined}
        >
            {title && <title>{title}</title>}
            <IconPath name={name} />
        </svg>
    );
}
