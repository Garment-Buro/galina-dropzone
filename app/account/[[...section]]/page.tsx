import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { readCustomerView } from "@/lib/customer-navigation";

type Props = { params: Promise<{ section?: string[] }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const view = readCustomerView((await params).section);
  return view ? { title: view.title, robots: { index: false, follow: false } } : {};
}

export default async function AccountPage({ params }: Props) {
  if (!readCustomerView((await params).section)) notFound();
  return null;
}
