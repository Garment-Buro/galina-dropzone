import { permanentRedirect } from "next/navigation";
import { routes } from "@/lib/contracts";

export default function CatalogPage() {
  permanentRedirect(routes.catalog);
}
