import { StorefrontHome } from "@/components/storefront/home";
import { GarmentBuroHome } from "@/components/storefront/GarmentBuroHome";
import { k52TestOrdersAvailable } from "@/lib/server/k52-preview";

export default function HomePage() {
  return k52TestOrdersAvailable() ? <GarmentBuroHome /> : <StorefrontHome />;
}
