import { ChevronRight, Download } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { routes, type PartnerProfile } from "@/lib/contracts";
import { documents, getProfileDocuments, partnerDocumentPdfPath, type ProfileDocument } from "@/lib/partner-documents";
import { DemoDocument, PartnerHeader } from "./partner-ui";
import styles from "./partner.module.css";

function DocumentLinks({ title, entries, currentId }: {
  title: string;
  entries: ProfileDocument[];
  currentId: ProfileDocument["id"];
}) {
  if (entries.length === 0) return null;

  return (
    <div className={styles.workspaceNavGroup}>
      <h2>{title}</h2>
      <ul>
        {entries.map(({ id }) => (
          <li key={id}>
            <Link
              href={`${routes.partnerDocuments}?document=${id}`}
              aria-current={id === currentId ? "page" : undefined}
              scroll={false}
            >
              {documents[id].title}
              <ChevronRight size={15} aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PartnerDocumentsView({ partner, documentId }: { partner: PartnerProfile; documentId?: string }) {
  const entries = getProfileDocuments(partner);
  const selected = entries.find(({ id }) => id === documentId) ?? entries[0];

  return (
    <div className={styles.dashboard}>
      <PartnerHeader backToCabinet />
      <main className={`dz-page ${styles.dashboardMain}`}>
        <h1 className={`${styles.title} ${styles.workspaceTitle}`}>Документы и политики</h1>
        <div className={styles.workspaceLayout}>
          <nav className={styles.workspaceNav} aria-label="Список документов">
            <DocumentLinks title="Принятые документы" entries={entries.filter(({ acceptedAt }) => acceptedAt)} currentId={selected.id} />
            <DocumentLinks title="Политики" entries={entries.filter(({ acceptedAt }) => !acceptedAt)} currentId={selected.id} />
          </nav>
          <article className={styles.documentArticle} aria-labelledby="document-title">
            <h2 className={styles.sectionTitle} id="document-title" aria-live="polite">{documents[selected.id].title}</h2>
            <DemoDocument document={selected.id} acceptedAt={selected.acceptedAt} legacy={!partner.email} />
            {selected.acceptedAt && (
              <Button className="min-h-11 self-start" variant="outline" render={<a href={partnerDocumentPdfPath(selected.id)} />}>
                <Download aria-hidden /> Скачать PDF
              </Button>
            )}
          </article>
        </div>
      </main>
    </div>
  );
}
