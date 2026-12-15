import { PartnerItemRelease } from "@/components/partner/item-release";

export const metadata = { title:"Карточка вещи",robots:{index:false,follow:false} };

export default async function Page({params}:{params:Promise<{id:string}>}) {
  return <PartnerItemRelease id={(await params).id} />;
}
