import { ArrowRight, Bookmark, History, Package, Shirt, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import styles from "./customer.module.css";

const icons = {
  orders: Package,
  history: History,
  wardrobe: Shirt,
  purchases: ShoppingBag,
  configuration: Bookmark,
};

export function CustomerEmpty({ variant, title, description, action }: {
  variant: keyof typeof icons;
  title: string;
  description: string;
  action?: { href: string; label: string };
}) {
  const heading = useId();
  const Icon = icons[variant];

  return (
    <section className={styles.emptyState} aria-labelledby={heading}>
      <span className={styles.emptyIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.emptyCopy}>
        <h2 id={heading}>{title}</h2>
        <p>{description}</p>
      </div>
      {action && (
        <Button size="lg" className={styles.emptyAction} render={<Link href={action.href} />}>
          {action.label} <ArrowRight aria-hidden="true" />
        </Button>
      )}
    </section>
  );
}
