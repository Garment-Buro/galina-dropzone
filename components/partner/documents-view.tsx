"use client";

import { ChevronDown, ChevronRight, Download, FileText, ShieldCheck } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { routes, type PartnerProfile } from "@/lib/contracts";
import { documents, getProfileDocuments, partnerDocumentPdfPath, type ProfileDocument } from "@/lib/partner-documents";
import { CabinetLink, navigateCabinet } from "./cabinet-link";
import { CabinetPanel } from "./cabinet-shell";
import { DemoDocument } from "./partner-ui";
import styles from "./documents.module.css";

function DocumentLayout({ heading, picker, directory, body, download }: {
  heading: ReactNode;
  picker: ReactNode;
  directory: ReactNode;
  body: ReactNode;
  download?: ReactNode;
}) {
  return (
    <div className={styles.layout}>
      <div className={styles.mobilePicker}>{picker}</div>
      <nav className={styles.navigation} aria-label="Список документов">
        <CabinetPanel className={`${styles.panel} ${styles.directory}`}>{directory}</CabinetPanel>
      </nav>
      <article className={styles.document} aria-labelledby="document-title">
        <CabinetPanel className={`${styles.panel} ${styles.reader}`}>
          <header className={styles.readerHeader}>
            {heading}
            {download}
          </header>
          <div className={styles.readerBody}>{body}</div>
        </CabinetPanel>
      </article>
    </div>
  );
}

function DocumentHeading({ title, category }: { title: ReactNode; category: ReactNode }) {
  return (
    <div className={styles.heading}>
      <p className={styles.category}>{category}</p>
      <h2 className={styles.documentTitle} id="document-title" aria-live="polite">{title}</h2>
    </div>
  );
}

function documentHref(id: string) {
  return `${routes.partnerDocuments}?document=${encodeURIComponent(id)}`;
}

function DocumentPicker({ groups, currentId }: {
  groups: { title: string; entries: ProfileDocument[] }[];
  currentId: ProfileDocument["id"];
}) {
  const id = useId();
  return (
    <label className={styles.picker} htmlFor={id}>
      <span className={styles.rowIcon}><FileText aria-hidden="true" /></span>
      <span className="sr-only">Выбрать документ</span>
      <select id={id} value={currentId} onChange={(event) => navigateCabinet(documentHref(event.target.value))}>
        {groups.filter(({ entries }) => entries.length > 0).map(({ title, entries }) => (
          <optgroup key={title} label={title}>
            {entries.map(({ id }) => <option key={id} value={id}>{documents[id].title}</option>)}
          </optgroup>
        ))}
      </select>
      <ChevronDown className={styles.pickerChevron} aria-hidden="true" />
    </label>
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
          <CabinetLink className={styles.link} href={documentHref(id)} aria-current={id === currentId ? "page" : undefined}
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
  const groups = [
    { title: "Принятые документы", entries: entries.filter(({ acceptedAt }) => acceptedAt) },
    { title: "Политики", entries: entries.filter(({ acceptedAt }) => !acceptedAt), policy: true },
  ];

  return (
    <DocumentLayout
      heading={
        <DocumentHeading
          title={documents[selected.id].title} category={selected.acceptedAt ? "Принятый документ" : "Политика"}
        />
      }
      picker={<DocumentPicker groups={groups} currentId={selected.id} />}
      directory={groups.map((group) => <DocumentLinks key={group.title} {...group} currentId={selected.id} />)}
      body={<DemoDocument document={selected.id} acceptedAt={selected.acceptedAt} legacy={!partner.email} />}
      download={selected.acceptedAt && (
        <Button className={styles.download} variant="outline"
          render={<a href={partnerDocumentPdfPath(selected.id)} aria-label="Скачать PDF" />}
        >
          <Download aria-hidden="true" /> PDF
        </Button>
      )}
    />
  );
}

export function DocumentsSkeleton() {
  return (
    <DocumentLayout
      heading={
        <DocumentHeading title={<Skeleton className={styles.skeletonTitle} />} category={<Skeleton className={styles.skeletonCategory} />} />
      }
      picker={
        <div className={styles.picker}>
          <Skeleton className={`${styles.rowIcon} ${styles.skeletonRowIcon}`} />
          <Skeleton className={styles.skeletonPickerLabel} />
          <Skeleton className={styles.chevron} />
        </div>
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
