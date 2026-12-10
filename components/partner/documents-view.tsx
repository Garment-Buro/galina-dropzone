import { ChevronRight, Download, FileText, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes, type PartnerProfile } from "@/lib/contracts";
import { documents, getProfileDocuments, partnerDocumentPdfPath, type ProfileDocument } from "@/lib/partner-documents";
import { CabinetLink } from "./cabinet-link";
import { CabinetPanel } from "./cabinet-shell";
import { DemoDocument } from "./partner-ui";
import styles from "./documents.module.css";

function DocumentLayout({ heading, directory, body, download }: {
  heading: ReactNode;
  directory: ReactNode;
  body: ReactNode;
  download?: ReactNode;
}) {
  return (
    <div className={styles.layout}>
      <CabinetPanel tone="dark" className={styles.hero}>{heading}</CabinetPanel>
      <div className={styles.columns}>
        <nav className={styles.navigation} aria-label="Список документов">
          <CabinetPanel className={`${styles.panel} ${styles.directory}`}>{directory}</CabinetPanel>
        </nav>
        <article className={styles.document} aria-labelledby="document-title">
          <CabinetPanel className={`${styles.panel} ${styles.reader}`}>
            <div className={styles.readerBody}>{body}</div>
            {download}
          </CabinetPanel>
        </article>
      </div>
    </div>
  );
}

function DocumentHeading({ icon, title, category }: { icon: ReactNode; title: ReactNode; category: ReactNode }) {
  return (
    <>
      {icon}
      <div className={styles.heroText}>
        <h2 className={styles.documentTitle} id="document-title" aria-live="polite">{title}</h2>
        <p className={styles.category}>{category}</p>
      </div>
    </>
  );
}

function DocumentGroup({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.group}>
      <h2 className={styles.groupTitle}>{title}</h2>
      <ul>{children}</ul>
    </div>
  );
}

function DocumentLinks({ title, entries, currentId, policy = false }: {
  title: string;
  entries: ProfileDocument[];
  currentId: ProfileDocument["id"];
  policy?: boolean;
}) {
  if (entries.length === 0) return null;
  const Icon = policy ? ShieldCheck : FileText;

  return (
    <DocumentGroup title={title}>
      {entries.map(({ id }) => (
        <li key={id}>
          <CabinetLink className={styles.link} href={`${routes.partnerDocuments}?document=${id}`}
            aria-current={id === currentId ? "page" : undefined} scroll={false}
          >
            <span className={styles.rowIcon}><Icon aria-hidden="true" /></span>
            <span className={styles.linkLabel}>{documents[id].title}</span>
            <ChevronRight className={styles.chevron} aria-hidden="true" />
          </CabinetLink>
        </li>
      ))}
    </DocumentGroup>
  );
}

export function PartnerDocumentsView({ partner, documentId }: { partner: PartnerProfile; documentId?: string }) {
  const entries = getProfileDocuments(partner);
  const selected = entries.find(({ id }) => id === documentId) ?? entries[0];
  const DocumentIcon = selected.acceptedAt ? FileText : ShieldCheck;

  return (
    <DocumentLayout
      heading={
        <DocumentHeading
          icon={<span className={styles.heroIcon}><DocumentIcon aria-hidden="true" /></span>}
          title={documents[selected.id].title} category={selected.acceptedAt ? "Принятый документ" : "Политика"}
        />
      }
      directory={
        <>
          <DocumentLinks title="Принятые документы" entries={entries.filter(({ acceptedAt }) => acceptedAt)} currentId={selected.id} />
          <DocumentLinks title="Политики" entries={entries.filter(({ acceptedAt }) => !acceptedAt)} currentId={selected.id} policy />
        </>
      }
      body={<DemoDocument document={selected.id} acceptedAt={selected.acceptedAt} legacy={!partner.email} />}
      download={selected.acceptedAt && (
        <Button className={styles.download} variant="outline" render={<a href={partnerDocumentPdfPath(selected.id)} />}>
          <Download aria-hidden="true" /> Скачать PDF
        </Button>
      )}
    />
  );
}

export function DocumentsSkeleton() {
  return (
    <DocumentLayout
      heading={
        <DocumentHeading icon={<Skeleton className={`${styles.heroIcon} ${styles.skeletonHeroIcon}`} />}
          title={<Skeleton className={styles.skeletonTitle} />} category={<Skeleton className={styles.skeletonCategory} />}
        />
      }
      directory={
        [3, 2].map((rows) => (
          <DocumentGroup key={rows} title={<Skeleton className={styles.skeletonMeta} />}>
            {Array.from({ length: rows }, (_, index) => (
              <li className={styles.link} key={index}>
                <Skeleton className={`${styles.rowIcon} ${styles.skeletonRowIcon}`} />
                <Skeleton className={styles.skeletonLabel} />
                <Skeleton className={styles.chevron} />
              </li>
            ))}
          </DocumentGroup>
        ))
      }
      body={
        <>
          <p><Skeleton className={styles.skeletonMeta} /></p>
          <p className={styles.skeletonLines}>{[0, 1, 2, 3, 4, 5].map((row) => <Skeleton key={row} />)}</p>
          <p><Skeleton className={styles.skeletonMeta} /></p>
        </>
      }
      download={<Skeleton className={`${styles.download} ${styles.skeletonDownload}`} />}
    />
  );
}
