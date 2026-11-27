import { StorefrontHome } from "@/components/storefront/home";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ about?: string | string[] }>;
}) {
  const { about } = await searchParams;
  return <StorefrontHome aboutOpen={about === "1"} />;
}
