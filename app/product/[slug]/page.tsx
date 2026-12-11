import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { StorefrontHeader } from "@/components/storefront/header";
import { ProductDetail, type LinkTracking } from "@/components/storefront/product-detail";
import { productBatch } from "@/lib/server/batches";
import { getPublicProduct } from "@/lib/server/products";

export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function queryValue(value: string | string[] | undefined) {
  return typeof value === "string" ? value : value?.[0];
}

function utmValue(value: string | string[] | undefined) {
  return queryValue(value)?.trim().slice(0, 80);
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const product = getPublicProduct(slug);
  return product ? { title: product.name, description: product.description } : {};
}

export default async function ProductPage({ params, searchParams }: PageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const product = getPublicProduct(slug);
  if (!product) notFound();

  const ref = queryValue(query.ref);
  const saved = queryValue(query.saved);
  const tracking: LinkTracking = {
    ref: ref && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ref)
      ? ref
      : undefined,
    utm_source: utmValue(query.utm_source),
    utm_medium: utmValue(query.utm_medium),
    utm_campaign: utmValue(query.utm_campaign),
  };

  return (
    <>
      <div className="hidden md:block"><StorefrontHeader /></div>
      <ProductDetail
        key={JSON.stringify([slug, tracking, query.focus, saved])}
        product={product}
        batch={productBatch(product.modelId)}
        tracking={tracking}
        focusInscription={queryValue(query.focus) === "inscription"}
        savedId={saved && /^[a-f0-9-]{36}$/i.test(saved) ? saved : undefined}
      />
    </>
  );
}
