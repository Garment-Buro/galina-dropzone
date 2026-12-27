import { ArrowRight } from "lucide-react";
import Link from "next/link";
import type { Ref } from "react";
import { Button } from "@/components/ui/button";
import { routes } from "@/lib/contracts";
import styles from "./catalog-invitation.module.css";

export function CatalogInvitation({ title, description, action, actionRef }: {
  title: string;
  description: string;
  action: string;
  actionRef?: Ref<HTMLAnchorElement>;
}) {
  return (
    <div className={styles.emptyCart}>
      <div className={styles.emptyCopy}>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
      <Button className={styles.emptyAction} render={<Link href={routes.catalog} ref={actionRef} />}>
        {action} <ArrowRight aria-hidden="true" />
      </Button>
    </div>
  );
}
