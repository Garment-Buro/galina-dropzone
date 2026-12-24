import { notFound } from "next/navigation";
import { GarmentBuroHome } from "@/components/storefront/GarmentBuroHome";
import { k52TestOrdersAvailable } from "@/lib/server/k52-preview";
export const metadata = {title:"Garment Buro"};
export const dynamic = "force-dynamic";
export default function Page(){if(!k52TestOrdersAvailable()) notFound();return <GarmentBuroHome/>;}
