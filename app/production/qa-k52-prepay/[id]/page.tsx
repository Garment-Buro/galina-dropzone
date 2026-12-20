import { notFound } from "next/navigation";
import { z } from "zod";
import { QaK52PrepayPage } from "@/components/production/QaK52PrepayPage";
import { qaPrepayEnabled } from "@/lib/server/production/qa-prepay";

export const dynamic="force-dynamic";
export const metadata={title:"Учебная проверка К52 до оплаты",robots:{index:false,follow:false}};

export default async function Page({params}:{params:Promise<{id:string}>}){
  const id=z.uuid().safeParse((await params).id).data;
  if(!qaPrepayEnabled() || !id) notFound();
  return <QaK52PrepayPage id={id}/>;
}

