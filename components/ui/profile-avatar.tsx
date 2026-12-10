import Image from "next/image";
import type { ProfileAvatarId } from "@/lib/profile-appearance";

export function ProfileAvatar({ avatarId, className }: { avatarId: ProfileAvatarId; className?: string }) {
  return <Image src={`/storefront/profile-avatars/${avatarId}.webp`} width={80} height={80} alt="" unoptimized className={className} />;
}
