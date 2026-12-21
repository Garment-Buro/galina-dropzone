import type { SVGProps } from "react";

const icons = {
  back: {
    width: 30, height: 30, weight: 1,
    graphic: (
      <>
        <rect width="30" height="30" rx="10" fill="white" fillOpacity=".55" stroke="none" />
        <path d="M15 21 8 15l7-6M8 15h14" />
      </>
    ),
  },
  size: {
    width: 16, height: 11, weight: 1,
    graphic: (
      <>
        <path d="M.5 2h15M.5 9h15" />
        <ellipse cx="9.875" cy="2" rx="1.875" ry="2" fill="currentColor" stroke="none" />
        <ellipse cx="6.125" cy="9" rx="1.875" ry="2" fill="currentColor" stroke="none" />
      </>
    ),
  },
  color: {
    width: 14, height: 14, weight: 1.5,
    graphic: <circle cx="7" cy="7" r="6.25" />,
  },
  plus: {
    width: 14, height: 14, weight: 1.05,
    graphic: <path d="M2.91667 7h8.16666M7 2.91667v8.16666" />,
  },
  minus: {
    width: 14, height: 14, weight: 1.05,
    graphic: <path d="M2.91667 7h8.16666" />,
  },
  bag: {
    width: 20, height: 20, weight: 1.5,
    graphic: <path d="M4.16667 5.83333H15.8333L17.5 17.5H2.5L4.16667 5.83333ZM7.5 7.5V4.16667a2.5 2.5 0 0 1 5 0V7.5" />,
  },
  wardrobe: {
    width: 20, height: 20, weight: 1.4,
    graphic: (
      <>
        <rect x="3" y="2.5" width="14" height="14" rx="1.5" />
        <path d="M10 2.5v14M7.5 8.5v2M12.5 8.5v2M5 16.5v1.5m10-1.5v1.5" />
      </>
    ),
  },
  "inscription-plus": {
    width: 10.5, height: 10.5, weight: 1.5,
    graphic: <path d="M.75 5.25h9M5.25 .75v9" />,
  },
  "catalog-plus": {
    width: 45, height: 41, weight: 0,
    graphic: <path d="M18.6818 41V0H26.3182V41H18.6818ZM0 23.9788V17.0212H45V23.9788H0Z" fill="currentColor" />,
  },
} as const;

type StorefrontIconProps = Omit<SVGProps<SVGSVGElement>, "children" | "name" | "viewBox"> & {
  name: keyof typeof icons;
};

export function StorefrontIcon({ name, ...props }: StorefrontIconProps) {
  const { width, height, weight, graphic } = icons[name];

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {graphic}
    </svg>
  );
}
