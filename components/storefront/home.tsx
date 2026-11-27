import { AboutDrawer } from "./about-drawer";
import { CatalogGrid } from "./catalog-grid";
import { StorefrontHeader } from "./header";
import { StorefrontHero } from "./hero";

export function StorefrontHome({ aboutOpen }: { aboutOpen: boolean }) {
  return (
    <>
      <StorefrontHeader home />
      <main className="dz-shell">
        <StorefrontHero />
        <CatalogGrid />
      </main>
      <AboutDrawer open={aboutOpen} />
    </>
  );
}
