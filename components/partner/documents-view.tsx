"use client";

import { Download, FileText, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ActionRowContent, ProfileSection } from "@/components/ui/profile-ui";
import profile from "@/components/ui/profile.module.css";
import { Skeleton } from "@/components/ui/skeleton";
import { routes } from "@/lib/contracts";
import { documents, formatDocumentDate, partnerDocumentPdfPath, type ProfileDocument } from "@/lib/partner-documents";
import { CabinetLink } from "./cabinet-link";
import { CabinetPanel } from "./cabinet-shell";
import { DemoDocument } from "./partner-ui";
import styles from "./documents.module.css";

function DocumentDate({ date }: { date: string }) {
  return <time dateTime={date}>{formatDocumentDate(date)}</time>;
}

export function PartnerDocumentsView({ entries }: { entries: ProfileDocument[] }) {
  const groups = [
    { title: "Принятые документы", icon: FileText, rows: entries.filter(({ acceptedAt }) => acceptedAt) },
    { title: "Политики", icon: ShieldCheck, rows: entries.filter(({ acceptedAt }) => !acceptedAt) },
  ];

  return (
    <nav className={profile.layout} aria-label="Список документов">
      {groups.map(({ title, icon, rows }) => rows.length > 0 && (
        <ProfileSection key={title} title={title}>
          <ul className={styles.rows}>
            {rows.map(({ id, createdAt }) => (
              <li key={id}>
                <CabinetLink className={profile.actionRow} href={`${routes.partnerDocuments}?document=${id}`}
                  aria-label={documents[id].title} aria-describedby={`created-${id}`}
                >
                  <ActionRowContent icon={icon} label={documents[id].title} chevron detailId={`created-${id}`}
                    detail={<><span className="sr-only">Дата создания </span><DocumentDate date={createdAt} /></>}
                  />
                </CabinetLink>
              </li>
            ))}
          </ul>
        </ProfileSection>
      ))}
    </nav>
  );
}

export function PartnerDocumentReader({ entry, legacy, signedText }: { entry: ProfileDocument; legacy: boolean; signedText?: string }) {
  return (
    <article className={styles.reader} aria-label={documents[entry.id].title}>
      <div className={styles.meta}>
        <p>
          {entry.acceptedAt ? "Согласие сохранено" : "Дата создания"}{" "}
          <DocumentDate date={entry.createdAt} />
        </p>
        {entry.acceptedAt && (
          <Button className={styles.download} variant="outline"
            render={<a href={partnerDocumentPdfPath(entry.id)} aria-label="Скачать PDF" />}
          >
            <Download aria-hidden="true" /> PDF
          </Button>
        )}
      </div>
      {signedText ? <p>{signedText}</p> : <DemoDocument document={entry.id} legacy={legacy} />}
    </article>
  );
}

export function DocumentsSkeleton({ reader }: { reader?: boolean }) {
  if (reader) {
    return (
      <div className={styles.reader}>
        <div className={styles.meta}><Skeleton className={profile.skeletonActionTitle} /></div>
        <div className={styles.lines}>
          {[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} />)}
        </div>
      </div>
    );
  }

  return (
    <div className={profile.layout}>
      {[3, 2].map((rows) => (
        <CabinetPanel key={rows} className={profile.panel}>
          <Skeleton className={styles.skeletonHeading} />
          <ul className={styles.rows}>
            {Array.from({ length: rows }, (_, index) => (
              <li key={index}>
                <div className={profile.actionRow}>
                  <Skeleton className={`${profile.rowIcon} ${profile.skeletonIcon}`} />
                  <div className={profile.actionCopy}>
                    <Skeleton className={profile.skeletonActionTitle} />
                    <Skeleton className={profile.skeletonActionDetail} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </CabinetPanel>
      ))}
    </div>
  );
}
