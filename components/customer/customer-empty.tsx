import { ArrowRight, Bookmark, ChevronRight, History, Package, Shirt, ShoppingBag } from "lucide-react";
import { ProductLink } from "@/components/storefront/product-link";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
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
  action?: { href: string; label: string; variant?: "secondary" };
}) {
  const heading = useId();
  const Icon = icons[variant];
  const secondary = action?.variant === "secondary";
  const ActionIcon = secondary ? ChevronRight : ArrowRight;

  return (
    <section className={styles.emptyState} aria-labelledby={heading}>
      <span className={styles.emptyIcon} aria-hidden="true"><Icon /></span>
      <div className={styles.emptyCopy}>
        <h2 id={heading}>{title}</h2>
        <p>{description}</p>
      </div>
      {action && (
        <Button size="lg" variant={action.variant} className={cn(styles.emptyAction, secondary && styles.emptyActionSecondary)}
          render={<ProductLink href={action.href} />}
        >
          {action.label} <ActionIcon aria-hidden="true" />
        </Button>
      )}
    </section>
  );
}
