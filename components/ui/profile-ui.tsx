"use client";

import { Camera, Check, ChevronRight, PencilLine, type LucideIcon } from "lucide-react";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { CabinetPanel } from "@/components/partner/cabinet-shell";
import partnerStyles from "@/components/partner/partner.module.css";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerHeader, DrawerPanel, DrawerPopup, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { ProfileAvatar } from "@/components/ui/profile-avatar";
import { profileAvatars, profileNameLimit, profileNameSchema, type ProfileAppearance, type ProfileAppearanceUpdate } from "@/lib/profile-appearance";
import styles from "./profile.module.css";

export function ProfileIdentity({ avatar, children }: { avatar: ReactNode; children: ReactNode }) {
  return (
    <CabinetPanel tone="dark" className={styles.identity}>
      {avatar}
      <div className={styles.identityText}>{children}</div>
    </CabinetPanel>
  );
}

export function EditableProfileIdentity({ profile, onSave }: {
  profile: ProfileAppearance & { email: string | null };
  onSave: (changes: ProfileAppearanceUpdate) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [triggerId, setTriggerId] = useState<string | null>(null);
  const [initial, setInitial] = useState<ProfileAppearance>({ displayName: profile.displayName, avatarId: profile.avatarId });
  const [draft, setDraft] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const emailDomain = profile.email?.lastIndexOf("@") ?? -1;
  const nameChanged = draft.displayName.trim() !== initial.displayName;
  const avatarChanged = draft.avatarId !== initial.avatarId;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const name = profileNameSchema.safeParse(draft.displayName);
    if (!name.success) {
      setError(name.error.issues[0].message);
      return;
    }
    const changes: ProfileAppearanceUpdate = {};
    if (nameChanged) changes.displayName = name.data;
    if (avatarChanged) changes.avatarId = draft.avatarId;
    if (!nameChanged && !avatarChanged) return;

    setSaving(true);
    setError("");
    try {
      await onSave(changes);
      setOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Не удалось сохранить профиль.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Drawer open={open} triggerId={triggerId} onOpenChange={(next, details) => {
      if (saving) { details.cancel(); return; }
      if (next) {
        const appearance = { displayName: profile.displayName, avatarId: profile.avatarId };
        setTriggerId(details.trigger?.id ?? null);
        setInitial(appearance);
        setDraft(appearance);
        setError("");
      }
      setOpen(next);
    }}>
      <ProfileIdentity avatar={(
        <DrawerTrigger id={`${id}-avatar`} aria-label="Изменить аватар" render={<button type="button" className={styles.avatarTrigger} />}>
          <ProfileAvatar avatarId={profile.avatarId} className={styles.avatar} />
          <span className={styles.camera}><Camera aria-hidden="true" /></span>
        </DrawerTrigger>
      )}>
        <div className={styles.identityHeading}>
          <h2 className={styles.identityName}>{profile.displayName}</h2>
          <DrawerTrigger id={`${id}-name`} aria-label="Изменить имя профиля"
            render={<Button type="button" variant="ghost" size="icon" className={styles.nameTrigger} />}
          >
            <PencilLine aria-hidden="true" />
          </DrawerTrigger>
        </div>
        {profile.email && (
          <p className={styles.identityEmail}>
            {emailDomain > 0
              ? <>{profile.email.slice(0, emailDomain)}<wbr />{profile.email.slice(emailDomain)}</>
              : profile.email}
          </p>
        )}
      </ProfileIdentity>
      <DrawerPopup aria-modal="true" variant="responsive" backdrop="dim" desktopFrom={800} showBar initialFocus={heading}
        className={`mx-auto max-h-[86dvh] sm:max-w-[28rem] ${partnerStyles.centeredSheet}`}
      >
        <DrawerHeader className={styles.editorHeader}>
          <DrawerTitle ref={heading} tabIndex={-1} className="text-xl font-extrabold tracking-tight sm:text-2xl">
            Редактировать профиль
          </DrawerTitle>
        </DrawerHeader>
        <DrawerPanel>
          <form className={styles.editor} onSubmit={(event) => void save(event)}>
            <div className={styles.nameField}>
              <label htmlFor={`${id}-display-name`}>Имя профиля</label>
              <Input id={`${id}-display-name`} value={draft.displayName} maxLength={profileNameLimit}
                placeholder="Твой никнейм" size="lg" autoComplete="off" required disabled={saving}
                onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
              />
            </div>
            <fieldset disabled={saving} className={styles.avatarField}>
              <legend>Аватар</legend>
              <div className={styles.avatarOptions}>
                {profileAvatars.map(({ id: avatarId, label }) => (
                  <label key={avatarId} className={styles.avatarOption}>
                    <input type="radio" name="avatar" value={avatarId} className="sr-only" checked={avatarId === draft.avatarId}
                      onChange={() => setDraft({ ...draft, avatarId })}
                    />
                    <ProfileAvatar avatarId={avatarId} />
                    <span className="sr-only">{label}</span>
                    <span className={styles.selected}><Check aria-hidden="true" /></span>
                  </label>
                ))}
              </div>
            </fieldset>
            {error && <p className={partnerStyles.error} role="alert">{error}</p>}
            <div className={styles.editorActions}>
              <DrawerClose render={<Button type="button" variant="outline" disabled={saving} />}>Отмена</DrawerClose>
              <Button type="submit" disabled={saving || (!nameChanged && !avatarChanged)}>
                {saving ? "Сохраняем…" : "Сохранить"}
              </Button>
            </div>
          </form>
        </DrawerPanel>
      </DrawerPopup>
    </Drawer>
  );
}

export function ProfileSection({ title, children }: { title: string; children: ReactNode }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading}>
      <CabinetPanel className={styles.panel}>
        <h2 className={styles.sectionTitle} id={heading}>{title}</h2>
        {children}
      </CabinetPanel>
    </section>
  );
}

export function RowIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <span className={styles.rowIcon}><Icon aria-hidden="true" /></span>;
}

export function ProfileDetailRow({ icon, label, children }: { icon: ReactNode; label: ReactNode; children: ReactNode }) {
  return (
    <div className={styles.detailRow}>
      <dt>{icon}<div className={styles.fieldLabel}>{label}</div></dt>
      <dd>{children}</dd>
    </div>
  );
}

export function ActionRowContent({ icon, label, detail, detailId, chevron }: {
  icon: LucideIcon;
  label: string;
  detail?: ReactNode;
  detailId?: string;
  chevron?: boolean;
}) {
  return (
    <>
      <RowIcon icon={icon} />
      <span className={styles.actionCopy}>
        <strong>{label}</strong>
        {detail && <small id={detailId} className={styles.actionDetail}>{detail}</small>}
      </span>
      {chevron && <ChevronRight className={styles.chevron} aria-hidden="true" />}
    </>
  );
}
