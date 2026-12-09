import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import styles from "./skeleton.module.css";

export function Skeleton({ className, ...props }: ComponentProps<"span">) {
  return <span {...props} aria-hidden="true" className={cn(styles.skeleton, className)} />;
}
